/**
 * As exportações de Conexos em segundo plano (1.4.27). SÓ SERVIDOR: carregue
 * com `await import()`.
 *
 * A pessoa pede a planilha e continua usando o sistema; o servidor a gera e a
 * tela avisa quando está pronta.
 *
 *   • UMA geração por vez no CONJUNTO das máquinas; as outras esperam na fila.
 *     Cada uma é uma consulta longa no banco — duas ao mesmo tempo disputariam
 *     o mesmo disco e a mesma memória do SQL Server.
 *   • Uma em andamento por pessoa.
 *   • O arquivo pronto fica guardado por duas horas, e no máximo os dois mais
 *     recentes de cada pessoa.
 *
 * Até a 1.4.35 as tarefas viviam num `Map` do processo e o arquivo numa pasta
 * temporária da máquina: com duas máquinas atrás do balanceador, a lista, o
 * download e o cancelamento só funcionavam na máquina que gerou. Desde a
 * 1.4.36 (migração 057) tudo fica no banco:
 *
 *   • `exportacoes` — o pedido (consulta e colunas em JSON), a situação e o
 *     andamento. Quem gera é a dona (`dono`/`vivo_ate`, com o pulso de
 *     `trava-com-dono.ts`), e só ela grava andamento e fim — sempre com
 *     `dono = eu` na condição, para nunca gravar depois de perder a posse.
 *   • `exportacoes_arquivo` — o `.xlsx` pronto, em partes de 4 MB. A geração
 *     continua escrevendo num temporário LOCAL e, ao terminar, copia para o
 *     banco parte a parte; o download sai do banco parte a parte, de qualquer
 *     máquina.
 *   • Fila: o pedido entra NA_FILA; a máquina que estiver livre (a que recebeu
 *     o pedido, a que terminou a sua, ou a que passar no relógio da fila) o
 *     toma — num `update` condicional dentro de uma trava do banco, para duas
 *     máquinas nunca tomarem ao mesmo tempo.
 *   • Cancelar em outra máquina grava CANCELANDO; a dona confere a cada 5 s e
 *     para.
 *   • Dona morta (prazo vencido, ou mesmo nome de máquina com outro processo):
 *     a geração vira ERRO ("exporte de novo"), e a cancelada vira CANCELADA.
 */
