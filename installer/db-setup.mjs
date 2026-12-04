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
 * Duas máquinas no mesmo banco (1.4.36): os passos 2 a 4 (e o backup antes
 * deles) rodam dentro da trava `sgconexos-migracoes:<banco>` do SQL Server; o
 * instalador da segunda máquina espera a primeira terminar e encontra tudo
 * aplicado. Ver `comTravaDasMigracoes`.
 *
 *   5. (1.4.28) com SG_LOGIN_APP, cria ou reaproveita o LOGIN DEDICADO do
 *      sistema e grava ele, e não o login de instalação, no .env. Ver
 *      `loginDedicado`.
 *
 * A conexão vem das variáveis SQLSERVER_* (do .env ao lado, ou já no ambiente).
 *
 * Variáveis que só o instalador passa (1.4.28):
 *   SG_CREDENCIAIS_SETUP  caminho de um arquivo temporário com SQLSERVER_USER e
 *                         SQLSERVER_PASSWORD do login de INSTALAÇÃO (o digitado
 *                         no assistente). Prevalece sobre o .env. A senha nunca
 *                         passa por linha de comando nem por variável de ambiente.
 *   SG_LOGIN_APP          nome do login dedicado a criar (ex.: sgconexos_app).
 *   SG_LOGIN_EXISTENTE    (1.4.33) o que fazer quando o login dedicado JÁ EXISTE
 *                         no SQL Server e não é o próprio login informado:
 *                           perguntar  para com o código 6, ANTES de alterar
 *                                      qualquer coisa, e o instalador pergunta
 *                                      se pode trocar a senha dele;
 *                           manter     (só na atualização) não toca no login: o
 *                                      sistema continua com o login do .env;
 *                           outro      (kit manual, ou "Sim" na pergunta) troca
 *                                      a senha, como até a 1.4.32, e avisa.
 * Sai com código 5 quando o banco ficou pronto mas o login dedicado não pôde
 * ser criado (o instalador avisa; ver `loginDedicado`).
 *
 * Linhas CHAVE=VALOR na saída são para o instalador ler: SYSADMIN=1 e
 * BACKUP_ARQUIVO=<caminho do backup feito antes das migrations>.
 */
import { readFileSync, readdirSync, existsSync, appendFileSync, writeFileSync } from "node:fs";
import { randomBytes, randomInt } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const aqui = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
export const sql = require("mssql");

// ── .env ao lado do script (se as variáveis ainda não estiverem no ambiente) ──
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

/**
 * O `.env` da instalação em UTF-8 (1.4.33).
 *
 * O sistema (start-server.mjs) e este script leem o `.env` como UTF-8. Até a
 * 1.4.32 o instalador gravava em ANSI, e um `.env` do kit manual salvo pelo
 * Bloco de Notas antigo também sai em ANSI: toda letra acentuada chegava
 * trocada ao sistema, e o `gravarCredenciaisNoEnv`, ao regravar o arquivo,
 * tornava a troca definitiva.
 *
 * Aqui o arquivo é conferido linha a linha, nos BYTES: a linha que é UTF-8
 * válido fica como está; a que não é foi escrita em ANSI (Windows-1252, o do
 * Windows em português) e é convertida. Havendo o que mudar (ou um BOM no
 * começo, que o sistema leria como parte da primeira chave), o arquivo é
 * regravado no MESMO lugar, o que mantém as permissões. Só quando o `.env`
 * está ao lado deste script, que é o arranjo da instalação.
 *
 * Devolve true quando regravou. Falhar aqui não interrompe nada.
 */
function normalizarEnvUtf8(arquivoEnv = join(aqui, ".env")) {
  try {
    if (!existsSync(arquivoEnv)) return false;
    const bruto = readFileSync(arquivoEnv);
    let mudou = false;
    let inicio = 0;
    if (bruto.length >= 3 && bruto[0] === 0xef && bruto[1] === 0xbb && bruto[2] === 0xbf) {
      inicio = 3;
      mudou = true;
    }
    const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    let ansi;
    try {
      ansi = new TextDecoder("windows-1252");
    } catch {
      ansi = new TextDecoder("latin1");
    }
    let texto = "";
    let comeco = inicio;
    for (let i = inicio; i <= bruto.length; i++) {
      if (i < bruto.length && bruto[i] !== 0x0a) continue;
      // A linha vai com a quebra dela (CRLF ou LF), para o arquivo sair igual.
      const linha = bruto.subarray(comeco, Math.min(i + 1, bruto.length));
      comeco = i + 1;
      try {
        texto += utf8.decode(linha);
      } catch {
        texto += ansi.decode(linha);
        mudou = true;
      }
    }
    if (!mudou) return false;
    writeFileSync(arquivoEnv, texto, "utf8");
    return true;
  } catch (erro) {
    console.log(`· não foi possível conferir a codificação do .env (${erro?.message || erro})`);
    return false;
  }
}

/**
 * Login de INSTALAÇÃO (1.4.28). O assistente grava usuário e senha num arquivo
 * na pasta temporária do próprio setup (acesso só do administrador que o
 * executa) e passa aqui apenas o CAMINHO. Os valores prevalecem sobre o .env:
 * são eles que criam o banco e rodam as migrations; o .env recebe o login
 * dedicado no fim (`loginDedicado`).
 *
 * A senha não leva `trim`: espaço no começo ou no fim pode fazer parte dela.
 */
