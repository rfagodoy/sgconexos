/**
 * Setup do banco para a INSTALAÇÃO — Node puro (sem tsx/TypeScript), para rodar
 * no pacote de produção com o `node.exe` embutido.
 *
 *   node db-setup.mjs
 *
 * Faz, na ordem:
 *   1. cria o banco (SQLSERVER_DATABASE) se ainda não existir — a menos que
 *      SQLSERVER_CRIAR_BANCO=false, caso em que nem o `master` é acessado (é o
 *      cenário em que o DBA já entregou o banco pronto e o login só tem
 *      db_owner nele, sem permissão de criar bancos);
 *   2. se o schema ainda não existe, aplica o `init.sql` (schema completo);
 *   3. aplica as migrations pendentes e registra em `schema_migrations`;
 *   4. aplica o `seed-config.sql` — os cadastros básicos (funções, situações
 *      de pagamento, índices, moedas…). Sem ele o cliente instala e encontra
 *      todas as listas de Cadastros vazias; pior, uma função cadastrada à mão
 *      sem a marca `considerar` faz o cálculo do RF007 sair errado em silêncio.
 *
 * Idempotente: rodar de novo numa instalação já feita não recria o schema e só
 * aplica migration que faltar. Serve tanto para instalação nova quanto para
 * atualização de versão.
 *
 * A conexão vem das variáveis SQLSERVER_* (do .env ao lado, ou já no ambiente).
 */
import { readFileSync, readdirSync, existsSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const aqui = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const sql = require("mssql");

// ── .env ao lado do script (se as variáveis ainda não estiverem no ambiente) ──
function carregarEnv() {
  for (const cand of [join(aqui, ".env"), join(aqui, "..", ".env")]) {
    if (!existsSync(cand)) continue;
    for (const linha of readFileSync(cand, "utf8").split("\n")) {
      const t = linha.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i === -1) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
      if (!(k in process.env)) process.env[k] = v;
    }
    break;
  }
}

/**
 * A chave que cifra os segredos de SSO e de e-mail gravados no banco (1.4.23).
 *
 * Gerada aqui, uma vez, e acrescentada ao `.env` DA INSTALACAO: o sistema a lê
 * de `SG_CHAVE_SEGREDOS` (ver src/lib/segredos.ts). Só quando o `.env` está ao
 * lado deste script, que e o arranjo da instalacao — rodando de dentro do
 * repositorio, o `.env` de desenvolvimento nao e tocado.
 *
 * Nunca substitui uma chave que ja existe: os segredos gravados so abrem com
 * a chave que os cifrou. Falhar aqui nao interrompe a instalacao: sem chave, o
 * sistema continua gravando os segredos como antes.
 */
function garantirChaveDosSegredos(arquivoEnv = join(aqui, ".env")) {
  try {
    if (!existsSync(arquivoEnv)) return "sem-env";
    const atual = readFileSync(arquivoEnv, "utf8");
    if (/^\s*SG_CHAVE_SEGREDOS\s*=\s*\S/m.test(atual)) return "ja-existe";
    const chave = randomBytes(32).toString("hex");
    const quebra = atual.includes("\r\n") ? "\r\n" : "\n";
    appendFileSync(
      arquivoEnv,
      (atual.endsWith("\n") ? "" : quebra) +
        quebra +
        "# Chave que cifra os segredos de SSO e de e-mail gravados no banco." +
        quebra +
        "# Gerada na instalacao. NAO altere nem apague: sem ela os segredos" +
        quebra +
        "# precisam ser informados de novo em Administracao > Configuracoes." +
        quebra +
        `SG_CHAVE_SEGREDOS=${chave}` +
        quebra,
    );
    process.env.SG_CHAVE_SEGREDOS = chave;
    return "gerada";
  } catch (e) {
    console.log(`· chave dos segredos NAO gerada (${e?.message || e}); o sistema segue sem cifrar`);
    return "falhou";
  }
}

