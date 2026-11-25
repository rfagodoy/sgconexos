/**
 * Painel de NUMERAÇÃO dos conexos (1.1.9), na Administração. Só servidor.
 *
 * Mostra o estado da numeração para o administrador conferir, sem precisar de
 * uma importação de teste: o maior ID, o próximo que a importação vai usar, os
 * números reservados por exclusão, os buracos da sequência e o contador do
 * banco. A regra é a de `sequencia-ids.ts` (1.1.7):
 *
 *   • a importação sem ID continua do maior ID (usado ou excluído) + 1;
 *   • número de conexo EXCLUÍDO nunca volta;
 *   • número de carga DESFEITA volta, se ela era a última.
 *
 * Duas ações, as únicas que escrevem:
 *
 *   • REALINHAR — leva o contador do banco ao piso + 1. É o que a importação
 *     já faz antes de numerar; existe para corrigir na hora quando o painel
 *     acusa o contador fora do lugar (a inclusão MANUAL na tela usa o contador
 *     direto, sem realinhar). Não muda nenhum ID existente.
 *   • REINICIAR — só com a base SEM nenhum conexo: apaga o registro dos
 *     excluídos e faz a numeração recomeçar do 1. Para homologação limpa.
 *
 * As duas ficam bloqueadas enquanto houver importação em andamento: a carga
 * reserva a faixa de números dela, e mexer no contador no meio a atropelaria.
 */
import { execute, query, queryOne, withTransaction } from "@/db/client";
import { alinharSequenceDeConexos, pisoDaNumeracao } from "./sequencia-ids";

/**
 * Trava de importação viva — a MESMA condição de `import-actions.ts`
 * (`TRAVA_VIVA`), que é a fonte da regra.
 */
const TRAVA_VIVA = `trava_ate is not null and trava_ate > sysdatetimeoffset()`;

/** Teto de faixas devolvidas ao painel; o total vem à parte. */
const LIMITE_FAIXAS = 200;

export interface FaixaAusente {
  /** Primeiro e último número da faixa, inclusive. */
  inicio: number;
  fim: number;
  quantidade: number;
  /** Quantos da faixa estão registrados como excluídos. */
  excluidos: number;
  /** Desses, quantos por exclusão na tela e quantos por gerar de novo os conexos de uma obra. */
  porExclusao: number;
  porRegeracao: number;
  /** Período e autor das exclusões da faixa (quando há). */
  desde: string | null;
  ate: string | null;
  quem: string | null;
  /** Mais de uma pessoa excluiu números desta faixa. */
  variosAutores: boolean;
}

export interface Conferencia {
  ok: boolean;
  /** `aviso`: não é erro de dado, mas pede atenção (ex.: contador à frente). */
  nivel: "ok" | "aviso" | "erro";
  texto: string;
}

export interface DiagnosticoNumeracao {
  geradoEm: string;
  conexos: number;
  menorId: number | null;
  maiorId: number | null;
  idsNaoNumericos: number;
  exemplosNaoNumericos: string[];
  excluidos: number;
  maiorExcluido: number | null;
  /** O maior número que não pode ser reaproveitado; o próximo é este + 1. */
  piso: number;
  proximoDaImportacao: number;
  /** O número que o contador do banco entregaria agora (inclusão manual). */
  proximoDoContador: number | null;
  /** `false` quando o servidor não informa `last_used_value` (anterior ao 2017): o valor pode errar em 1. */
  contadorExato: boolean;
  contador: "alinhado" | "atras" | "afrente" | "desconhecido";
  /** IDs presentes ao mesmo tempo em `conexos` e em `conexos_excluidos`. */
  idsRepetidos: number;
  importacao: { emAndamento: boolean; porQuem?: string; status?: string };
  faixas: FaixaAusente[];
  totalFaixas: number;
  totalAusentes: number;
  conferencias: Conferencia[];
  podeRealinhar: boolean;
  podeReiniciar: boolean;
}

const num = (valor: unknown): number | null =>
  valor === null || valor === undefined || valor === "" ? null : Number(valor);

