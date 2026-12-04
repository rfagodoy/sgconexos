/**
 * Backup DIÁRIO do banco (1.2, issue #32) — roda pela tarefa agendada que o
 * instalador cria ("SGConexos\Backup diario", 02:00).
 *
 *   node backup-rotina.mjs
 *
 * Até a 1.1.14 o instalador só fazia backup na ATUALIZAÇÃO, e o diário ficava
 * documentado para o cliente configurar por conta própria. Na prática, ninguém
 * configura até o dia em que precisa.
 *
 * Faz, na ordem:
 *   1. BACKUP DATABASE com CHECKSUM e COMPRESSION. O SQL Server Express não
 *      comprime, e aí repete sem COMPRESSION;
 *   2. RESTORE VERIFYONLY: um backup que não se lê não é backup. O SQL Server
 *      exige permissão de CRIAR BANCOS para isso (dbcreator), que o login
 *      recomendado (db_owner só deste banco) não tem. Aí o backup está gravado
 *      e protegido pelo CHECKSUM da gravação, mas não foi relido: vira ALERTA,
 *      e não erro (1.2.2; o primeiro backup no cliente, 17/10, caiu nisso);
 *   3. apaga os backups DIÁRIOS com mais de SG_BACKUP_DIAS dias (padrão 14).
 *      Só os deste script, pelo prefixo do nome: o backup "antes da versão" do
 *      instalador e os do DBA nunca são tocados.
 *
 * O arquivo fica no SERVIDOR do SQL Server (é ele que grava), na pasta padrão
 * de backup da instância ou em SG_BACKUP_DIR. A limpeza só acontece quando
 * essa pasta também é acessível desta máquina, que é o caso comum, com app e
 * banco no mesmo servidor. Senão, ela é pulada com aviso no log.
 *
 * Falha vai para o log (`logs/backup-AAAA-MM.log`) e para Administração › Erros
 * (`erros_sistema`, migração 032) como ERRO, para o administrador ficar
 * sabendo sem precisar abrir o servidor. Sai com código 1, que o Agendador do
 * Windows mostra como "último resultado". O backup sem conferência entra lá
 * como ALERTA (migração 033) a cada noite, com o mesmo texto, para a tela
 * agrupar as ocorrências; e sai com 0, porque o backup existe.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { hostname } from "node:os";

const aqui = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// ── .env ao lado do script (mesma leitura do db-setup.mjs) ───────────────────
// Repetida, e não importada, de propósito: os dois rodam soltos no pacote de
// produção (e no kit manual), e um módulo compartilhado seria mais um arquivo
// para lembrar em cada lista de cópia.
function carregarEnv() {
  for (const cand of [join(aqui, ".env"), join(aqui, "..", ".env")]) {
    if (!existsSync(cand)) continue;
    for (const linha of readFileSync(cand, "utf8").split("\n")) {
      const conteudo = linha.trim();
      if (!conteudo || conteudo.startsWith("#")) continue;
      const i = conteudo.indexOf("=");
      if (i === -1) continue;
      const chave = conteudo.slice(0, i).trim();
      let valor = conteudo.slice(i + 1).trim();
      if (valor.startsWith('"') && valor.endsWith('"')) valor = valor.slice(1, -1);
      if (!(chave in process.env)) process.env[chave] = valor;
    }
    break;
  }
}

function conexao() {
  const ambiente = process.env;
  return {
    server: ambiente.SQLSERVER_HOST || "localhost",
    port: ambiente.SQLSERVER_PORT ? Number(ambiente.SQLSERVER_PORT) : 1433,
    user: ambiente.SQLSERVER_USER,
    password: ambiente.SQLSERVER_PASSWORD,
    database: ambiente.SQLSERVER_DATABASE,
    options: {
      encrypt: ambiente.SQLSERVER_ENCRYPT ? ambiente.SQLSERVER_ENCRYPT !== "false" : true,
      // 1.4.28: sem a chave, o certificado é validado (igual ao db-setup.mjs).
      trustServerCertificate: String(ambiente.SQLSERVER_TRUST_CERT).trim().toLowerCase() === "true",
      ...(ambiente.SQLSERVER_INSTANCE ? { instanceName: ambiente.SQLSERVER_INSTANCE } : {}),
      enableArithAbort: true,
    },
    // Um banco grande leva minutos para copiar e verificar.
    requestTimeout: 4 * 3600 * 1000,
  };
}

const dois = (numero) => String(numero).padStart(2, "0");

function log(nivel, evento, dados = {}) {
  const linha = JSON.stringify({ ts: new Date().toISOString(), nivel, evento, ...dados });
  (nivel === "erro" ? console.error : console.log)(linha);
  try {
    const dir = join(aqui, "logs");
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const agora = new Date();
    appendFileSync(
      join(dir, `backup-${agora.getFullYear()}-${dois(agora.getMonth() + 1)}.log`),
      linha + "\n",
    );
  } catch {
    // Sem onde escrever o log, o console (e o código de saída) ainda contam.
  }
}

/** Prefixo dos arquivos deste script. A limpeza só apaga o que tem ele. */
export const prefixoDiario = (banco) => `${banco}_diario_`;