// Onde estão init.sql e migrations: `db/` no pacote de produção, ou `src/db/`
// quando o script roda de dentro do repositório.
function localBanco() {
  for (const base of [join(aqui, "db"), join(aqui, "..", "src", "db")]) {
    if (existsSync(join(base, "init.sql"))) return base;
  }
  throw new Error("init.sql não encontrado (procurei em db/ e ../src/db).");
}

function opcoesBase() {
  const { SQLSERVER_ENCRYPT, SQLSERVER_TRUST_CERT, SQLSERVER_INSTANCE } = process.env;
  return {
    encrypt: SQLSERVER_ENCRYPT ? SQLSERVER_ENCRYPT !== "false" : true,
    trustServerCertificate: SQLSERVER_TRUST_CERT ? SQLSERVER_TRUST_CERT !== "false" : true,
    ...(SQLSERVER_INSTANCE ? { instanceName: SQLSERVER_INSTANCE } : {}),
    enableArithAbort: true,
  };
}

function conexao(database) {
  return {
    server: process.env.SQLSERVER_HOST || "localhost",
    port: process.env.SQLSERVER_PORT ? Number(process.env.SQLSERVER_PORT) : 1433,
    user: process.env.SQLSERVER_USER,
    password: process.env.SQLSERVER_PASSWORD,
    database,
    options: opcoesBase(),
    // 1 hora por comando. A migração 019 (FLOAT -> DECIMAL) reescreve 44
    // colunas de `conexos` num lote só: 100 s para 200 mil conexos na maquina
    // de desenvolvimento, e o servidor do cliente pode ser bem mais lento. Os
    // 5 min de antes cortariam a migração no meio da atualização.
    requestTimeout: 3600000,
  };
}

