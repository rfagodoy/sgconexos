// Camada de acesso ao SQL Server (driver `mssql`/tedious) — substitui o
// Drizzle/pg. Pool único reutilizado entre requisições, com guard no
// globalThis para sobreviver ao hot-reload do Vite em desenvolvimento.
//
// Convenção de bind parameters: as queries usam placeholders @p0, @p1, … e
// recebem os operandos por array posicional. NUNCA concatene entrada do
// usuário no texto SQL — todo operando vai por parâmetro.

import asyncHooks, { type AsyncLocalStorage } from "node:async_hooks";
import sql from "mssql";
import { arredondarDecimal, casasDoCampo, decimalDoBanco } from "@/lib/decimal";

declare global {
  var __mssqlPool: sql.ConnectionPool | undefined;

  var __mssqlPoolConnecting: Promise<sql.ConnectionPool> | undefined;
}

/** Monta a config do pool a partir das variáveis de ambiente. */
function buildConfig(): sql.config {
  const {
    SQLSERVER_HOST,
    SQLSERVER_PORT,
    SQLSERVER_DATABASE,
    SQLSERVER_USER,
    SQLSERVER_PASSWORD,
    SQLSERVER_ENCRYPT,
    SQLSERVER_TRUST_CERT,
    SQLSERVER_INSTANCE,
    SQLSERVER_REQUEST_TIMEOUT,
  } = process.env;

  if (!SQLSERVER_DATABASE) {
    throw new Error(
      "SQLSERVER_DATABASE não definida. Configure as variáveis SQLSERVER_* no .env " +
        "(HOST, PORT, DATABASE, USER, PASSWORD, ENCRYPT, TRUST_CERT).",
    );
  }

  return {
    server: SQLSERVER_HOST || "localhost",
    port: SQLSERVER_PORT ? Number(SQLSERVER_PORT) : 1433,
    database: SQLSERVER_DATABASE,
    user: SQLSERVER_USER,
    password: SQLSERVER_PASSWORD,
    options: {
      // Encrypt por padrão; em SQL Server local com certificado self-signed,
      // TrustServerCertificate evita erro de cadeia de certificação.
      encrypt: SQLSERVER_ENCRYPT ? SQLSERVER_ENCRYPT !== "false" : true,
      // Ausente = valida o certificado (1.4.28; antes aceitava qualquer um). A
      // atualização acrescenta `true` aos `.env` antigos sem a chave.
      trustServerCertificate: SQLSERVER_TRUST_CERT === "true",
      ...(SQLSERVER_INSTANCE ? { instanceName: SQLSERVER_INSTANCE } : {}),
      enableArithAbort: true,
    },
    // O padrão do driver é 15s, curto demais para este sistema: a leitura da
    // planilha para o staging despeja lotes de dezenas de milhares de linhas, e
    // a grade em "Todos" monta blocos que passam de 30s em volume alto — ambos
    // batiam em ETIMEOUT antes de terminar. Ajustável por
    // SQLSERVER_REQUEST_TIMEOUT (ms) quando o servidor do cliente exigir outro
    // teto.
    requestTimeout: SQLSERVER_REQUEST_TIMEOUT ? Number(SQLSERVER_REQUEST_TIMEOUT) : 300_000,
    // 25 conexões (1.1.13; eram 10). Uma importação em segundo plano segura
    // uma conexão por vários minutos, a grade de Conexos abre blocos em
    // paralelo e os totais rodam junto: com 10, qualquer outra tela entrava na
    // fila atrás delas — o "ficou lento em tudo" depois de uma carga grande.
    pool: { max: 25, min: 0, idleTimeoutMillis: 30000 },
  };
}