/** O próximo número que o contador entrega, e se dá para ter certeza dele. */
async function lerContador(): Promise<{ proximo: number | null; exato: boolean }> {
  try {
    const contador = await queryOne<{ atual: unknown; usado: unknown }>(
      `select convert(bigint, current_value) as atual, convert(bigint, last_used_value) as usado
         from sys.sequences where name = 'conexos_id_seq'`,
    );
    if (!contador) return { proximo: null, exato: false };
    // Depois de um RESTART, `last_used_value` fica NULL e o próximo é o
    // próprio `current_value`; depois de entregar um número, é o seguinte.
    const usado = num(contador.usado);
    return { proximo: usado === null ? num(contador.atual) : usado + 1, exato: true };
  } catch {
    // SQL Server anterior ao 2017 não tem `last_used_value`: o `current_value`
    // sozinho não distingue "acabou de reiniciar" de "acabou de entregar".
    const contador = await queryOne<{ atual: unknown }>(
      `select convert(bigint, current_value) as atual from sys.sequences where name = 'conexos_id_seq'`,
    );
    const atual = num(contador?.atual);
    return { proximo: atual === null ? null : atual + 1, exato: false };
  }
}

async function lerTrava(): Promise<{ emAndamento: boolean; porQuem?: string; status?: string }> {
  const trava = await queryOne<{
    usuario: string | null;
    usuario_nome: string | null;
    status: string;
  }>(
    `select top (1) usuario, usuario_nome, status from conexos_import
      where ${TRAVA_VIVA} order by criado_em desc`,
  );
  return trava
    ? {
        emAndamento: true,
        porQuem: trava.usuario_nome ?? trava.usuario ?? "outro usuário",
        status: trava.status,
      }
    : { emAndamento: false };
}

/**
 * Os números de 1 até o piso que não pertencem a nenhum conexo, em faixas, com
 * quantos de cada faixa estão registrados como excluídos e por quem.
 *
 * "Ilhas e buracos" sobre os IDs numéricos: cada ID olha o seguinte (`lead`),
 * e o intervalo entre os dois é um buraco. Mais a faixa antes do menor ID e a
 * que vai do maior ID até o piso (excluídos depois do último conexo).
 */
async function faixasAusentes(
  piso: number,
): Promise<{ faixas: FaixaAusente[]; total: number; ausentes: number }> {
  if (piso < 1) return { faixas: [], total: 0, ausentes: 0 };
  const linhas = await query<Record<string, unknown>>(
    `;with ids as (
        select distinct try_convert(bigint, id) as n from conexos
         where try_convert(bigint, id) between 1 and @p0
     ), b as (
        select n, lead(n) over (order by n) as prox from ids
     ), g as (
        select cast(1 as bigint) as ini, isnull((select min(n) from ids), @p0 + 1) - 1 as fim
        union all
        select n + 1, prox - 1 from b where prox > n + 1
        union all
        select (select max(n) from ids) + 1, @p0 where exists (select 1 from ids)
     ), faixas as (
        select ini, fim from g where fim >= ini
     )
     select f.ini, f.fim, f.fim - f.ini + 1 as qtd,
            count(*) over () as total_faixas,
            sum(f.fim - f.ini + 1) over () as total_ausentes,
            x.excl, x.por_exclusao, x.por_regeracao, x.desde, x.ate, x.quem, x.autores
       from faixas f
       outer apply (
         select count(distinct e.id_numerico) as excl,
                count(distinct case when e.motivo = 'EXCLUSAO' then e.id_numerico end) as por_exclusao,
                count(distinct case when e.motivo = 'REGERACAO' then e.id_numerico end) as por_regeracao,
                min(e.excluido_em) as desde, max(e.excluido_em) as ate,
                min(coalesce(u.name, e.usuario)) as quem,
                count(distinct e.usuario) as autores
           from conexos_excluidos e
           left join managed_users u on u.id = e.usuario
          where e.id_numerico between f.ini and f.fim
       ) x
      order by f.ini
      offset 0 rows fetch next ${LIMITE_FAIXAS} rows only`,
    [piso],
  );
  const data = (valor: unknown) =>
    valor instanceof Date ? valor.toISOString() : valor ? String(valor) : null;
  return {
    total: Number(linhas[0]?.total_faixas ?? 0),
    ausentes: Number(linhas[0]?.total_ausentes ?? 0),
    faixas: linhas.map((linha) => ({
      inicio: Number(linha.ini),
      fim: Number(linha.fim),
      quantidade: Number(linha.qtd),
      excluidos: Number(linha.excl ?? 0),
      porExclusao: Number(linha.por_exclusao ?? 0),
      porRegeracao: Number(linha.por_regeracao ?? 0),
      desde: data(linha.desde),
      ate: data(linha.ate),
      quem: linha.quem ? String(linha.quem) : null,
      variosAutores: Number(linha.autores ?? 0) > 1,
    })),
  };
}