function carregarCredenciaisDeSetup() {
  const arq = process.env.SG_CREDENCIAIS_SETUP;
  if (!arq) return false;
  if (!existsSync(arq))
    throw new Error(`arquivo de credenciais de instalação não encontrado: ${arq}`);
  for (const linha of readFileSync(arq, "utf8").split("\n")) {
    const conteudo = linha.replace(/\r$/, "");
    const i = conteudo.indexOf("=");
    if (i === -1) continue;
    const chave = conteudo.slice(0, i).trim();
    if (chave === "SQLSERVER_USER") process.env.SQLSERVER_USER = conteudo.slice(i + 1).trim();
    if (chave === "SQLSERVER_PASSWORD") process.env.SQLSERVER_PASSWORD = conteudo.slice(i + 1);
  }
  if (!process.env.SQLSERVER_USER || !process.env.SQLSERVER_PASSWORD)
    throw new Error("o arquivo de credenciais de instalação está incompleto.");
  return true;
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
 * sistema sobe e le o que ja esta gravado, mas recusa guardar segredo novo
 * (1.4.34), dizendo na tela que falta a chave.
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
  } catch (erro) {
    console.log(
      `· chave dos segredos NAO gerada (${erro?.message || erro}); o sistema recusara guardar segredo novo ate a chave existir`,
    );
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
    // 1.4.28: sem a chave, o certificado do SQL Server é VALIDADO. Aceitar
    // qualquer certificado só quando o .env pede (SQLSERVER_TRUST_CERT=true),
    // como o instalador grava quando a caixa "aceitar sem validar" fica marcada.
    trustServerCertificate: String(SQLSERVER_TRUST_CERT).trim().toLowerCase() === "true",
    ...(SQLSERVER_INSTANCE ? { instanceName: SQLSERVER_INSTANCE } : {}),
    enableArithAbort: true,
  };
}