/** Retorna o pool conectado (criando-o sob demanda, uma única vez). */
export async function getPool(): Promise<sql.ConnectionPool> {
  if (globalThis.__mssqlPool?.connected) return globalThis.__mssqlPool;
  if (globalThis.__mssqlPoolConnecting) return globalThis.__mssqlPoolConnecting;

  globalThis.__mssqlPoolConnecting = (async () => {
    const pool = new sql.ConnectionPool(buildConfig());
    pool.on("error", (err) => {
      // Erros do pool não devem derrubar o processo; loga e descarta o cache
      // para forçar reconexão na próxima chamada.
      console.error("[mssql] erro no pool:", err);
      globalThis.__mssqlPool = undefined;
    });
    try {
      await pool.connect();
      globalThis.__mssqlPool = pool;
      return pool;
    } finally {
      // Limpa o cache da promise em sucesso E falha: se a conexão inicial
      // falhar (ex.: banco fora no boot), a próxima chamada reconecta em vez
      // de devolver a promise rejeitada para sempre.
      globalThis.__mssqlPoolConnecting = undefined;
    }
  })();

  return globalThis.__mssqlPoolConnecting;
}

// ─── Reconexão (1.4.3) ───────────────────────────────────────────────────────
//
// Na madrugada de 29/10/2026 o SQL Server do cliente parou de aceitar conexões
// por alguns minutos no meio de uma carga ("Failed to connect to
// RRDVHOA0301:1433"). A carga caiu, o registro da falha não foi gravado e o
// Desfazer, tentado em seguida, também falhou.
//
// Só a falha de CONEXÃO é repetida: o driver devolve `ConnectionError` quando
// não conseguiu abrir (ou emprestar do pool) a conexão — a instrução nunca
// chegou ao banco, então repeti-la não grava nada em dobro. A queda NO MEIO de
// uma instrução volta como `RequestError` e não é repetida: não há como saber
// se ela foi gravada.

/** Quanto uma requisição de tela espera o banco voltar. */
const PACIENCIA_PADRAO_MS = 20_000;
/** Teto da espera entre duas tentativas. */
const ESPERA_MAXIMA_MS = 30_000;

// Criado no primeiro uso, e pelo `default`: este módulo também entra no
// bundle do navegador (que nunca o executa), onde `node:async_hooks` vira um
// módulo vazio e um import nomeado quebra o build.
let paciencia: AsyncLocalStorage<number> | undefined;
const guardaDePaciencia = () => (paciencia ??= new asyncHooks.AsyncLocalStorage<number>());

/**
 * Roda `fn` esperando o banco voltar por até `ms` a cada instrução que não
 * consegue conexão. É para o trabalho em segundo plano (aplicar e desfazer
 * carga), que não tem ninguém olhando e vale mais esperar do que cair.
 */
export function comPacienciaDeConexao<R>(ms: number, fn: () => Promise<R>): Promise<R> {
  return guardaDePaciencia().run(ms, fn);
}

/** A instrução não chegou ao banco: não conseguiu conexão. */
export function falhaDeConexao(erro: unknown): boolean {
  return (
    erro != null &&
    typeof erro === "object" &&
    (erro as { name?: unknown }).name === "ConnectionError"
  );
}

/**
 * Repete `fn` enquanto ela falhar por falta de conexão, até `limiteMs` desde a
 * primeira tentativa. Esperas de 1 s, 2 s, 4 s… até `ESPERA_MAXIMA_MS`.
 * `dormir` é parâmetro só para o teste não esperar de verdade.
 */
export async function tentarComReconexao<R>(
  fn: () => Promise<R>,
  limiteMs: number,
  dormir: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolver) => setTimeout(resolver, ms)),
  agora: () => number = Date.now,
): Promise<R> {
  const fim = agora() + limiteMs;
  let espera = 1000;
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await fn();
    } catch (erro) {
      if (!falhaDeConexao(erro) || agora() + espera > fim) throw erro;
      console.warn(
        JSON.stringify({
          ts: new Date().toISOString(),
          nivel: "aviso",
          evento: "banco.reconectando",
          tentativa,
          esperaMs: espera,
          mensagem: (erro as Error).message,
        }),
      );
      await dormir(espera);
      espera = Math.min(espera * 2, ESPERA_MAXIMA_MS);
    }
  }
}

/** `fn` com o pool, repetida se não houver conexão (ver acima). */
function comReconexao<R>(fn: (pool: sql.ConnectionPool) => Promise<R>): Promise<R> {
  return tentarComReconexao(
    async () => fn(await getPool()),
    guardaDePaciencia().getStore() ?? PACIENCIA_PADRAO_MS,
  );
}