async function main() {
  carregarEnv();
  if (garantirChaveDosSegredos() === "gerada")
    console.log("✓ chave dos segredos gerada no .env (SG_CHAVE_SEGREDOS)");
  const dbName = process.env.SQLSERVER_DATABASE;
  if (!dbName) throw new Error("SQLSERVER_DATABASE não definida (verifique o .env).");
  const dir = localBanco();

  // 1. Cria o banco se não existir (conectando no master).
  if (process.env.SQLSERVER_CRIAR_BANCO === "false") {
    console.log(
      `· criação do banco desativada (SQLSERVER_CRIAR_BANCO=false) — "${dbName}" deve existir`,
    );
  } else {
    const master = await new sql.ConnectionPool(conexao("master")).connect();
    await master.request().query(`if db_id('${dbName}') is null create database [${dbName}]`);
    await master.close();
    console.log(`✓ banco "${dbName}" pronto`);
  }

  const pool = await new sql.ConnectionPool(conexao(dbName)).connect();

  // 1b. Log de transações (1.4.1) — ANTES de qualquer gravação: com o log
  //     cheio, nem o init.sql nem as migrations conseguem gravar. Ver
  //     `situacaoDoLog`. SG_LOG_SIMPLE vem do instalador:
  //       perguntar  para com o código 4, sem mexer em nada, e o instalador
  //                  pergunta se pode passar o banco para o modo SIMPLE;
  //       1          passa para SIMPLE e libera o log, depois segue;
  //       outro      (kit manual, ou "Não" na pergunta) só avisa no fim.
  const log = await situacaoDoLog(pool, dbName);
  const decisaoLog = process.env.SG_LOG_SIMPLE;
  if (log && decisaoLog === "perguntar") {
    descreverLog(dbName, log, "=== PERGUNTA: MODO SIMPLE ===");
    await pool.close();
    process.exit(4);
  }
  const passouParaSimple = log && decisaoLog === "1" && (await passarParaSimple(pool, dbName));

  // 2. Schema completo — só numa base nova (init.sql não é idempotente).
  const jaTemSchema = await pool.request().query(`select object_id('dbo.managed_users','U') as id`);
  if (!jaTemSchema.recordset[0].id) {
    await pool.request().batch(readFileSync(join(dir, "init.sql"), "utf8"));
    console.log("✓ schema criado (init.sql)");
  } else {
    console.log("· schema já existe — pulando init.sql");
  }

  // ── 3. Backup ANTES de alterar o banco ──────────────────────────────────
  //
  // Migration nao tem volta: `schema_migrations` so registra o que foi
  // aplicado, nao guarda como desfazer. Numa atualizacao de versao, se a
  // migration falhar no meio, o banco fica num estado que nenhum caminho do
  // codigo previu — e o dado do cliente esta la dentro.
  //
  // So faz backup quando ha migration PENDENTE: reinstalar a mesma versao, ou
  // reparar arquivos, nao mexe no banco e nao precisa de copia.
  //
  // ⚠️ O .bak fica no SERVIDOR do SQL Server, nao na maquina onde o instalador
  // roda. Com banco remoto, e no disco do outro servidor que o espaco precisa
  // existir — e e la que o arquivo deve ser procurado depois.
  //
  // Falha aqui SAI COM CODIGO 3 (nao 1), para o instalador poder distinguir
  // "nao consegui a copia de seguranca" de "a atualizacao falhou" e oferecer
  // seguir sem backup.
  async function backupAntesDeMigrar(pendentes) {
    if (!pendentes.length) {
      console.log("· nenhuma migration pendente — backup dispensado");
      return;
    }
    if (process.env.SG_BACKUP_ANTES === "0") {
      console.log("· backup desligado por SG_BACKUP_ANTES=0");
      return;
    }

    const versao = process.env.SG_VERSAO || "nova";
    const carimbo = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
    const arquivo = `${dbName}_antes_de_${versao}_${carimbo}.bak`;

    try {
      // Diretorio padrao de backup da instancia. `InstanceDefaultBackupPath`
      // existe do SQL Server 2012 em diante; sem ele, o BACKUP sem caminho
      // resolveria para o diretorio padrao de qualquer forma.
      const r = await pool
        .request()
        .query(`select cast(serverproperty('InstanceDefaultBackupPath') as nvarchar(4000)) as p`);
      const destino = (r.recordset[0].p || "") + arquivo;

      console.log(`· gerando backup: ${destino}`);
      await pool
        .request()
        .query(
          `backup database [${dbName}] to disk = N'${destino.replace(/'/g, "''")}' ` +
            `with init, compression, name = N'SGConexos antes da versao ${versao}'`,
        );
      console.log(`✓ backup gerado em ${destino}`);
    } catch (e) {
      console.error("");
      console.error("=== NAO FOI POSSIVEL GERAR O BACKUP ===");
      console.error(
        `As ${pendentes.length} atualizacao(oes) pendente(s) do banco NAO foram aplicadas.`,
      );
      console.error(`Motivo: ${e?.message || e}`);
      console.error("");
      console.error(
        `Causas comuns: o login "${process.env.SQLSERVER_USER}" nao tem a permissao ` +
          `BACKUP DATABASE, ou falta espaco no disco do servidor SQL.`,
      );
      await pool.close();
      process.exit(3);
    }
  }

  // 4. Migrations pendentes + controle de versão.
  await pool.request().batch(`
    IF OBJECT_ID('dbo.schema_migrations','U') IS NULL
      CREATE TABLE schema_migrations (
        nome NVARCHAR(200) NOT NULL CONSTRAINT pk_schema_migrations PRIMARY KEY,
        aplicado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_schema_migrations_data DEFAULT SYSDATETIMEOFFSET()
      );`);
  const aplicadas = new Set(
    (await pool.request().query(`select nome from schema_migrations`)).recordset.map((r) => r.nome),
  );
  const migDir = join(dir, "migrations");
  const arquivos = existsSync(migDir)
    ? readdirSync(migDir)
        .filter((f) => f.endsWith(".sql"))
        .sort()
    : [];
  const pendentes = arquivos.filter((f) => !aplicadas.has(f));

  // Banco MAIS NOVO que este pacote (1.4.22): há migration aplicada que este
  // instalador não conhece. Acontece ao voltar para a versão anterior depois
  // de uma atualização, ou ao restaurar o backup de um ambiente mais novo. O
  // sistema pode pedir ao banco algo que mudou de forma; por isso o aviso, e
  // não uma recusa — voltar à versão anterior é um caminho previsto.
  const desconhecidas = [...aplicadas].filter((n) => !arquivos.includes(n)).sort();
  if (arquivos.length && desconhecidas.length) {
    console.log("");
    console.log("=== AVISO: O BANCO ESTA NUMA VERSAO MAIS NOVA QUE ESTE INSTALADOR ===");
    console.log(
      `O banco tem ${desconhecidas.length} atualizacao(oes) que este pacote nao conhece: ` +
        desconhecidas.join(", "),
    );
    console.log("Instale a versao do sistema que corresponde ao banco.");
    console.log("");
  }

  await backupAntesDeMigrar(pendentes);

  let aplicou = 0;
  for (const nome of arquivos) {
    if (aplicadas.has(nome)) continue;
    const texto = readFileSync(join(migDir, nome), "utf8");
    const lotes = texto
      .split(/^\s*GO\s*$/gim)
      .map((s) => s.trim())
      .filter(Boolean);
    // Cada migration inteira numa TRANSACAO (1.4.22): se um lote falha, nada
    // dela fica no banco, e a proxima tentativa recomeca do mesmo ponto. Antes,
    // uma falha no meio deixava a migration aplicada pela metade e sem registro.
    // A que traz o marcador `-- SEM-TRANSACAO` roda como antes: e para o
    // comando que o SQL Server nao aceita dentro de transacao (ALTER DATABASE).
    const tx = /^\s*--\s*SEM-TRANSACAO\b/im.test(texto) ? null : new sql.Transaction(pool);
    const pedido = () => (tx ? new sql.Request(tx) : pool.request());
    if (tx) {
      await tx.begin();
      await pedido().batch("set xact_abort on");
    }
    try {
      for (const lote of lotes) {
        const req = pedido();
        // O PRINT da migration vai para o log da atualização (044 lista os rateios
        // que não conseguiu converter).
        req.on("info", (i) => console.log(`  ${i.message}`));
        await req.batch(lote);
      }
      await pedido()
        .input("nome", nome)
        .query(`insert into schema_migrations (nome) values (@nome)`);
      if (tx) {
        await pedido().batch("set xact_abort off");
        await tx.commit();
      }
    } catch (e) {
      if (tx) {
        try {
          await tx.rollback();
        } catch {
          // Com XACT_ABORT o proprio SQL Server ja desfez a transacao.
        }
        console.error(
          `✗ migration ${nome} falhou e foi desfeita por inteiro: nada dela ficou no banco.`,
        );
      } else {
        console.error(
          `✗ migration ${nome} falhou (roda fora de transacao: pode ter ficado pela metade).`,
        );
      }
      throw e;
    }
    console.log(`✓ migration ${nome}`);
    aplicou++;
  }
  console.log(aplicou ? `✓ ${aplicou} migration(s) aplicada(s)` : "· nenhuma migration pendente");

  // 5. Cadastros básicos. Idempotente por construção (cada INSERT é guardado
  //    por `if not exists`), então numa atualização de versão ele repõe o que
  //    faltar sem tocar no que o cliente já editou pelas telas.
  const seedConfig = join(dir, "seed-config.sql");
  if (existsSync(seedConfig)) {
    const lotes = readFileSync(seedConfig, "utf8")
      .split(/^\s*GO\s*$/gim)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const lote of lotes) await pool.request().batch(lote);
    const n = await pool.request().query(`select count(*) as n from funcoes`);
    console.log(`✓ cadastros básicos aplicados (${n.recordset[0].n} funções)`);
  } else {
    console.log("· seed-config.sql ausente — cadastros NÃO foram populados");
  }

  if (log && !passouParaSimple) descreverLog(dbName, log, "=== AVISO: LOG DE TRANSACOES ===");

  await pool.close();
  console.log("\n=== Banco pronto para uso ===");
  process.exit(0);
}