import { mkdir, open, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { nanoid } from "nanoid";
import { execute, query, queryOne } from "@/db/client";
import { ErroHttp, type Sessao } from "@/lib/auth/sessao";
import { instancia, nomeInstancia } from "@/lib/instancia";
import { registrar, registrarAviso } from "@/lib/log";
import { pastaTemporaria } from "@/lib/pasta-temporaria";
import { iniciarPulso, sqlDonoVivo, sqlTomarPosse } from "@/lib/trava-com-dono";
import type { ExportacaoDeConexos, SituacaoDaExportacao } from "./protocolo-exportacao";
import type { ColunaPedida, ConsultaDaGrade } from "./exportacao-planilha";

const PASTA = join(pastaTemporaria(), "sgconexos-exportacoes");
const GUARDAR_POR_MS = 2 * 60 * 60 * 1000;
const PRONTAS_POR_PESSOA = 2;
/** Tamanho de cada parte do arquivo no banco (1.4.36). */
const PARTE_BYTES = 4 * 1024 * 1024;
/** De quanto em quanto a dona grava o andamento e confere se foi cancelada. */
const CONFERIR_MS = 5000;
/** De quanto em quanto cada máquina olha a fila (e as donas mortas). */
const RELOGIO_DA_FILA_MS = 30_000;
const FAXINA_MS = 5 * 60 * 1000;
/** A lista (a tela pergunta a cada 2 s) olha a fila no máximo a cada 5 s. */
const FILA_PELA_LISTA_MS = 5000;
/**
 * Temporário local esquecido (o processo morreu no meio): apagado depois disto.
 * Não se apaga a pasta inteira (como até a 1.4.35): na mesma máquina pode haver
 * outro processo gerando nela.
 */
const TEMPORARIO_VELHO_MS = 6 * 60 * 60 * 1000;

const INTERROMPIDA =
  "A geração foi interrompida (o servidor reiniciou ou ficou fora do ar). Exporte de novo.";

type SituacaoNoBanco = "NA_FILA" | "GERANDO" | "CANCELANDO" | "PRONTA" | "ERRO" | "CANCELADA";

interface Linha {
  id: string;
  situacao: SituacaoNoBanco;
  linhas: number;
  total: number;
  bytes: number | string;
  erro: string;
  baixada: boolean;
  pedida_em: Date;
}

interface Estado {
  /** Cancelamento local das gerações deste processo (atalho: o banco decide). */
  cancelar: Map<string, AbortController>;
  relogio: ReturnType<typeof setInterval> | null;
  ultimaFaxina: number;
  ultimaOlhadaNaFila: number;
  olhando: Promise<void> | null;
}

// Em `globalThis` para sobreviver à recarga de módulos do ambiente de
// desenvolvimento. Chave nova na 1.4.36: o formato mudou.
const estado: Estado = ((globalThis as { __sgExportacoesBanco?: Estado }).__sgExportacoesBanco ??= {
  cancelar: new Map(),
  relogio: null,
  ultimaFaxina: 0,
  ultimaOlhadaNaFila: 0,
  olhando: null,
});

/** A situação como a tela a conhece (o protocolo não mudou na 1.4.36). */
const NA_TELA: Record<SituacaoNoBanco, SituacaoDaExportacao> = {
  NA_FILA: "FILA",
  GERANDO: "GERANDO",
  // Para a pessoa continua "gerando" até a dona parar de fato.
  CANCELANDO: "GERANDO",
  PRONTA: "PRONTA",
  ERRO: "ERRO",
  CANCELADA: "CANCELADA",
};

const publica = (linha: Linha): ExportacaoDeConexos => ({
  id: linha.id,
  situacao: NA_TELA[linha.situacao],
  linhas: Number(linha.linhas),
  total: Number(linha.total),
  bytes: Number(linha.bytes),
  erro: linha.erro,
  baixada: !!linha.baixada,
  pedidaEm: new Date(linha.pedida_em).toISOString(),
});

const COLUNAS_PUBLICAS = "id, situacao, linhas, total, bytes, erro, baixada, pedida_em";

/** "Em andamento com dona viva": parâmetros `@pEu`/`@pNome` = instância e nome. */
const sqlGerandoViva = (pEu: string, pNome: string) =>
  `situacao in (N'GERANDO', N'CANCELANDO') and ${sqlDonoVivo(pEu, pNome)}`;

/**
 * Gerações cuja dona morreu: viram ERRO (ou CANCELADA, se a pessoa já tinha
 * cancelado), e o que a dona chegou a guardar do arquivo é apagado.
 * Idempotente: as duas máquinas podem rodar ao mesmo tempo.
 */
async function recuperarOrfas(): Promise<void> {
  // `exportacoes_arquivo` não tem `situacao`, `dono` nem `vivo_ate`: no
  // `delete` as colunas sem prefixo são as de `e`.
  const orfa = `situacao in (N'GERANDO', N'CANCELANDO') and not (${sqlDonoVivo("@p0", "@p1")})`;
  await execute(
    `delete a from exportacoes_arquivo a
       join exportacoes e on e.id = a.exportacao_id
      where ${orfa};
     update exportacoes
        set situacao = case when situacao = N'CANCELANDO' then N'CANCELADA' else N'ERRO' end,
            erro = case when situacao = N'CANCELANDO' then N'' else @p2 end,
            terminada_em = sysdatetimeoffset(), dono = null, vivo_ate = null
      where ${orfa};`,
    [instancia(), nomeInstancia(), INTERROMPIDA],
  );
}

/**
 * Olha a fila: se nenhuma máquina está gerando, toma a mais antiga NA_FILA e
 * começa a gerá-la AQUI (em segundo plano; a promessa volta depois de tomar).
 * Chamadas ao mesmo tempo neste processo esperam a mesma olhada.
 */
function olharAFila(): Promise<void> {
  estado.ultimaOlhadaNaFila = Date.now();
  estado.olhando ??= (async () => {
    try {
      const { comTravaDoBanco } = await import("@/db/trava-do-banco");
      // Lido ANTES do update que toma a posse (ver `iniciarPulso`).
      const tomadaEm = Date.now();
      // A trava do banco põe as máquinas em fila para tomar: sem ela, duas
      // poderiam ver "ninguém gerando" ao mesmo tempo e tomar uma cada.
      const tomada = await comTravaDoBanco(
        "sgconexos-exportacao-fila",
        async () => {
          await recuperarOrfas();
          return queryOne<{ id: string; consulta: string; colunas: string }>(
            `with proxima as (
               select top (1) * from exportacoes where situacao = N'NA_FILA'
                order by pedida_em, id)
             update proxima set situacao = N'GERANDO', ${sqlTomarPosse("@p0")}
             output inserted.id, inserted.consulta, inserted.colunas
              where not exists (select 1 from exportacoes where ${sqlGerandoViva("@p0", "@p1")})`,
            [instancia(), nomeInstancia()],
          );
        },
        { esperaMs: 15_000 },
      );
      if (tomada) {
        void gerar(tomada, tomadaEm).finally(() => {
          // Terminou a sua: esta máquina está livre para a próxima da fila.
          void olharAFila();
        });
      }
    } catch (erro) {
      registrarAviso("exportacao.fila-falhou", erro);
    } finally {
      estado.olhando = null;
    }
  })();
  return estado.olhando;
}

/** O relógio da fila e da faxina, um por processo, enquanto o módulo está carregado. */
function ligarRelogio(): void {
  if (estado.relogio) return;
  estado.relogio = setInterval(() => {
    void olharAFila();
    if (Date.now() - estado.ultimaFaxina >= FAXINA_MS) void faxinar();
  }, RELOGIO_DA_FILA_MS);
  estado.relogio.unref?.();
}

/**
 * Apaga as terminadas há mais de duas horas (uma máquina por vez) e os
 * temporários locais esquecidos (cada máquina, os seus).
 */
async function faxinar(): Promise<void> {
  estado.ultimaFaxina = Date.now();
  try {
    const { comTravaDoBanco } = await import("@/db/trava-do-banco");
    await comTravaDoBanco("sgconexos-faxina-exportacoes", async () => {
      await recuperarOrfas();
      await execute(
        `delete from exportacoes
          where situacao in (N'PRONTA', N'ERRO', N'CANCELADA')
            and terminada_em < dateadd(millisecond, -@p0, sysdatetimeoffset())`,
        [GUARDAR_POR_MS],
      );
    });
  } catch (erro) {
    registrarAviso("exportacao.faxina-falhou", erro);
  }
  const arquivos = await readdir(PASTA).catch(() => [] as string[]);
  for (const nome of arquivos) {
    const caminho = join(PASTA, nome);
    const info = await stat(caminho).catch(() => null);
    if (info && Date.now() - info.mtimeMs > TEMPORARIO_VELHO_MS)
      await rm(caminho, { force: true }).catch(() => {});
  }
}

/** O erro de quem parou porque a exportação não é mais sua (1.4.36). */
function semPosse(id: string): Error {
  const erro = new Error(`A exportação ${id} não é mais deste servidor.`);
  erro.name = "AbortError";
  return erro;
}

/**
 * Copia o arquivo local para `exportacoes_arquivo`, uma parte de 4 MB por vez.
 * Cada parte só entra se a exportação ainda é desta máquina e não foi
 * cancelada; senão a cópia para.
 */
async function guardarNoBanco(id: string, arquivo: string, sinal: AbortSignal): Promise<void> {
  const leitor = await open(arquivo, "r");
  try {
    const parte = Buffer.alloc(PARTE_BYTES);
    for (let numero = 0; ; numero++) {
      sinal.throwIfAborted();
      const { bytesRead } = await leitor.read(parte, 0, PARTE_BYTES, null);
      if (bytesRead === 0) return;
      const gravou = await execute(
        `insert into exportacoes_arquivo (exportacao_id, parte, conteudo)
         select @p0, @p2, @p3
          where exists (select 1 from exportacoes
                         where id = @p0 and dono = @p1 and situacao = N'GERANDO')`,
        [id, instancia(), numero, parte.subarray(0, bytesRead)],
      );
      if (!gravou) throw semPosse(id);
    }
  } finally {
    await leitor.close();
  }
}

/** Gera a exportação que ESTE processo acabou de tomar. */
async function gerar(
  tomada: { id: string; consulta: string; colunas: string },
  tomadaEm: number,
): Promise<void> {
  const { id } = tomada;
  const eu = instancia();
  const posse = iniciarPulso("exportacoes", "id", id, tomadaEm);
  const cancelar = new AbortController();
  estado.cancelar.set(id, cancelar);
  const sinal = AbortSignal.any([posse.sinal, cancelar.signal]);
  const arquivo = join(PASTA, `${id}.xlsx`);
  let linhas = 0;

  // Andamento para a tela (de qualquer máquina) e o cancelamento pedido em
  // outra máquina. Só grava se ainda é a dona.
  let conferindo = false;
  const conferir = setInterval(() => {
    if (conferindo || sinal.aborted) return;
    conferindo = true;
    void queryOne<{ situacao: SituacaoNoBanco }>(
      `update exportacoes set linhas = @p2 output inserted.situacao
        where id = @p0 and dono = @p1`,
      [id, eu, linhas],
    )
      .then((linha) => {
        if (!linha) cancelar.abort(semPosse(id));
        else if (linha.situacao === "CANCELANDO") cancelar.abort();
      })
      .catch((erro) => registrarAviso("exportacao.andamento-falhou", erro, { id }))
      .finally(() => {
        conferindo = false;
      });
  }, CONFERIR_MS);
  conferir.unref?.();

  try {
    await mkdir(PASTA, { recursive: true });
    const colunas = JSON.parse(tomada.colunas) as ColunaPedida[];
    const consulta = JSON.parse(tomada.consulta) as ConsultaDaGrade;
    const { gravarPlanilhaConexos, sqlDaExportacao } = await import("./exportacao-planilha");
    const sql = await sqlDaExportacao(colunas, consulta);
    const [conta] = await query<{ n: number }>(sql.contagem, sql.params);
    sinal.throwIfAborted();
    await execute(`update exportacoes set total = @p2 where id = @p0 and dono = @p1`, [
      id,
      eu,
      Number(conta?.n ?? 0),
    ]);
    const resultado = await gravarPlanilhaConexos({
      destino: arquivo,
      colunas,
      consulta,
      sinal,
      aoProgredir: (gravadas) => {
        linhas = gravadas;
      },
    });
    linhas = resultado.linhas;
    sinal.throwIfAborted();
    await guardarNoBanco(id, arquivo, sinal);
    // O total era uma contagem feita antes; o que vale é o que foi gravado.
    const terminou = await execute(
      `update exportacoes
          set situacao = N'PRONTA', linhas = @p2, total = @p2, bytes = @p3,
              terminada_em = sysdatetimeoffset()
        where id = @p0 and dono = @p1 and situacao = N'GERANDO'`,
      [id, eu, resultado.linhas, resultado.bytes],
    );
    // Cancelada no último instante, ou não é mais minha: o `catch` decide.
    if (!terminou) throw semPosse(id);
  } catch (erro) {
    await terminarSemSucesso(id, erro, posse.perdida(), cancelar.signal.aborted, linhas);
  } finally {
    clearInterval(conferir);
    estado.cancelar.delete(id);
    await rm(arquivo, { force: true }).catch(() => {});
    await posse.soltar();
  }
}

/**
 * A geração parou antes de PRONTA. Pergunta ao banco se ainda é a dona: se não
 * é, não grava NADA (quem tomou cuida); se é, grava CANCELADA ou ERRO e apaga
 * o que chegou a guardar do arquivo — tudo com `dono = eu` na condição.
 */
async function terminarSemSucesso(
  id: string,
  erro: unknown,
  perdeuAPosse: boolean,
  canceladaAqui: boolean,
  linhas: number,
): Promise<void> {
  const eu = instancia();
  const agora = perdeuAPosse
    ? null
    : await queryOne<{ situacao: SituacaoNoBanco }>(
        `select situacao from exportacoes where id = @p0 and dono = @p1`,
        [id, eu],
      ).catch(() => null);
  if (!agora) {
    // Não é mais minha (ou o banco não responde: o prazo vence e a outra
    // máquina a marca interrompida). Não é defeito: nada em Erros.
    registrar("aviso", "exportacao.sem_posse", { id });
    return;
  }
  const cancelada = canceladaAqui || agora.situacao === "CANCELANDO";
  // Mensagem escrita para a pessoa (o limite de linhas do Excel) passa como
  // está; o resto vira o aviso genérico, com o detalhe no registro.
  const paraAPessoa = erro instanceof Error && /Aplique um filtro|4 GB/.test(erro.message);
  const mensagem = cancelada
    ? ""
    : paraAPessoa
      ? (erro as Error).message
      : "Não foi possível gerar a planilha. O erro foi registrado em Administração › Erros.";
  try {
    await execute(
      `delete a from exportacoes_arquivo a
        where a.exportacao_id = @p0
          and exists (select 1 from exportacoes e where e.id = @p0 and e.dono = @p1);
       update exportacoes
          set situacao = @p2, erro = @p3, linhas = @p4, terminada_em = sysdatetimeoffset()
        where id = @p0 and dono = @p1;`,
      [id, eu, cancelada ? "CANCELADA" : "ERRO", mensagem, linhas],
    );
  } catch (falha) {
    registrarAviso("exportacao.fim-falhou", falha, { id });
  }
  if (!cancelada && !paraAPessoa) {
    const { registrarErro } = await import("@/lib/log");
    await registrarErro("Exportação de conexos", erro).catch(() => {});
  }
}

export async function iniciarExportacao(
  sessao: Sessao,
  pedido: { colunas: ColunaPedida[] } & ConsultaDaGrade,
): Promise<ExportacaoDeConexos> {
  ligarRelogio();
  const id = nanoid();
  const { colunas, ...consulta } = pedido;
  // Uma em andamento por pessoa, em qualquer máquina: a conferência e a
  // inclusão são uma instrução só.
  const entrou = await execute(
    `insert into exportacoes (id, user_id, login, situacao, consulta, colunas)
     select @p0, @p1, @p2, N'NA_FILA', @p3, @p4
      where not exists (
        select 1 from exportacoes with (updlock, holdlock)
         where user_id = @p1
           and (situacao = N'NA_FILA' or (${sqlGerandoViva("@p5", "@p6")})))`,
    [
      id,
      sessao.userId,
      sessao.login,
      JSON.stringify(consulta),
      JSON.stringify(colunas),
      instancia(),
      nomeInstancia(),
    ],
  );
  if (!entrou)
    throw new ErroHttp(409, "Você já tem uma exportação em andamento. Aguarde ela terminar.");

  // Ficam as mais recentes; a que entrou agora ocupa uma vaga.
  await execute(
    `delete from exportacoes where id in (
       select id from (
         select id, row_number() over (order by pedida_em desc, id desc) as ordem
           from exportacoes
          where user_id = @p0 and situacao in (N'PRONTA', N'ERRO', N'CANCELADA')) velhas
        where ordem >= @p1)`,
    [sessao.userId, PRONTAS_POR_PESSOA],
  );

  // Se o conjunto está livre, esta máquina já a toma (a resposta volta com ela
  // GERANDO); senão fica NA_FILA para a próxima máquina livre. Uma olhada que
  // já estava em curso começou antes desta inclusão: espera e olha de novo.
  if (estado.olhando) await estado.olhando;
  await olharAFila();
  const linha = await queryOne<Linha>(
    `select ${COLUNAS_PUBLICAS} from exportacoes where id = @p0`,
    [id],
  );
  if (!linha) throw new Error(`A exportação ${id} sumiu logo depois de pedida.`);
  return publica(linha);
}

/** As exportações da pessoa, da mais recente para a mais antiga. */
export async function listarExportacoes(userId: string): Promise<ExportacaoDeConexos[]> {
  ligarRelogio();
  // A tela pergunta a cada 2 s enquanto há exportação na tela: é também a
  // deixa para esta máquina olhar a fila (sem esperar a resposta).
  if (Date.now() - estado.ultimaOlhadaNaFila >= FILA_PELA_LISTA_MS) void olharAFila();
  const linhas = await query<Linha>(
    `select ${COLUNAS_PUBLICAS} from exportacoes
      where user_id = @p0 order by pedida_em desc, id desc`,
    [userId],
  );
  return linhas.map(publica);
}

/**
 * Cancela. NA_FILA termina na hora; GERANDO vira CANCELANDO, e a dona — nesta
 * ou em outra máquina — vê em até 5 s e para.
 */
export async function cancelarExportacao(userId: string, id: string): Promise<void> {
  const alteradas = await execute(
    `update exportacoes set situacao = N'CANCELADA', terminada_em = sysdatetimeoffset()
      where id = @p0 and user_id = @p1 and situacao = N'NA_FILA';
     update exportacoes set situacao = N'CANCELANDO'
      where id = @p0 and user_id = @p1 and situacao = N'GERANDO';`,
    [id, userId],
  );
  // Gerando aqui: não precisa esperar a conferência. Só se a exportação é de
  // quem pediu (algum `update` acima, com `user_id`, a alterou): o id sozinho
  // não basta para parar a geração de outra pessoa.
  if (alteradas > 0) estado.cancelar.get(id)?.abort();
}

/**
 * O arquivo pronto, para o download, já marcado como baixado. `null` se não
 * existe, não é da pessoa, não está pronto ou está incompleto no banco.
 *
 * `partes` lê do banco uma parte (4 MB) por vez, só quando o download pede a
 * seguinte: o arquivo inteiro nunca fica na memória.
 */
export async function arquivoDaExportacao(
  userId: string,
  id: string,
): Promise<{ nome: string; bytes: number; partes: AsyncIterable<Buffer> } | null> {
  const pronta = await queryOne<{ bytes: number | string }>(
    `update exportacoes set baixada = 1 output inserted.bytes
      where id = @p0 and user_id = @p1 and situacao = N'PRONTA'
        and bytes = (select coalesce(sum(cast(datalength(conteudo) as bigint)), 0)
                       from exportacoes_arquivo where exportacao_id = @p0)`,
    [id, userId],
  );
  if (!pronta) return null;
  const bytes = Number(pronta.bytes);

  async function* partes(): AsyncGenerator<Buffer> {
    const mb = () => Math.round(process.memoryUsage().rss / 1048576);
    const rssInicioMb = mb();
    let rssPicoMb = rssInicioMb;
    let numero = 0;
    let entregues = 0;
    for (; entregues < bytes; numero++) {
      const parte = await queryOne<{ conteudo: Buffer }>(
        `select conteudo from exportacoes_arquivo where exportacao_id = @p0 and parte = @p1`,
        [id, numero],
      );
      // Parte que sumiu no meio (a faxina, por exemplo): o download falha às
      // claras — a resposta é derrubada, em vez de terminar curta em silêncio.
      if (!parte) {
        const erro = new Error(
          `A exportação ${id} acabou na parte ${numero}: ${entregues} de ${bytes} bytes entregues.`,
        );
        registrarAviso("exportacao.download-incompleto", erro, { id });
        throw erro;
      }
      entregues += parte.conteudo.length;
      rssPicoMb = Math.max(rssPicoMb, mb());
      yield parte.conteudo;
    }
    rssPicoMb = Math.max(rssPicoMb, mb());
    registrar("info", "exportacao.baixada", { id, bytes, partes: numero, rssInicioMb, rssPicoMb });
  }

  return { nome: `conexos-${new Date().toISOString().slice(0, 10)}.xlsx`, bytes, partes: partes() };
}