/**
 * Os backups diários que passaram da retenção. Pura, para poder ser testada
 * sem banco: recebe a lista de arquivos com a data de modificação.
 */
export function vencidos(arquivos, banco, dias, agora = Date.now()) {
  const limite = agora - dias * 24 * 3600 * 1000;
  const prefixo = prefixoDiario(banco).toLowerCase();
  return arquivos.filter(
    (arquivo) =>
      arquivo.nome.toLowerCase().startsWith(prefixo) &&
      arquivo.nome.toLowerCase().endsWith(".bak") &&
      arquivo.modificado < limite,
  );
}

/** Prefixo dos backups que o instalador faz antes de atualizar o banco. */
export const prefixoAntesDe = (banco) => `${banco}_antes_de_`;

/** Quantos backups de "antes da atualização" ficam sempre, por mais velhos que sejam. */
export const ANTES_DE_MANTER = 3;
/** Idade mínima, em dias, para um backup de "antes da atualização" poder sair. */
export const ANTES_DE_DIAS = 90;

/**
 * Os backups de "antes da atualização" que já podem sair (1.4.21).
 *
 * O instalador gera um a cada atualização com mudança no banco, e nada os
 * apagava: cada um tem o tamanho do banco inteiro, e o disco do SQL Server
 * enchia em silêncio. A regra é conservadora de propósito, porque é o backup
 * de que se precisa quando uma atualização dá errado: os `ANTES_DE_MANTER`
 * mais recentes ficam SEMPRE, e os demais só saem com mais de `ANTES_DE_DIAS`
 * dias. Pura, como `vencidos`.
 */
export function antigosDeAtualizacao(arquivos, banco, agora = Date.now()) {
  const limite = agora - ANTES_DE_DIAS * 24 * 3600 * 1000;
  const prefixo = prefixoAntesDe(banco).toLowerCase();
  return arquivos
    .filter(
      (arquivo) =>
        arquivo.nome.toLowerCase().startsWith(prefixo) &&
        arquivo.nome.toLowerCase().endsWith(".bak"),
    )
    .sort((arquivoA, arquivoB) => arquivoB.modificado - arquivoA.modificado)
    .slice(ANTES_DE_MANTER)
    .filter((arquivo) => arquivo.modificado < limite);
}

/**
 * A causa de verdade. O SQL Server termina com "BACKUP DATABASE is terminating
 * abnormally", e o motivo (pasta que não existe, sem permissão, disco cheio)
 * vem nas mensagens ANTERIORES, que o driver guarda em `precedingErrors`.
 */
function motivo(erro) {
  const antes = (erro?.precedingErrors ?? []).map((anterior) => anterior.message);
  return [...antes, erro?.message ?? String(erro)].join(" ");
}

/**
 * O backup foi recusado porque esta edição não comprime? É o erro 1844
 * ("BACKUP DATABASE WITH COMPRESSION is not supported on Express Edition").
 * Como o motivo de todo BACKUP que falha, ele pode vir entre os erros
 * ANTERIORES ao "BACKUP DATABASE is terminating abnormally", e não só na
 * mensagem principal, que era a única olhada até a 1.4.32.
 */
export function semCompressao(erro) {
  return [erro, ...(erro?.precedingErrors ?? [])].some(
    (erroDoDriver) =>
      erroDoDriver?.number === 1844 || /compression/i.test(String(erroDoDriver?.message)),
  );
}