export async function diagnosticarNumeracao(): Promise<DiagnosticoNumeracao> {
  const [base] = await query<Record<string, unknown>>(
    `select count(*) as n,
            min(try_convert(bigint, id)) as menor,
            max(try_convert(bigint, id)) as maior,
            sum(case when try_convert(bigint, id) is null then 1 else 0 end) as nao_num
       from conexos`,
  );
  const naoNumericos = Number(base?.nao_num ?? 0)
    ? (
        await query<{ id: string }>(
          `select top (5) id from conexos where try_convert(bigint, id) is null order by id`,
        )
      ).map((linha) => linha.id)
    : [];
  const [exc] = await query<Record<string, unknown>>(
    `select count(distinct id) as n, max(id_numerico) as maior from conexos_excluidos`,
  );
  const [rep] = await query<{ n: number }>(
    `select count(*) as n from conexos c where exists (select 1 from conexos_excluidos e where e.id = c.id)`,
  );
  const piso = await pisoDaNumeracao();
  const proximoDaImportacao = piso + 1;
  const contador = await lerContador();
  const importacao = await lerTrava();
  const { faixas, total, ausentes } = await faixasAusentes(piso);

  const estadoContador: DiagnosticoNumeracao["contador"] =
    contador.proximo === null
      ? "desconhecido"
      : contador.proximo === proximoDaImportacao ||
          (!contador.exato && Math.abs(contador.proximo - proximoDaImportacao) <= 1)
        ? "alinhado"
        : contador.proximo < proximoDaImportacao
          ? "atras"
          : "afrente";

  const fmt = (numero: number) => numero.toLocaleString("pt-BR");
  const conferencias: Conferencia[] = [];
  if (estadoContador === "alinhado")
    conferencias.push({
      ok: true,
      nivel: "ok",
      texto: `Contador do banco alinhado: o próximo valor é ${fmt(contador.proximo!)}.`,
    });
  else if (estadoContador === "atras")
    conferencias.push({
      ok: false,
      nivel: "erro",
      texto:
        `Contador do banco atrás: entregaria ${fmt(contador.proximo!)}, que já foi usado. ` +
        `A importação corrige sozinha antes de numerar, mas uma inclusão manual na tela esbarraria num ID existente.`,
    });
  else if (estadoContador === "afrente")
    conferencias.push({
      ok: false,
      nivel: "aviso",
      texto:
        `Contador do banco à frente: entregaria ${fmt(contador.proximo!)} em vez de ${fmt(proximoDaImportacao)}. ` +
        `A importação corrige sozinha; uma inclusão manual na tela pularia números.`,
    });
  else
    conferencias.push({
      ok: false,
      nivel: "aviso",
      texto: "Não foi possível ler o contador do banco (conexos_id_seq).",
    });
  if (!contador.exato && contador.proximo !== null)
    conferencias.push({
      ok: true,
      nivel: "aviso",
      texto:
        "O SQL Server desta instalação não informa o último número entregue; a leitura do contador pode variar em 1.",
    });
  conferencias.push(
    Number(rep?.n ?? 0)
      ? {
          ok: false,
          nivel: "erro",
          texto: `${fmt(Number(rep.n))} ID(s) aparecem como conexo E como excluído.`,
        }
      : { ok: true, nivel: "ok", texto: "Nenhum ID repetido entre conexos e excluídos." },
  );
  conferencias.push(
    naoNumericos.length
      ? {
          ok: false,
          nivel: "aviso",
          texto: `${fmt(Number(base?.nao_num ?? 0))} conexo(s) com ID que não é número (ex.: ${naoNumericos.join(", ")}). Eles não entram na numeração.`,
        }
      : { ok: true, nivel: "ok", texto: "Nenhum ID que não seja número." },
  );
  conferencias.push(
    importacao.emAndamento
      ? {
          ok: false,
          nivel: "aviso",
          texto: `Importação em andamento (${importacao.porQuem}, ${importacao.status}). Realinhar e reiniciar ficam bloqueados até ela terminar.`,
        }
      : { ok: true, nivel: "ok", texto: "Nenhuma importação em andamento reservando números." },
  );

  const conexos = Number(base?.n ?? 0);
  return {
    geradoEm: new Date().toISOString(),
    conexos,
    menorId: num(base?.menor),
    maiorId: num(base?.maior),
    idsNaoNumericos: Number(base?.nao_num ?? 0),
    exemplosNaoNumericos: naoNumericos,
    excluidos: Number(exc?.n ?? 0),
    maiorExcluido: num(exc?.maior),
    piso,
    proximoDaImportacao,
    proximoDoContador: contador.proximo,
    contadorExato: contador.exato,
    contador: estadoContador,
    idsRepetidos: Number(rep?.n ?? 0),
    importacao,
    faixas,
    totalFaixas: total,
    totalAusentes: ausentes,
    conferencias,
    podeRealinhar: !importacao.emAndamento && estadoContador !== "alinhado",
    podeReiniciar: !importacao.emAndamento && conexos === 0,
  };
}