/**
 * Banco no modo de recuperação FULL sem backup do log (1.4.1).
 *
 * No modo FULL o SQL Server guarda no log tudo o que foi gravado até alguém
 * fazer `BACKUP LOG`. A rotina de backup do SGConexos faz só o backup
 * completo; sem a do log, o arquivo cresce até encher, e daí em diante o
 * banco recusa TODA gravação (erro 9002). Foi o que parou a base do cliente em
 * 26/10/2026.
 *
 * Devolve `null` quando está tudo bem: modo SIMPLE, ou backup do log nas
 * últimas 24 horas (quem faz backup do log escolheu o FULL de propósito).
 * Sem permissão de ler o msdb, decide só pelo modo.
 */
async function situacaoDoLog(pool, dbName) {
  try {
    const r = await pool
      .request()
      .input("db", sql.NVarChar, dbName)
      .query(
        `select recovery_model_desc as modo, log_reuse_wait_desc as espera
         from sys.databases where name = @db`,
      );
    const { modo, espera } = r.recordset[0] ?? {};
    if (modo !== "FULL" && modo !== "BULK_LOGGED") return null;
    let ultimo = null;
    try {
      const b = await pool
        .request()
        .input("db", sql.NVarChar, dbName)
        .query(
          `select max(backup_finish_date) as ultimo from msdb.dbo.backupset
          where database_name = @db and type = 'L'`,
        );
      ultimo = b.recordset[0]?.ultimo ?? null;
    } catch {
      // sem acesso ao msdb: decide só pelo modo
    }
    if (ultimo && Date.now() - new Date(ultimo).getTime() < 24 * 3600 * 1000) return null;
    return { modo, espera, ultimo };
  } catch (e) {
    console.warn(`· não foi possível conferir o modo de recuperação: ${e?.message || e}`);
    return null;
  }
}