/**
 * Os arquivos de uma pasta com a data de modificação, para a retenção. O
 * arquivo que não dá para consultar (apagado no meio da listagem, em uso por
 * outro programa, sem permissão) fica de fora, em vez de derrubar a rotina:
 * até a 1.4.32 um único `statSync` que falhasse aqui transformava um backup
 * bom em "backup falhou" (1.4.33). `ignorados` devolve os nomes pulados.
 */
export function listarComData(pasta, ignorados = [], fs = { readdirSync, statSync }) {
  const arquivos = [];
  for (const nome of fs.readdirSync(pasta)) {
    try {
      arquivos.push({ nome, modificado: fs.statSync(join(pasta, nome)).mtimeMs });
    } catch {
      ignorados.push(nome);
    }
  }
  return arquivos;
}

/**
 * A conferência foi recusada por falta de permissão? É o erro 262 ("CREATE
 * DATABASE permission denied in database 'master'"), que vem antes do
 * "VERIFY DATABASE is terminating abnormally".
 */
export function semPermissaoDeConferir(erro) {
  return [erro, ...(erro?.precedingErrors ?? [])].some(
    (erroDoDriver) =>
      erroDoDriver?.number === 262 ||
      /CREATE DATABASE permission denied/i.test(String(erroDoDriver?.message)),
  );
}

/**
 * O texto do alerta é FIXO de propósito: a tela agrupa as ocorrências pela
 * mensagem, e o arquivo de cada noite vai no contexto.
 */
export const ALERTA_SEM_CONFERENCIA =
  "Backup feito, mas não conferido. O arquivo foi gravado com CHECKSUM, que já confere " +
  "cada página do banco durante a gravação, mas o login do sistema não tem permissão para " +
  "relê-lo depois (o RESTORE VERIFYONLY do SQL Server exige o papel dbcreator). Para a " +
  "conferência completa, peça ao administrador do SQL Server para dar o papel dbcreator ao " +
  "login do sistema; sem isso, este alerta se repete a cada backup.";

/**
 * Mesmo nome que nomeInstancia() (src/lib/instancia.ts) dá ao sistema: este
 * script não enxerga src/, então repete a regra (1.4.36).
 */
function nomeDaMaquina() {
  const bruto = (process.env.SG_NOME_INSTANCIA ?? "").trim() || hostname();
  return bruto.replace(/[^A-Za-z0-9.-]/g, "-").slice(0, 60) || "servidor";
}

async function registrar(pool, nivel, mensagem, pilha, contexto) {
  try {
    await pool
      .request()
      .input("n", nivel)
      .input("m", mensagem.slice(0, 2000))
      .input("d", pilha ?? null)
      .input("c", contexto ? JSON.stringify(contexto) : null)
      .input("s", nomeDaMaquina())
      // Sem a coluna `nivel` (banco ainda sem a migração 033), grava como antes.
      .query(
        `if object_id('dbo.erros_sistema','U') is not null
         begin
           if col_length('dbo.erros_sistema','nivel') is not null
           begin
             -- (1.4.36) servidor, quando a migração 059 já rodou.
             if col_length('dbo.erros_sistema','servidor') is not null
               insert into erros_sistema (origem, mensagem, detalhe, usuario, contexto, nivel, servidor)
               values (N'Backup diário', @m, @d, N'(tarefa agendada)', @c, @n, @s)
             else
               insert into erros_sistema (origem, mensagem, detalhe, usuario, contexto, nivel)
               values (N'Backup diário', @m, @d, N'(tarefa agendada)', @c, @n)
           end
           else
             insert into erros_sistema (origem, mensagem, detalhe, usuario, contexto)
             values (N'Backup diário', @m, @d, N'(tarefa agendada)', @c)
         end`,
      );
  } catch {
    // Banco fora do ar é justamente um motivo de o backup falhar.
  }
}