/**
 * Até a 1.4.16 um timeout chegava a Administração › Erros só como "Request
 * failed to complete in 300000ms", sem dizer QUAL instrução: na carga de
 * 10/11/2026 ficou impossível saber o que travou a fase de atualização. Agora o
 * erro leva o começo do SQL em `instrucao`, e `registrarErro` o grava no
 * contexto. Só no timeout: os outros erros já dizem o que houve.
 */
export function comInstrucao(erro: unknown, texto: string): unknown {
  if (erro && typeof erro === "object" && (erro as { code?: unknown }).code === "ETIMEOUT")
    (erro as { instrucao?: string }).instrucao = texto.replace(/\s+/g, " ").trim().slice(0, 1500);
  return erro;
}

/** `req.query` que marca a instrução no erro de timeout (ver `comInstrucao`). */
async function rodar<T>(req: sql.Request, texto: string): Promise<sql.IResult<T>> {
  try {
    return await req.query<T>(texto);
  } catch (erro) {
    throw comInstrucao(erro, texto);
  }
}

/** Aplica os parâmetros posicionais (@p0..@pN) a um request. */
function bindParams(req: sql.Request, params: readonly unknown[]): void {
  params.forEach((value, i) => {
    // mssql infere o tipo a partir do valor (null → NVarChar; SQL Server faz a
    // conversão implícita para a coluna-alvo). Datas/JSON já chegam como string.
    req.input(`p${i}`, value === undefined ? null : value);
  });
}

/**
 * Executa uma query de leitura e devolve as linhas tipadas.
 * Placeholders @p0..@pN resolvidos por `params` (posicional).
 */
export async function query<T = Record<string, unknown>>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  return comReconexao(async (pool) => {
    const req = pool.request();
    bindParams(req, params);
    const result = await rodar<T>(req, text);
    return result.recordset ?? [];
  });
}

/**
 * Tempo máximo de uma consulta de TELA, em ms: `SG_CONSULTA_TELA_SEG`, padrão
 * 120 s. Era 60 s na 1.4.24; medido na carga de 167.912 conexos (1.4.26), o
 * pior caso de uso normal — um bloco do fim do modo "Todos", com filtro e
 * ordenação por coluna calculada — levou 40 s numa máquina de desenvolvimento.
 * 120 s dá folga de três vezes para um servidor mais lento.
 */
export function tempoDeTelaMs(): number {
  const segundos = Number((process.env.SG_CONSULTA_TELA_SEG ?? "").trim());
  return Number.isFinite(segundos) && segundos > 0 ? segundos * 1000 : 120_000;
}

/**
 * Consulta de TELA (1.4.24): como `query`, com duas diferenças.
 *
 *   • Tempo máximo próprio (`tempoDeTelaMs`, 120 s), e não os 300 s do resto.
 *     Ninguém espera cinco minutos olhando para uma grade; a consulta que
 *     passa de dois minutos está, na prática, só ocupando o SQL Server.
 *   • Pode ser CANCELADA: quando `sinal` aborta — a tela pediu outra coisa, a
 *     pessoa saiu da página, a conexão caiu — a consulta é cancelada no banco.
 *     Antes ela rodava até o fim para ninguém: rolar a grade no modo "Todos"
 *     com filtro deixava uma fila de consultas órfãs.
 *
 * O cancelamento sai como erro com `statusCode` 499 ("cliente fechou a
 * requisição"): é resposta normal, não vai para Administração › Erros.
 */
export async function queryDeTela<T = Record<string, unknown>>(
  text: string,
  params: readonly unknown[] = [],
  sinal?: AbortSignal,
): Promise<T[]> {
  const cancelada = () =>
    Object.assign(new Error("A consulta foi cancelada: a tela não a esperava mais."), {
      statusCode: 499,
    });
  if (sinal?.aborted) throw cancelada();
  return comReconexao(async (pool) => {
    const req = (
      pool as unknown as { request: (c: { requestTimeout: number }) => sql.Request }
    ).request({ requestTimeout: tempoDeTelaMs() });
    bindParams(req, params);
    const aoAbortar = () => req.cancel();
    sinal?.addEventListener("abort", aoAbortar, { once: true });
    try {
      const result = await rodar<T>(req, text);
      return result.recordset ?? [];
    } catch (erro) {
      if ((erro as { code?: unknown } | null)?.code === "ECANCEL" || sinal?.aborted)
        throw cancelada();
      throw erro;
    } finally {
      sinal?.removeEventListener("abort", aoAbortar);
    }
  });
}