/** Registro na Auditoria, com quem e o quê. */
async function registrarNaAuditoria(
  usuario: { login: string; nome: string },
  detalhes: string,
  quantidade: number,
): Promise<void> {
  const id = `au-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await execute(
    `insert into conexos_audit (id, produto_id, origem, quantidade, detalhes, usuario, usuario_nome, tipo)
     values (@p0, '', 'ADMINISTRACAO', @p1, @p2, @p3, @p4, 'NUMERACAO')`,
    [id, quantidade, detalhes, usuario.login, usuario.nome],
  );
}

/** Erro com frase pronta para a tela. */
export class RecusaNumeracao extends Error {}

export async function realinharContador(usuario: {
  login: string;
  nome: string;
}): Promise<{ de: number | null; para: number }> {
  if ((await lerTrava()).emAndamento)
    throw new RecusaNumeracao(
      "Há uma importação em andamento. Espere ela terminar: a própria importação realinha o contador.",
    );
  const antes = await lerContador();
  const { para } = await alinharSequenceDeConexos();
  await registrarNaAuditoria(
    usuario,
    `Numeração: contador realinhado de ${antes.proximo ?? "?"} para ${para} (maior ID usado ou excluído + 1).`,
    0,
  );
  return { de: antes.proximo, para };
}

/**
 * Recomeça a numeração do 1. Só com a base SEM conexos — a conferência e a
 * escrita acontecem na MESMA transação, com o `conexos` travado, para um
 * conexo incluído no meio não escapar.
 *
 * Além dos excluídos e do contador, apaga o vínculo `conexoNovo` das cargas
 * antigas (`conexos_import_mapa`). O "Desfazer" da Auditoria apaga os conexos
 * de uma carga PELO ID registrado ali; com a numeração recomeçando, esses
 * números passariam a ser de conexos novos, e desfazer uma carga antiga os
 * apagaria. Com a base vazia nenhum daqueles conexos existe mais — o desfazer
 * continua valendo para o resto da carga (obras, contratos, pessoas).
 */
export async function reiniciarNumeracao(usuario: {
  login: string;
  nome: string;
}): Promise<{ excluidosApagados: number; vinculosApagados: number }> {
  if ((await lerTrava()).emAndamento)
    throw new RecusaNumeracao("Há uma importação em andamento. Espere ela terminar.");
  const resultado = await withTransaction(async (tx) => {
    const [contagem] = await tx.query<{ n: number }>(
      `select count(*) as n from conexos with (tablockx, holdlock)`,
    );
    if (Number(contagem?.n ?? 0) > 0)
      throw new RecusaNumeracao(
        "A base tem conexos. Reiniciar a numeração só é possível com a base vazia.",
      );
    const excluidosApagados = await tx.execute(`delete from conexos_excluidos`);
    const vinculosApagados = await tx.execute(
      `delete from conexos_import_mapa where tipo = 'conexoNovo'`,
    );
    await tx.execute(`alter sequence conexos_id_seq restart with 1`);
    return { excluidosApagados, vinculosApagados };
  });
  await registrarNaAuditoria(
    usuario,
    `Numeração reiniciada do 1 com a base vazia: ${resultado.excluidosApagados} número(s) excluído(s) liberado(s) ` +
      `e ${resultado.vinculosApagados} vínculo(s) de ID de cargas antigas apagado(s).`,
    0,
  );
  return resultado;
}