export function conexao(database) {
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

/** `]` dentro de um nome entre colchetes do T-SQL é escrito `]]`. */
const entreColchetes = (nome) => `[${String(nome).replace(/]/g, "]]")}]`;

/**
 * A causa de verdade de um erro do SQL Server. O BACKUP termina com "BACKUP
 * DATABASE is terminating abnormally", e o motivo (pasta que não existe, sem
 * permissão, disco cheio, edição que não comprime) vem nas mensagens
 * ANTERIORES, que o driver guarda em `precedingErrors`.
 */
function motivoDoErro(erro) {
  const antes = (erro?.precedingErrors ?? []).map((anterior) => anterior.message);
  return [...antes, erro?.message ?? String(erro)].join(" ");
}

/**
 * O backup foi recusado porque esta edição não comprime? É o erro 1844
 * ("BACKUP DATABASE WITH COMPRESSION is not supported on Express Edition"),
 * que pode vir como o erro principal ou entre os anteriores.
 */
function semCompressao(erro) {
  return [erro, ...(erro?.precedingErrors ?? [])].some(
    (erroDoDriver) =>
      erroDoDriver?.number === 1844 || /compression/i.test(String(erroDoDriver?.message)),
  );
}

// ── Backup ANTES de alterar o banco (passo 3) ───────────────────────────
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
async function backupAntesDeMigrar(pool, dbName, pendentes) {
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
    const resultado = await pool
      .request()
      .query(`select cast(serverproperty('InstanceDefaultBackupPath') as nvarchar(4000)) as p`);
    // O SQL Server devolve a pasta COM ou SEM a barra no fim, conforme a
    // instalacao. Sem a barra, juntar direto dava "...\MSSQL\Backupsgconexos_
    // antes_de_...bak": um arquivo FORA da pasta de backup, que a limpeza do
    // backup-rotina.mjs nunca encontra (1.4.33; mesmo cuidado de la).
    let pasta = resultado.recordset[0].p || "";
    const sep = pasta.includes("/") ? "/" : "\\";
    if (pasta && !pasta.endsWith(sep)) pasta += sep;
    const destino = pasta + arquivo;
    const alvo = destino.replace(/'/g, "''");
    const rotulo = `SGConexos antes da versao ${versao}`.replace(/'/g, "''");
    // CHECKSUM: o SQL Server confere cada pagina ao gravar, e o arquivo pode
    // ser conferido depois (RESTORE VERIFYONLY ... WITH CHECKSUM).
    const comando = (comprimir) =>
      `backup database ${entreColchetes(dbName)} to disk = N'${alvo}' ` +
      `with init, checksum${comprimir ? ", compression" : ""}, name = N'${rotulo}'`;

    console.log(`· gerando backup: ${destino}`);
    try {
      await pool.request().query(comando(true));
    } catch (erro) {
      // SQL Server Express nao comprime backup (erro 1844). Ate a 1.4.32 isso
      // caia em "nao foi possivel gerar o backup" em TODA atualizacao com
      // mudanca no banco; agora repete sem compressao, como o backup diario.
      if (!semCompressao(erro)) throw erro;
      console.log(
        "· este SQL Server nao comprime backup (edicao Express): repetindo sem compressao",
      );
      await pool.request().query(comando(false));
    }
    console.log("✓ backup gerado, com CHECKSUM. O arquivo fica no SERVIDOR do SQL Server, em:");
    console.log(`  ${destino}`);
    // Para o instalador: e o caminho que ele mostra se a atualizacao falhar.
    console.log(`BACKUP_ARQUIVO=${destino}`);
  } catch (erro) {
    console.error("");
    console.error("=== NAO FOI POSSIVEL GERAR O BACKUP ===");
    console.error(
      `As ${pendentes.length} atualizacao(oes) pendente(s) do banco NAO foram aplicadas.`,
    );
    console.error(`Motivo: ${motivoDoErro(erro)}`);
    console.error("");
    console.error(
      `Causas comuns: o login "${process.env.SQLSERVER_USER}" nao tem a permissao ` +
        `BACKUP DATABASE, ou falta espaco no disco do servidor SQL.`,
    );
    await pool.close();
    process.exit(3);
  }
}

/** Nome da trava do banco que só deixa UM instalador migrar por vez (1.4.36). */
export const TRAVA_MIGRACOES = "sgconexos-migracoes";
/**
 * O nome da trava leva o nome do banco: ela fica no `master` (ver
 * `comTravaDasMigracoes`), e QAS e PRD podem estar na mesma instância.
 */
export const nomeDaTravaDeMigracoes = (dbName) => `${TRAVA_MIGRACOES}:${dbName}`.slice(0, 255);
/** Quanto o segundo instalador espera o primeiro terminar: 10 min (1.4.36). */
export const ESPERA_MIGRACOES_MS = 600000;

/**
 * Executa `fn` segurando a trava `sgconexos-migracoes:<banco>` do SQL Server
 * (1.4.36).
 *
 * O PRD roda em duas máquinas com o MESMO banco, e o instalador roda nas
 * duas. Ao mesmo tempo, as duas liam `schema_migrations`, achavam a mesma
 * migration pendente e a aplicavam duas vezes: a segunda quebrava na chave de
 * `schema_migrations`, ou pior, repetia o que não era idempotente. Agora
 * quem chega depois ESPERA (até `esperaMs`) a primeira terminar, e então lê
 * `schema_migrations` de novo e encontra tudo aplicado.
 *
 * A trava pertence a uma transação aberta numa conexão separada, que só a
 * segura (`sp_getapplock` com @LockOwner = 'Transaction'); o backup e as
 * migrations correm nas conexões de `pool`. Se este processo morre, a conexão
 * cai e o SQL Server solta a trava sozinho. Mesmo desenho de
 * src/db/trava-do-banco.ts, que este script não enxerga.
 *
 * O pedido da trava tem o próprio tempo limite, maior que a espera: com o
 * limite de um pedido comum, o driver cancelaria a espera antes da hora.
 */
export async function comTravaDasMigracoes(pool, dbName, fn, esperaMs = ESPERA_MIGRACOES_MS) {
  const nome = nomeDaTravaDeMigracoes(dbName);
  // A conexão da trava fica no `master`, e não no banco do sistema: a
  // migration 028 faz ALTER DATABASE ... WITH ROLLBACK IMMEDIATE, que derruba
  // toda conexão ligada ao banco, inclusive a que segurasse a trava (e a da
  // outra máquina, esperando por ela). Sem acesso ao `master`, a trava fica
  // no próprio banco, e a 028 ainda pode derrubá-la (e soltá-la antes da
  // hora). Isso só acontece numa base em que a 028 está pendente: um banco
  // NOVO (ou anterior à 1.4.x). Num banco já migrado até a 028, o recurso
  // funciona igual no próprio banco.
  let dedicada = null;
  try {
    dedicada = await new sql.ConnectionPool({
      ...conexao("master"),
      pool: { max: 1, min: 0 },
    }).connect();
  } catch (erro) {
    console.log(
      `· sem acesso ao banco master (${erro?.message || erro}): a trava das migrations fica no ` +
        "próprio banco",
    );
  }
  const transacao = new sql.Transaction(dedicada ?? pool);
  try {
    await transacao.begin();
    console.log("· pedindo a trava das migrations (outra máquina pode estar atualizando o banco)");
    const pedido = new sql.Request(transacao, { requestTimeout: esperaMs + 60000 });
    pedido.input("nome", sql.NVarChar(255), nome);
    pedido.input("espera", sql.Int, esperaMs);
    const resultado = await pedido.query(
      `declare @r int;
       exec @r = sp_getapplock @Resource = @nome, @LockMode = 'Exclusive',
                               @LockOwner = 'Transaction', @LockTimeout = @espera;
       select @r as r`,
    );
    // 0 = concedida, 1 = concedida depois de esperar; negativo = não conseguiu.
    const codigo = resultado.recordset[0]?.r ?? -999;
    if (codigo < 0)
      throw new Error(
        `outra instalação está atualizando este banco há mais de ${Math.round(esperaMs / 60000)} ` +
          `minutos (trava "${nome}", código ${codigo}). Espere ela terminar e rode de novo.`,
      );
    if (codigo === 1)
      console.log("· outra máquina estava atualizando o banco: esperei ela terminar");
  } catch (erro) {
    await desfazerTrava(transacao, dedicada);
    throw erro;
  }
  let saida;
  try {
    saida = await fn();
  } catch (erro) {
    await desfazerTrava(transacao, dedicada);
    throw erro;
  }
  // O trabalho já está feito: um commit que falha aqui (a conexão da trava
  // caiu) só quer dizer que a trava foi solta antes da hora, não que a
  // atualização falhou.
  try {
    await transacao.commit();
  } catch (erro) {
    console.log(
      `· a trava das migrations foi solta antes do fim (${erro?.message || erro}); ` +
        "as atualizações do banco foram aplicadas",
    );
  }
  await dedicada?.close().catch(() => {});
  return saida;
}

/** Desfaz a transação da trava (o que a solta) sem trocar o erro original. */
async function desfazerTrava(transacao, dedicada) {
  try {
    await transacao.rollback();
  } catch {
    // Já desfeita pelo SQL Server, ou a conexão caiu: a trava foi junto.
  }
  await dedicada?.close().catch(() => {});
}

/**
 * Passos 2 a 5 da instalação: schema (só em base nova), backup antes de
 * migrar, as migrations pendentes e os cadastros básicos, TODOS dentro da
 * trava das migrations
 * (1.4.36, ver `comTravaDasMigracoes`). Exportada para o roteiro de duas
 * máquinas (scripts/verificar-backup-e2e.ts) poder chamá-la sem o resto do
 * setup.
 *
 * `dir` é a pasta com init.sql e migrations/ (ver `localBanco`). Devolve
 * quantas migrations esta chamada aplicou.
 */
export function etapaDasMigracoes({ pool, dbName, dir, esperaMs }) {
  return comTravaDasMigracoes(pool, dbName, () => etapaSemTrava({ pool, dbName, dir }), esperaMs);
}

async function etapaSemTrava({ pool, dbName, dir }) {
  // 2. Schema completo — só numa base nova (init.sql não é idempotente).
  const jaTemSchema = await pool.request().query(`select object_id('dbo.managed_users','U') as id`);
  if (!jaTemSchema.recordset[0].id) {
    await pool.request().batch(readFileSync(join(dir, "init.sql"), "utf8"));
    console.log("✓ schema criado (init.sql)");
  } else {
    console.log("· schema já existe — pulando init.sql");
  }

  // 4. Migrations pendentes + controle de versão. Lidas só DEPOIS de obtida a
  //    trava (1.4.36): a outra máquina pode ter acabado de aplicar tudo.
  await pool.request().batch(`
    IF OBJECT_ID('dbo.schema_migrations','U') IS NULL
      CREATE TABLE schema_migrations (
        nome NVARCHAR(200) NOT NULL CONSTRAINT pk_schema_migrations PRIMARY KEY,
        aplicado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_schema_migrations_data DEFAULT SYSDATETIMEOFFSET()
      );`);
  const aplicadas = new Set(
    (await pool.request().query(`select nome from schema_migrations`)).recordset.map(
      (linha) => linha.nome,
    ),
  );
  const migDir = join(dir, "migrations");
  const arquivos = existsSync(migDir)
    ? readdirSync(migDir)
        .filter((arquivo) => arquivo.endsWith(".sql"))
        .sort()
    : [];
  const pendentes = arquivos.filter((arquivo) => !aplicadas.has(arquivo));

  // Banco MAIS NOVO que este pacote (1.4.22): há migration aplicada que este
  // instalador não conhece. Acontece ao voltar para a versão anterior depois
  // de uma atualização, ou ao restaurar o backup de um ambiente mais novo. O
  // sistema pode pedir ao banco algo que mudou de forma; por isso o aviso, e
  // não uma recusa — voltar à versão anterior é um caminho previsto.
  const desconhecidas = [...aplicadas].filter((nome) => !arquivos.includes(nome)).sort();
  if (arquivos.length && desconhecidas.length) {
    console.log("");
    console.log("=== AVISO: O BANCO ESTA NUMA VERSAO MAIS NOVA QUE ESTE INSTALADOR ===");
    console.log(
      `O banco tem ${desconhecidas.length} atualizacao(oes) que este pacote nao conhece: ` +
        desconhecidas.join(", "),
    );
    console.log("Instale a versao do sistema que corresponde ao banco.");
    // Fecha o bloco: o instalador mostra na tela o que esta entre o marcador e
    // o proximo "===" (1.4.33; antes este aviso so ia para o registro).
    console.log("=== fim ===");
    console.log("");
  }

  // 3. Backup ANTES de alterar o banco (ver `backupAntesDeMigrar`).
  await backupAntesDeMigrar(pool, dbName, pendentes);

  let aplicou = 0;
  for (const nome of pendentes) {
    const texto = readFileSync(join(migDir, nome), "utf8");
    const lotes = texto
      .split(/^\s*GO\s*$/gim)
      .map((trecho) => trecho.trim())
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
    } catch (erro) {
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
      throw erro;
    }
    console.log(`✓ migration ${nome}`);
    aplicou++;
  }
  console.log(aplicou ? `✓ ${aplicou} migration(s) aplicada(s)` : "· nenhuma migration pendente");

  // 5. Cadastros básicos. Idempotente por construção (cada INSERT é guardado
  //    por `if not exists`), então numa atualização de versão ele repõe o que
  //    faltar sem tocar no que o cliente já editou pelas telas. Dentro da
  //    trava (1.4.36): duas máquinas ao mesmo tempo passariam as duas pelo
  //    `if not exists` e gravariam o mesmo cadastro duas vezes.
  const seedConfig = join(dir, "seed-config.sql");
  if (existsSync(seedConfig)) {
    const lotes = readFileSync(seedConfig, "utf8")
      .split(/^\s*GO\s*$/gim)
      .map((trecho) => trecho.trim())
      .filter(Boolean);
    for (const lote of lotes) await pool.request().batch(lote);
    const contagem = await pool.request().query(`select count(*) as n from funcoes`);
    console.log(`✓ cadastros básicos aplicados (${contagem.recordset[0].n} funções)`);
  } else {
    console.log("· seed-config.sql ausente — cadastros NÃO foram populados");
  }

  return aplicou;
}

async function main() {
  const modoSetup = carregarCredenciaisDeSetup();
  if (normalizarEnvUtf8()) console.log("✓ .env regravado em UTF-8 (tinha linhas em ANSI, ou BOM)");
  carregarEnv();
  if (garantirChaveDosSegredos() === "gerada")
    console.log("✓ chave dos segredos gerada no .env (SG_CHAVE_SEGREDOS)");
  const dbName = process.env.SQLSERVER_DATABASE;
  if (!dbName) throw new Error("SQLSERVER_DATABASE não definida (verifique o .env).");
  const dir = localBanco();

  // 0. O login dedicado JÁ EXISTE no SQL Server? (1.4.33) Conferido na
  //    primeira conexão que abrir, ANTES de qualquer alteração: usá-lo exige
  //    trocar a senha dele, e outro servidor de aplicação que use o mesmo login
  //    perde a conexão com o banco. Até a 1.4.32 a senha era trocada sem aviso.
  //    Ver SG_LOGIN_EXISTENTE no cabeçalho.
  const loginApp = (process.env.SG_LOGIN_APP || "").trim();
  const decisaoLogin = (process.env.SG_LOGIN_EXISTENTE || "").trim().toLowerCase();
  let loginConferido = false;
  let manterLoginExistente = false;
  const conferirLoginExistente = async (conexaoAberta) => {
    if (loginConferido || !loginApp) return;
    loginConferido = true;
    if (!(await loginJaExiste(conexaoAberta, loginApp))) return;
    // "manter" só serve à atualização: na instalação o sistema ficaria sem login.
    if (decisaoLogin === "perguntar" || (decisaoLogin === "manter" && modoSetup)) {
      console.warn("");
      console.warn("=== PERGUNTA: LOGIN JA EXISTE ===");
      console.warn(
        `O login "${loginApp}" já existe neste SQL Server. Para o sistema usá-lo, a senha dele ` +
          "precisa ser trocada, e outro servidor de aplicação que use o mesmo login perde a " +
          "conexão com o banco. Nada foi alterado.",
      );
      console.warn("=== fim ===");
      await conexaoAberta.close();
      process.exit(6);
    }
    manterLoginExistente = decisaoLogin === "manter";
  };

  // 1. Cria o banco se não existir (conectando no master).
  if (process.env.SQLSERVER_CRIAR_BANCO === "false") {
    console.log(
      `· criação do banco desativada (SQLSERVER_CRIAR_BANCO=false) — "${dbName}" deve existir`,
    );
  } else {
    const master = await new sql.ConnectionPool(conexao("master")).connect();
    await conferirLoginExistente(master);
    // O nome vai como PARÂMETRO para o db_id e com `]` dobrado para o comando.
    await master
      .request()
      .input("db", sql.NVarChar, dbName)
      .query(`if db_id(@db) is null create database ${entreColchetes(dbName)}`);
    await master.close();
    console.log(`✓ banco "${dbName}" pronto`);
  }

  const pool = await new sql.ConnectionPool(conexao(dbName)).connect();
  await conferirLoginExistente(pool);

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

  // 2-5. Schema, backup antes de migrar, migrations e cadastros básicos: ver
  //      `etapaDasMigracoes`.
  await etapaDasMigracoes({ pool, dbName, dir });

  if (log && !passouParaSimple) descreverLog(dbName, log, "=== AVISO: LOG DE TRANSACOES ===");

  // 6. Login com que o SISTEMA vai rodar (1.4.28).
  let codigo = 0;
  if (loginApp && !manterLoginExistente) {
    codigo = await loginDedicado(pool, dbName, loginApp, modoSetup);
  } else {
    if (manterLoginExistente) {
      // O instalador mostra (ou, no modo silencioso, registra) este bloco.
      console.warn("");
      console.warn("=== AVISO: LOGIN EXISTENTE MANTIDO ===");
      console.warn(
        `O login "${loginApp}" já existe neste SQL Server e foi MANTIDO como está: a senha dele ` +
          `NÃO foi trocada, e o sistema continua com o login "${process.env.SQLSERVER_USER}" do .env.`,
      );
      console.warn(
        `Para passar o sistema para o login "${loginApp}" depois: execute o instalador pelo ` +
          "assistente (sem /SILENT), que pergunta antes de trocar a senha dele; ou, sem trocar a " +
          `senha, grave no .env SQLSERVER_USER=${loginApp} e a senha atual dele em ` +
          "SQLSERVER_PASSWORD, e reinicie o serviço.",
      );
      console.warn("=== fim ===");
    }
    if (modoSetup)
      gravarCredenciaisNoEnv(process.env.SQLSERVER_USER, process.env.SQLSERVER_PASSWORD);
    await avisarSeSysadmin(pool);
  }

  await pool.close();
  console.log("\n=== Banco pronto para uso ===");
  process.exit(codigo);
}

// ── Login dedicado (1.4.28) ──────────────────────────────────────────────────
//
// Até a 1.4.27 o serviço rodava com o login digitado no assistente — em geral
// o `sa`. Uma falha no sistema virava controle total do SQL Server inteiro.
// Agora o login digitado só INSTALA; o sistema roda com um login próprio, com
// db_owner SÓ neste banco. É o mínimo de que o sistema precisa: a carga usa o
// bulk insert do TDS sem disparar gatilhos nem checar restrições, o que pede
// ALTER na tabela; "zerar a carga" e a rotina diária fazem BACKUP DATABASE; e a
// atualização de versão roda as migrations com este mesmo login.

/** Senha forte e aleatória: 40 caracteres com os quatro tipos que a política do Windows cobra. */
function gerarSenha(tamanho = 40) {
  // Sem aspas, `;`, `=`, `#`, espaço e `\`: a senha vai para o .env, para a
  // string de conexão do teste do instalador e para um literal T-SQL.
  const grupos = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "-_.!*+@%"];
  const todos = grupos.join("");
  for (;;) {
    let candidata = "";
    for (let i = 0; i < tamanho; i++) candidata += todos[randomInt(todos.length)];
    if (grupos.every((grupo) => [...candidata].some((caractere) => grupo.includes(caractere))))
      return candidata;
  }
}