/**
 * Como `query`, mas devolve TODOS os conjuntos de resultado do lote, e não só
 * o primeiro (1.4.24). Para mandar várias instruções numa ida ao banco só — a
 * atualização em massa da importação (ver `import-atualizacao.ts`).
 */
export async function queryConjuntos<T = Record<string, unknown>>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[][]> {
  return comReconexao(async (pool) => {
    const req = pool.request();
    bindParams(req, params);
    const result = await rodar<T>(req, text);
    return (result.recordsets as unknown as T[][]) ?? [];
  });
}

/** Versão de conveniência: primeira linha (ou null). */
export async function queryOne<T = Record<string, unknown>>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/**
 * Executa um comando de escrita (INSERT/UPDATE/DELETE) e devolve a contagem de
 * linhas afetadas. Use a cláusula OUTPUT no texto quando precisar de retorno.
 */
export async function execute(text: string, params: readonly unknown[] = []): Promise<number> {
  return comReconexao(async (pool) => {
    const req = pool.request();
    bindParams(req, params);
    const result = await rodar(req, text);
    return Array.isArray(result.rowsAffected)
      ? result.rowsAffected.reduce((total, linhas) => total + linhas, 0)
      : 0;
  });
}

/**
 * Executa `fn` dentro de uma transação. Recebe um executor `tx` com a mesma
 * assinatura de `query`/`execute`, porém ligado à transação. Faz commit no
 * sucesso e rollback em qualquer erro.
 */
export async function withTransaction<R>(
  fn: (tx: {
    query: <T = Record<string, unknown>>(text: string, params?: readonly unknown[]) => Promise<T[]>;
    execute: (text: string, params?: readonly unknown[]) => Promise<number>;
    /**
     * Como `queryConjuntos`, dentro da transação (1.4.33): todos os conjuntos
     * de resultado de um lote de instruções. A atualização em massa da
     * importação grava o pacote e o rastro dele juntos.
     */
    conjuntos: <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ) => Promise<T[][]>;
  }) => Promise<R>,
): Promise<R> {
  // Só o BEGIN é repetido: o corpo da transação, se cair, volta inteiro.
  const transaction = await comReconexao(async (pool) => {
    const transacao = new sql.Transaction(pool);
    await transacao.begin();
    return transacao;
  });
  const txQuery = async <T = Record<string, unknown>>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<T[]> => {
    const req = new sql.Request(transaction);
    bindParams(req, params);
    const result = await rodar<T>(req, text);
    return result.recordset ?? [];
  };
  const txExecute = async (text: string, params: readonly unknown[] = []): Promise<number> => {
    const req = new sql.Request(transaction);
    bindParams(req, params);
    const result = await rodar(req, text);
    return Array.isArray(result.rowsAffected)
      ? result.rowsAffected.reduce((total, linhas) => total + linhas, 0)
      : 0;
  };
  const txConjuntos = async <T = Record<string, unknown>>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<T[][]> => {
    const req = new sql.Request(transaction);
    bindParams(req, params);
    const result = await rodar<T>(req, text);
    return (result.recordsets as unknown as T[][]) ?? [];
  };
  try {
    const out = await fn({ query: txQuery, execute: txExecute, conjuntos: txConjuntos });
    await transaction.commit();
    return out;
  } catch (err) {
    // O erro que vale é o ORIGINAL (1.4.31) — ver `desfazerTransacao`.
    await desfazerTransacao(transaction);
    throw err;
  }
}

/**
 * Desfaz a transação que falhou SEM deixá-la aberta e sem trocar o erro
 * original pelo do rollback (1.4.31).
 *
 * - Já desfeita pelo próprio SQL Server (trigger que lança erro, banco sem
 *   espaço, erro grave): o `rollback()` falha com "Transaction has been
 *   aborted." (EABORT). Antes esse segundo erro substituía o primeiro — o
 *   registro perdia a causa e a explicação de "banco sem espaço" (1.4.1) não
 *   o reconhecia. Nada a fazer: ela já não existe.
 * - Ainda com um pedido em andamento (dois pedidos em paralelo na mesma
 *   transação: o primeiro falhou, o outro não terminou): o `rollback()` era
 *   recusado (EREQINPROG) e a transação ficava ABERTA, segurando as travas até
 *   o serviço reiniciar — outra gravação no mesmo registro esperava para
 *   sempre. Agora espera o pedido terminar e tenta de novo.
 */