async function main() {
  carregarEnv();
  const sql = require("mssql");
  const banco = process.env.SQLSERVER_DATABASE;
  if (!banco) throw new Error("SQLSERVER_DATABASE não definida (verifique o .env).");
  const dias = Math.max(1, Number(process.env.SG_BACKUP_DIAS) || 14);

  const pool = await new sql.ConnectionPool(conexao()).connect();
  try {
    let pasta = process.env.SG_BACKUP_DIR || "";
    if (!pasta) {
      const resultado = await pool
        .request()
        .query(`select cast(serverproperty('InstanceDefaultBackupPath') as nvarchar(4000)) as p`);
      pasta = resultado.recordset[0].p || "";
    }
    const sep = pasta.includes("/") ? "/" : "\\";
    if (pasta && !pasta.endsWith(sep)) pasta += sep;

    const agora = new Date();
    const carimbo = `${agora.getFullYear()}${dois(agora.getMonth() + 1)}${dois(agora.getDate())}_${dois(agora.getHours())}${dois(agora.getMinutes())}`;
    const destino = `${pasta}${prefixoDiario(banco)}${carimbo}.bak`;
    const alvo = destino.replace(/'/g, "''");
    const nomeBanco = banco.replace(/]/g, "]]");

    log("info", "backup.inicio", { banco, destino, retencaoDias: dias });
    const t0 = Date.now();
    const comando = (comprimir) =>
      `backup database [${nomeBanco}] to disk = N'${alvo}' ` +
      `with init, checksum${comprimir ? ", compression" : ""}, name = N'SGConexos - backup diario'`;
    try {
      await pool.request().query(comando(true));
    } catch (erro) {
      // 1844: "BACKUP DATABASE WITH COMPRESSION is not supported on Express Edition".
      if (!semCompressao(erro)) throw erro;
      log("aviso", "backup.sem_compressao", { motivo: motivo(erro) });
      await pool.request().query(comando(false));
    }
    let conferido = true;
    try {
      await pool.request().query(`restore verifyonly from disk = N'${alvo}' with checksum`);
    } catch (erro) {
      if (!semPermissaoDeConferir(erro)) throw erro;
      conferido = false;
      log("aviso", "backup.sem_conferencia", { destino, motivo: motivo(erro) });
      await registrar(pool, "alerta", ALERTA_SEM_CONFERENCIA, null, {
        arquivo: destino,
        motivo: motivo(erro),
      });
    }
    log("info", "backup.ok", {
      destino,
      conferido,
      segundos: Math.round((Date.now() - t0) / 1000),
    });

    // Retenção — só quando a pasta do SQL Server também é visível daqui.
    //
    // A esta altura o backup de hoje JÁ ESTÁ FEITO e registrado. Nada do que
    // falhar na limpeza (listar a pasta, consultar ou apagar um arquivo) pode
    // virar "backup falhou": vira aviso no log, e a limpeza tenta de novo na
    // noite seguinte (1.4.33).
    if (pasta && existsSync(pasta)) {
      try {
        const ignorados = [];
        const arquivos = listarComData(pasta, ignorados);
        if (ignorados.length)
          log("aviso", "backup.retencao_arquivo_ignorado", {
            motivo: "não foi possível consultar a data do arquivo",
            arquivos: ignorados.slice(0, 20),
          });
        const apagar = (arquivo, tipo) => {
          try {
            unlinkSync(join(pasta, arquivo.nome));
            log("info", "backup.apagado", { arquivo: arquivo.nome, ...(tipo ? { tipo } : {}) });
          } catch (erro) {
            log("aviso", "backup.retencao_nao_apagou", {
              arquivo: arquivo.nome,
              motivo: erro?.message ?? String(erro),
            });
          }
        };
        for (const arquivo of vencidos(arquivos, banco, dias)) apagar(arquivo);
        // Os de "antes da atualização": ver `antigosDeAtualizacao`.
        for (const arquivo of antigosDeAtualizacao(arquivos, banco))
          apagar(arquivo, "antes da atualização");
      } catch (erro) {
        log("aviso", "backup.retencao_falhou", {
          motivo: erro?.message ?? String(erro),
          pasta,
        });
      }
    } else {
      log("aviso", "backup.retencao_pulada", {
        motivo:
          "a pasta de backup fica em outra máquina (a do SQL Server); apague os antigos por lá",
        pasta,
      });
    }
  } catch (erro) {
    log("erro", "backup.falhou", { mensagem: motivo(erro) });
    await registrar(pool, "erro", `O backup diário falhou: ${motivo(erro)}`, erro?.stack);
    process.exitCode = 1;
  } finally {
    await pool.close();
  }
}

// Só roda quando chamado direto: o teste importa `vencidos` sem disparar backup.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((erro) => {
    log("erro", "backup.falhou", { mensagem: erro?.message ?? String(erro) });
    process.exitCode = 1;
  });
}