/**
 * O bloco que o instalador lê do log e mostra na tela, entre o marcador (em
 * ASCII) e a linha "=== ..." seguinte ou o fim.
 */
function descreverLog(dbName, { modo, espera, ultimo }, marcador) {
  console.warn("");
  console.warn(marcador);
  console.warn(
    `O banco "${dbName}" está no modo de recuperação ${modo}` +
      (ultimo
        ? `, e o último backup do log foi em ${new Date(ultimo).toLocaleString("pt-BR")}.`
        : ", e não encontramos backup do log de transações."),
  );
  if (espera === "LOG_BACKUP")
    console.warn("O log já está esperando um backup do log para liberar espaço.");
  console.warn(
    "Nesse modo o log só libera espaço com BACKUP LOG. Sem ele, o log enche e o banco " +
      "recusa toda gravação (o SGConexos para). A rotina de backup do SGConexos faz só o " +
      "backup completo, que continua valendo no modo SIMPLE.",
  );
  console.warn("=== fim ===");
}

/**
 * Passa o banco para o modo SIMPLE e libera o log (1.4.1, a pedido de quem
 * instala). No SIMPLE o log se reaproveita sozinho a cada CHECKPOINT. Sem
 * backup do log, o FULL não dava recuperação ponto a ponto nenhuma; o backup
 * completo diário continua igual. Pede ALTER no banco (o `db_owner` tem).
 *
 * Funciona com o log já cheio: é o remédio do próprio SQL Server para o erro
 * 9002 por LOG_BACKUP. Se falhar (sem permissão, por exemplo), avisa e segue.
 */
async function passarParaSimple(pool, dbName) {
  try {
    await pool.request().batch(`ALTER DATABASE CURRENT SET RECOVERY SIMPLE`);
    await pool.request().batch(`CHECKPOINT`);
    console.log(`✓ banco "${dbName}" passou para o modo de recuperação SIMPLE`);
  } catch (e) {
    console.warn("");
    console.warn("=== AVISO: LOG DE TRANSACOES ===");
    console.warn(
      `Não foi possível passar o banco "${dbName}" para o modo SIMPLE: ${e?.message || e}. ` +
        "Peça ao administrador do SQL Server para fazer isso (veja o manual, " +
        '"Backup do log de transações").',
    );
    console.warn("=== fim ===");
    return true; // o aviso já saiu; não repetir no fim
  }
  // Devolve ao disco o que o log cresceu. Uma vez só, e não é obrigatório:
  // se não reduzir (parte ativa no fim do arquivo), o espaço já está livre
  // DENTRO do log, que é o que destrava as gravações.
  try {
    const f = await pool
      .request()
      .query(`select file_id as id, size / 128 as mb from sys.database_files where type = 1`);
    for (const { id, mb } of f.recordset) {
      if (mb <= 1024) continue;
      // `file_id` é inteiro vindo do próprio banco: entra direto no comando.
      await pool.request().batch(`DBCC SHRINKFILE (${Number(id)}, 1024) WITH NO_INFOMSGS`);
      const d = await pool
        .request()
        .query(`select size / 128 as mb from sys.database_files where file_id = ${Number(id)}`);
      console.log(`✓ log reduzido de ${mb} MB para ${d.recordset[0]?.mb} MB`);
    }
  } catch (e) {
    console.warn(
      `· o log não foi reduzido (${e?.message || e}); o espaço dentro dele já está livre`,
    );
  }
  return true;
}