async function desfazerTransacao(transacao: sql.Transaction): Promise<void> {
  for (let tentativa = 0; tentativa < 300; tentativa++) {
    try {
      await transacao.rollback();
      return;
    } catch (erro) {
      const codigo = (erro as { code?: unknown }).code;
      if (codigo === "EABORT" || codigo === "ENOTBEGUN") return;
      if (codigo !== "EREQINPROG") {
        console.error("[db] rollback falhou", erro);
        return;
      }
      await new Promise((resolver) => setTimeout(resolver, 100));
    }
  }
  console.error("[db] rollback não conseguiu esperar o pedido em andamento (30 s)");
}

// ─── Bulk copy (importação em massa) ─────────────────────────────────────────
//
// Usa o protocolo TDS bulk insert do SQL Server (muito mais rápido que INSERTs
// multi-linha, e sem o teto de 2100 parâmetros). Só insere (não faz upsert).

// Tags de tipo (strings) — definidas pelos chamadores SEM tocar no objeto `sql`.
// Isso é crítico: se um arquivo de actions referenciasse `sql.*` no nível de
// módulo, o bundler arrastaria o driver mssql para o bundle do CLIENTE. As tags
// são resolvidas para os tipos mssql aqui (código server-only).
export type BulkColumnType =
  | "nvarchar"
  | "nvarcharmax"
  | "float"
  | "decimal"
  | "bit"
  | "int"
  | "datetimeoffset";

export interface BulkColumn {
  /** Nome físico da coluna (snake_case). */
  name: string;
  type: BulkColumnType;
  nullable?: boolean;
}

function resolveBulkType(tipo: BulkColumnType) {
  switch (tipo) {
    case "nvarcharmax":
      return sql.NVarChar(sql.MAX);
    case "nvarchar":
      return sql.NVarChar(450);
    // Número vai como TEXTO, e o SQL Server converte para a coluna DECIMAL sem
    // perda. Os tipos numéricos do driver arredondam no caminho: `sql.Decimal`
    // monta o valor com aritmética de ponto flutuante e gravou
    // 1234567.12345678 como 1234567.1234567802 (medido); `sql.Float` não guarda
    // mais que ~15 dígitos. "float" ficou como nome da tag por compatibilidade
    // — as colunas são DECIMAL(28,10) desde a migração 019.
    case "float":
    case "decimal":
      return sql.VarChar(60);
    case "bit":
      return sql.Bit;
    case "int":
      return sql.Int;
    case "datetimeoffset":
      return sql.DateTimeOffset;
  }
}

/**
 * Valor de uma célula do bulk. Número vira texto decimal canônico, arredondado
 * às casas que o banco guarda; texto numérico é validado e normalizado.
 */
function valorBulk(coluna: BulkColumn, valor: unknown): string | number | boolean | Date | null {
  if (valor === undefined || valor === null) return null;
  if (coluna.type !== "float" && coluna.type !== "decimal")
    return valor as string | number | boolean | Date;
  const numero = decimalDoBanco(valor);
  if (numero === null) {
    throw new Error(`Valor "${String(valor)}" não é número (coluna ${coluna.name}).`);
  }
  return arredondarDecimal(numero, casasDoCampo(coluna.name));
}

function buildBulkTable(
  tableName: string,
  columns: BulkColumn[],
  rows: Record<string, unknown>[],
): sql.Table {
  const table = new sql.Table(tableName);
  table.create = false;
  for (const coluna of columns) {
    table.columns.add(coluna.name, resolveBulkType(coluna.type), {
      nullable: coluna.nullable ?? true,
    });
  }
  for (const linha of rows) {
    table.rows.add(...columns.map((coluna) => valorBulk(coluna, linha[coluna.name])));
  }
  return table;
}