/**
 * Grava SQLSERVER_USER e SQLSERVER_PASSWORD no .env DA INSTALAÇÃO,
 * substituindo as linhas que houver. Reescreve o MESMO arquivo (sem apagar
 * nem renomear) para manter as permissões que o instalador já aplicou nele.
 */
function gravarCredenciaisNoEnv(usuario, senha, arquivoEnv = join(aqui, ".env")) {
  if (!existsSync(arquivoEnv)) throw new Error(`.env não encontrado em ${arquivoEnv}`);
  const atual = readFileSync(arquivoEnv, "utf8");
  const quebra = atual.includes("\r\n") ? "\r\n" : "\n";
  const linhas = atual.split(/\r?\n/);
  const trocar = (chave, valor) => {
    const re = new RegExp(`^\\s*${chave}\\s*=`);
    const i = linhas.findIndex((linha) => re.test(linha));
    if (i >= 0) {
      linhas[i] = `${chave}=${valor}`;
      return true;
    }
    return false;
  };
  const faltam = [];
  if (!trocar("SQLSERVER_USER", usuario)) faltam.push(`SQLSERVER_USER=${usuario}`);
  if (!trocar("SQLSERVER_PASSWORD", senha)) faltam.push(`SQLSERVER_PASSWORD=${senha}`);
  let texto = linhas.join(quebra);
  if (faltam.length) {
    if (!texto.endsWith(quebra)) texto += quebra;
    texto += `${quebra}# Login com que o sistema acessa o banco (gravado pelo instalador).${quebra}`;
    texto += faltam.join(quebra) + quebra;
  }
  writeFileSync(arquivoEnv, texto, "utf8");
}