/**
 * O driver não distingue "senha errada" de "banco não existe": nos dois casos
 * o tedious entrega `ELOGIN / Login failed for user`, engolindo o detalhe 4060
 * do SQL Server (verificado contra o SQL Server 2022). O desempate é tentar
 * uma segunda conexão SEM especificar banco: se essa passa, a credencial está
 * certa e o problema é o banco.
 */
async function credenciaisValidas() {
  try {
    const cfg = conexao(undefined);
    delete cfg.database;
    const p = await new sql.ConnectionPool(cfg).connect();
    await p.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * Traduz o erro do driver para uma frase que sirva a quem está com o
 * instalador aberto: o setup.exe mostra as últimas linhas desta saída numa
 * caixa de mensagem, e "ELOGIN" sozinho não diz a ninguém o que fazer.
 */
async function diagnostico(e) {
  const cod = e?.code || e?.originalError?.code || "";
  const txt = `${e?.message || ""} ${e?.originalError?.message || ""}`;
  const banco = process.env.SQLSERVER_DATABASE;
  const alvo = `${process.env.SQLSERVER_HOST || "localhost"}${
    process.env.SQLSERVER_INSTANCE
      ? "\\" + process.env.SQLSERVER_INSTANCE
      : ":" + (process.env.SQLSERVER_PORT || 1433)
  }`;

  if (cod === "ESOCKET" || cod === "ETIMEOUT" || /getaddrinfo|ENOTFOUND/i.test(txt))
    return (
      `Não foi possível chegar ao SQL Server em ${alvo}.\n` +
      `Verifique, no servidor do banco: TCP/IP habilitado, porta liberada no firewall e, ` +
      `em instância nomeada, o serviço SQL Server Browser em execução.`
    );

  if (cod === "ELOGIN" || /login failed|falha de logon/i.test(txt)) {
    if (await credenciaisValidas())
      return (
        `O login "${process.env.SQLSERVER_USER}" está correto, mas não consegue abrir o banco ` +
        `"${banco}" — ele não existe ou este login não tem acesso a ele.\n` +
        `Se o banco ainda não foi criado, tire a linha SQLSERVER_CRIAR_BANCO=false do .env ` +
        `(exige permissão de criar bancos) ou peça ao administrador do SQL Server para criá-lo ` +
        `e conceder db_owner ao login.`
      );
    return `Usuário ou senha do SQL Server inválidos (login "${process.env.SQLSERVER_USER}" em ${alvo}).`;
  }

  if (/create database permission|permission was denied/i.test(txt))
    return (
      `O login "${process.env.SQLSERVER_USER}" não tem permissão para criar o banco "${banco}".\n` +
      `Peça ao administrador do SQL Server para criar o banco e conceder db_owner nele; ` +
      `depois acrescente SQLSERVER_CRIAR_BANCO=false ao .env.`
    );

  return "";
}

main().catch(async (e) => {
  let dica = "";
  try {
    dica = await diagnostico(e);
  } catch {
    /* o diagnóstico é um extra; nunca pode esconder o erro original */
  }
  console.error("\n=== A configuração do banco FALHOU ===");
  if (dica) console.error(dica);
  console.error(`\nDetalhe técnico: ${e?.message || e}`);
  process.exit(1);
});