/** Insere `rows` em `tableName` por bulk copy. `req` opcional liga à transação. */
export async function bulkInsert(
  tableName: string,
  columns: BulkColumn[],
  rows: Record<string, unknown>[],
  req?: sql.Request,
): Promise<void> {
  if (rows.length === 0) return;
  const table = buildBulkTable(tableName, columns, rows);
  if (req) await req.bulk(table);
  else await comReconexao((pool) => pool.request().bulk(table));
}

/**
 * Bulk copy a partir de linhas POSICIONAIS (cada linha na MESMA ordem de
 * `columns`). Usado pela importação em massa: é o protocolo TDS bulk (uma
 * operação em streaming, sem o teto de 2100 parâmetros dos INSERT ... VALUES).
 * Substitui os antigos INSERT ... WHERE NOT EXISTS fatiados (lentos).
 */
export async function bulkInsertRows(
  tableName: string,
  columns: BulkColumn[],
  rows: unknown[][],
  req?: sql.Request,
): Promise<void> {
  if (rows.length === 0) return;
  const table = new sql.Table(tableName);
  table.create = false;
  for (const coluna of columns) {
    table.columns.add(coluna.name, resolveBulkType(coluna.type), {
      nullable: coluna.nullable ?? true,
    });
  }
  for (const linha of rows) {
    table.rows.add(...columns.map((coluna, i) => valorBulk(coluna, linha[i])));
  }
  if (req) await req.bulk(table);
  else await comReconexao((pool) => pool.request().bulk(table));
}

/**
 * Consulta em FLUXO (1.4.27): entrega as linhas em lotes, à medida que o banco
 * as manda, em vez de juntar o resultado inteiro na memória. Para a exportação
 * no servidor, que lê centenas de milhares de linhas e as grava direto no
 * arquivo.
 *
 * Quando o consumidor demora (está gravando no disco), a leitura da conexão é
 * PAUSADA: sem isso as linhas se acumulariam aqui, e a memória voltaria a
 * crescer com o tamanho do resultado.
 *
 * `sinal` cancela a consulta no banco. Parar de consumir antes do fim (um
 * `break`, um erro) também a cancela.
 */
export async function* consultarEmFluxo<T = Record<string, unknown>>(
  text: string,
  params: readonly unknown[] = [],
  opcoes: { lote?: number; tempoMaximoMs?: number; sinal?: AbortSignal } = {},
): AsyncGenerator<T[], void, void> {
  const lote = opcoes.lote ?? 500;
  const pool = await getPool();
  const req = (
    pool as unknown as { request: (c: { requestTimeout: number }) => sql.Request }
  ).request({ requestTimeout: opcoes.tempoMaximoMs ?? 1_800_000 });
  bindParams(req, params);
  req.stream = true;

  let fila: T[] = [];
  let fim = false;
  let erro: unknown = null;
  let pausada = false;
  let acordar: (() => void) | null = null;
  const avisar = () => {
    const acordarAgora = acordar;
    acordar = null;
    acordarAgora?.();
  };
  req.on("row", (linha: T) => {
    fila.push(linha);
    if (fila.length >= lote * 2 && !pausada) {
      pausada = true;
      req.pause();
    }
    if (fila.length >= lote) avisar();
  });
  req.on("error", (falha: unknown) => {
    erro ??= falha;
    avisar();
  });
  req.on("done", () => {
    fim = true;
    avisar();
  });
  const aoAbortar = () => req.cancel();
  opcoes.sinal?.addEventListener("abort", aoAbortar, { once: true });
  if (opcoes.sinal?.aborted) aoAbortar();
  // Em fluxo a promessa só diz "acabou"; o erro chega também pelo evento.
  req.query(text).catch((falha: unknown) => {
    erro ??= falha;
    avisar();
  });

  try {
    for (;;) {
      if (erro) throw comInstrucao(erro, text);
      if (fila.length >= lote || (fim && fila.length > 0)) {
        const entrega = fila;
        fila = [];
        if (pausada) {
          pausada = false;
          req.resume();
        }
        yield entrega;
        continue;
      }
      if (fim) return;
      await new Promise<void>((resolver) => {
        acordar = resolver;
      });
    }
  } finally {
    opcoes.sinal?.removeEventListener("abort", aoAbortar);
    if (!fim) req.cancel();
  }
}

export { sql };