async function ehSysadmin(pool) {
  try {
    const resultado = await pool
      .request()
      .query(`select cast(isnull(is_srvrolemember('sysadmin'), 0) as int) as sa`);
    return resultado.recordset[0].sa === 1;
  } catch {
    return false;
  }
}

/**
 * O login dedicado já existe no SQL Server, como login SQL, e não é o próprio
 * login com que este script está conectado? Sem permissão para enxergar os
 * outros logins a resposta é "não" — e aí ele também não poderia ser alterado.
 */
async function loginJaExiste(conexaoAberta, login) {
  const usuario = process.env.SQLSERVER_USER || "";
  if (usuario.toLowerCase() === login.toLowerCase()) return false;
  try {
    const resultado = await conexaoAberta
      .request()
      .input("l", sql.NVarChar, login)
      .query(`select type from sys.server_principals where name = @l`);
    return resultado.recordset[0]?.type === "S";
  } catch {
    return false;
  }
}

/** Kit manual e atualização sem troca: só avisa. Quem decide o login é a TI. */
async function avisarSeSysadmin(pool) {
  if (!(await ehSysadmin(pool))) return;
  console.warn("");
  console.warn("=== AVISO: LOGIN SYSADMIN ===");
  console.warn(
    `O sistema está usando o login "${process.env.SQLSERVER_USER}", que é sysadmin do SQL Server. ` +
      "Uma falha no sistema daria controle do servidor de banco inteiro. Use um login dedicado " +
      "com db_owner só neste banco (veja o manual de instalação, login dedicado).",
  );
  console.warn("=== fim ===");
}

/**
 * Cria (ou reaproveita) o login dedicado e o grava no .env. Devolve o código
 * de saída: 0 deu certo; 5 não deu, e então:
 *   - instalação nova (`modoSetup`): o .env recebe o login de instalação, para
 *     o sistema subir, e o instalador avisa que ele não deve ser sysadmin;
 *   - atualização: o .env fica como estava.
 * O banco já está pronto nos dois casos: falhar aqui nunca desfaz o que veio antes.
 */
async function loginDedicado(pool, dbName, login, modoSetup) {
  const usuarioSetup = process.env.SQLSERVER_USER;
  const senhaSetup = process.env.SQLSERVER_PASSWORD;
  const setupSysadmin = await ehSysadmin(pool);

  const desistir = (motivo) => {
    console.warn("");
    console.warn("=== LOGIN DEDICADO NAO CRIADO ===");
    console.warn(`Não foi possível criar o login "${login}": ${motivo}`);
    console.warn(`SYSADMIN=${setupSysadmin ? 1 : 0}`);
    if (modoSetup) {
      gravarCredenciaisNoEnv(usuarioSetup, senhaSetup);
      console.warn(`O sistema vai usar o login "${usuarioSetup}", digitado na instalação.`);
    } else {
      console.warn(`O .env não foi alterado: o sistema continua com o login "${usuarioSetup}".`);
    }
    console.warn("=== fim ===");
    return 5;
  };

  // O próprio login digitado já é o dedicado (o DBA o criou, Anexo A).
  if (usuarioSetup && usuarioSetup.toLowerCase() === login.toLowerCase()) {
    if (modoSetup) gravarCredenciaisNoEnv(usuarioSetup, senhaSetup);
    console.log(`· o login informado já é o dedicado ("${login}")`);
    if (setupSysadmin) await avisarSeSysadmin(pool);
    return 0;
  }

  try {
    const permissoes = (
      await pool.request().query(
        `select cast(isnull(has_perms_by_name(null, null, 'ALTER ANY LOGIN'), 0) as int) as logins,
                cast(isnull(is_rolemember('db_owner'), 0) as int) as dono,
                cast(isnull(is_srvrolemember('sysadmin'), 0) as int) as sa`,
      )
    ).recordset[0];
    if (permissoes.logins !== 1)
      return desistir(`o login "${usuarioSetup}" não tem permissão de criar logins no SQL Server.`);
    if (permissoes.dono !== 1 && permissoes.sa !== 1)
      return desistir(`o login "${usuarioSetup}" não é db_owner do banco "${dbName}".`);

    const existente = (
      await pool
        .request()
        .input("l", sql.NVarChar, login)
        .query(`select type from sys.server_principals where name = @l`)
    ).recordset[0];
    if (existente && existente.type !== "S")
      return desistir(`já existe no servidor um login "${login}" que não é login SQL.`);

    const senha = gerarSenha();
    // Nome e senha entram como PARÂMETROS; o comando é montado dentro do
    // próprio SQL Server, com quotename para o nome.
    await pool
      .request()
      .input("l", sql.NVarChar, login)
      .input("p", sql.NVarChar, senha)
      .input("db", sql.NVarChar, dbName)
      .batch(
        `declare @s nvarchar(max), @lit nvarchar(300) = N'N''' + replace(@p, N'''', N'''''') + N'''';
         if suser_id(@l) is null
           set @s = N'create login ' + quotename(@l) + N' with password = ' + @lit +
                    N', default_database = ' + quotename(@db) + N', check_policy = on, check_expiration = off';
         else
           set @s = N'alter login ' + quotename(@l) + N' with password = ' + @lit +
                    N', check_policy = on, check_expiration = off; alter login ' + quotename(@l) + N' enable';
         exec sp_executesql @s;`,
      );
    console.log(
      existente
        ? `✓ login "${login}" já existia: a SENHA dele foi TROCADA por uma nova. Outro servidor ` +
            "de aplicação que usava este login perdeu a conexão com o banco e precisa ser reinstalado " +
            "ou ter o .env corrigido."
        : `✓ login "${login}" criado`,
    );

    // Usuário no banco, ligado ao login, com db_owner. Cobre o usuário órfão
    // (banco restaurado de outro servidor, Anexo E do manual) e o caso de o
    // login já ser o dono do banco (dbo).
    await pool
      .request()
      .input("l", sql.NVarChar, login)
      .batch(
        `declare @u sysname, @s nvarchar(max);
         select @u = name from sys.database_principals where sid = suser_sid(@l);
         if @u is null
         begin
           if exists (select 1 from sys.database_principals where name = @l)
             set @s = N'alter user ' + quotename(@l) + N' with login = ' + quotename(@l);
           else
             set @s = N'create user ' + quotename(@l) + N' for login ' + quotename(@l);
           exec sp_executesql @s;
           set @u = @l;
         end
         if @u <> N'dbo' and isnull(is_rolemember(N'db_owner', @u), 0) <> 1
         begin
           set @s = N'alter role db_owner add member ' + quotename(@u);
           exec sp_executesql @s;
         end`,
      );

    // Prova com o login novo antes de gravar no .env: entra no banco, é
    // db_owner e NÃO é sysadmin.
    const cfg = conexao(dbName);
    cfg.user = login;
    cfg.password = senha;
    const teste = await new sql.ConnectionPool(cfg).connect();
    let resultado;
    try {
      resultado = (
        await teste.request().query(
          `select cast(isnull(is_rolemember('db_owner'), 0) as int) as dono,
                    cast(isnull(is_srvrolemember('sysadmin'), 0) as int) as sa`,
        )
      ).recordset[0];
    } finally {
      await teste.close();
    }
    if (resultado.dono !== 1)
      return desistir(`o login foi criado, mas não ficou db_owner de "${dbName}".`);

    gravarCredenciaisNoEnv(login, senha);
    console.log(
      `✓ o sistema passa a usar o login dedicado "${login}" (db_owner só de "${dbName}")`,
    );
    if (resultado.sa === 1) {
      console.warn("");
      console.warn("=== AVISO: LOGIN SYSADMIN ===");
      console.warn(
        `O login "${login}" já existia e é sysadmin do SQL Server. Peça ao administrador do ` +
          "SQL Server para tirá-lo desse papel: o sistema só precisa de db_owner neste banco.",
      );
      console.warn("=== fim ===");
    }
    return 0;
  } catch (erro) {
    return desistir(erro?.message || String(erro));
  }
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
    const resultado = await pool
      .request()
      .input("db", sql.NVarChar, dbName)
      .query(
        `select recovery_model_desc as modo, log_reuse_wait_desc as espera
         from sys.databases where name = @db`,
      );
    const { modo, espera } = resultado.recordset[0] ?? {};
    if (modo !== "FULL" && modo !== "BULK_LOGGED") return null;
    let ultimo = null;
    try {
      const ultimoBackup = await pool
        .request()
        .input("db", sql.NVarChar, dbName)
        .query(
          `select max(backup_finish_date) as ultimo from msdb.dbo.backupset
          where database_name = @db and type = 'L'`,
        );
      ultimo = ultimoBackup.recordset[0]?.ultimo ?? null;
    } catch {
      // sem acesso ao msdb: decide só pelo modo
    }
    if (ultimo && Date.now() - new Date(ultimo).getTime() < 24 * 3600 * 1000) return null;
    return { modo, espera, ultimo };
  } catch (erro) {
    console.warn(`· não foi possível conferir o modo de recuperação: ${erro?.message || erro}`);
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
  } catch (erro) {
    console.warn("");
    console.warn("=== AVISO: LOG DE TRANSACOES ===");
    console.warn(
      `Não foi possível passar o banco "${dbName}" para o modo SIMPLE: ${erro?.message || erro}. ` +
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
    const arquivosDeLog = await pool
      .request()
      .query(`select file_id as id, size / 128 as mb from sys.database_files where type = 1`);
    for (const { id, mb } of arquivosDeLog.recordset) {
      if (mb <= 1024) continue;
      // `file_id` é inteiro vindo do próprio banco: entra direto no comando.
      await pool.request().batch(`DBCC SHRINKFILE (${Number(id)}, 1024) WITH NO_INFOMSGS`);
      const depoisDeReduzir = await pool
        .request()
        .query(`select size / 128 as mb from sys.database_files where file_id = ${Number(id)}`);
      console.log(`✓ log reduzido de ${mb} MB para ${depoisDeReduzir.recordset[0]?.mb} MB`);
    }
  } catch (erro) {
    console.warn(
      `· o log não foi reduzido (${erro?.message || erro}); o espaço dentro dele já está livre`,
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
    const conexaoTeste = await new sql.ConnectionPool(cfg).connect();
    await conexaoTeste.close();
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
async function diagnostico(erro) {
  const cod = erro?.code || erro?.originalError?.code || "";
  const txt = `${erro?.message || ""} ${erro?.originalError?.message || ""}`;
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

// O roteiro de teste importa este arquivo só pela `etapaDasMigracoes`
// (1.4.36) e marca SG_DB_SETUP_IMPORTADO=1 antes. Ao contrário, não se compara
// `process.argv[1]` com `import.meta.url`: chamado pelo nome curto do Windows
// (C:\PROGRA~1\...), os dois textos não batem, e o setup terminaria com 0
// sem ter feito nada.
if (process.env.SG_DB_SETUP_IMPORTADO !== "1")
  main().catch(async (erro) => {
    let dica = "";
    try {
      dica = await diagnostico(erro);
    } catch {
      /* o diagnóstico é um extra; nunca pode esconder o erro original */
    }
    console.error("\n=== A configuração do banco FALHOU ===");
    if (dica) console.error(dica);
    console.error(`\nDetalhe técnico: ${erro?.message || erro}`);
    process.exit(1);
  });
