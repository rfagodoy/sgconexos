/**
 * Fotografia do produto para o histórico de alterações (1.4.30) — só SERVIDOR.
 *
 * O produto é a linha de `produtos` MAIS os filhos que a tela do produto
 * edita junto: `elenco`, `licenciamentos` e `reexibicoes`, cada um como lista.
 * A edição de um licenciamento ou de uma reexibição pela grade também é
 * alteração do PRODUTO dono deles.
 *
 * Os filhos vão sem o `id` da linha e com os nomes resolvidos (contrato,
 * pessoa, função, orçamento): é o que quem lê o histórico reconhece. Contrato
 * e pessoa levam também o id, porque número de contrato e nome de pessoa se
 * repetem na base. A ordem é fixa, para a mesma lista virar o mesmo texto
 * antes e depois.
 */
import type { Sessao } from "@/lib/auth/sessao";
import { fotografar, type Executor, type OpcoesHistorico } from "@/lib/historico/registrar";
import type { Fotografia } from "@/lib/historico/diferencas";

type Filhos = { elenco: unknown[] | number; licenciamentos: unknown[]; reexibicoes: unknown[] };

/**
 * `contagem`: o elenco entra só como QUANTAS pessoas tem, e não a lista. É o
 * modo da importação: uma carga inicial traz centenas de milhares de linhas de
 * elenco, e copiá-las para a memória e para o histórico pesaria na carga; a
 * planilha de cada carga já fica guardada na auditoria.
 */
export type ModoElenco = "lista" | "contagem";

/**
 * As fotos do elenco são imagens inteiras (data URL) dentro de `fotos`: no
 * histórico entra só QUANTAS são, não o conteúdo.
 */
const ELENCO_SQL = `SELECT e.produto_id AS produtoId, ct.numero_contrato AS contrato, e.contrato_id,
       pe.nome AS pessoa, e.pessoa_id, f.nome AS funcao, e.papel,
       CASE WHEN ISJSON(e.fotos) = 1 THEN (SELECT count(*) FROM OPENJSON(e.fotos)) END AS fotos
  FROM elenco_items e
  LEFT JOIN contratos ct ON ct.id = e.contrato_id
  LEFT JOIN pessoas pe ON pe.id = e.pessoa_id
  LEFT JOIN funcoes f ON f.id = e.funcao_id`;
const ELENCO_ORDEM = "e.produto_id, pe.nome, e.pessoa_id, f.nome, e.papel, e.id";

const LIC_SQL = `SELECT l.produto_id AS produtoId, l.ordem, ct.numero_contrato AS contrato, l.contrato_id,
       o.nome AS orcamento, l.data_base, l.observacoes
  FROM licenciamentos l
  LEFT JOIN contratos ct ON ct.id = l.contrato_id
  LEFT JOIN orcamento o ON o.id = l.orcamento_id`;
const LIC_ORDEM = "l.produto_id, l.ordem, ct.numero_contrato, l.id";

const REEX_SQL = `SELECT r.produto_id AS produtoId, r.data, r.horario, r.canal, r.ordem,
       o.nome AS orcamento, r.data_base, r.observacoes
  FROM reexibicoes r
  LEFT JOIN orcamento o ON o.id = r.orcamento_id`;
const REEX_ORDEM = "r.produto_id, r.data, r.horario, r.ordem, r.id";

/** Agrupa as linhas pelo produto, tirando a coluna do agrupamento. */
function porProduto(linhas: Array<Record<string, unknown>>): Map<string, unknown[]> {
  const saida = new Map<string, unknown[]>();
  for (const { produtoId, ...item } of linhas) {
    const chave = String(produtoId);
    const lista = saida.get(chave) ?? [];
    lista.push(item);
    saida.set(chave, lista);
  }
  return saida;
}

/** Os três filhos de um conjunto de produtos (`filtro` usa o alias da tabela). */
async function filhosDe(
  executor: Executor,
  filtro: (alias: string) => string,
  params: unknown[],
  modoElenco: ModoElenco = "lista",
): Promise<(id: string) => Filhos> {
  const contagemElenco =
    modoElenco === "contagem"
      ? new Map(
          (
            await executor.query<{ produtoId: string; n: number }>(
              `SELECT e.produto_id AS produtoId, count(*) AS n FROM elenco_items e
                WHERE ${filtro("e")} GROUP BY e.produto_id`,
              params,
            )
          ).map((linha) => [String(linha.produtoId), Number(linha.n)]),
        )
      : null;
  const [elenco, licenciamentos, reexibicoes] = [
    contagemElenco
      ? new Map<string, unknown[]>()
      : porProduto(
          await executor.query(
            `${ELENCO_SQL} WHERE ${filtro("e")} ORDER BY ${ELENCO_ORDEM}`,
            params,
          ),
        ),
    porProduto(
      await executor.query(`${LIC_SQL} WHERE ${filtro("l")} ORDER BY ${LIC_ORDEM}`, params),
    ),
    porProduto(
      await executor.query(`${REEX_SQL} WHERE ${filtro("r")} ORDER BY ${REEX_ORDEM}`, params),
    ),
  ];
  return (id) => ({
    elenco: contagemElenco ? (contagemElenco.get(id) ?? 0) : (elenco.get(id) ?? []),
    licenciamentos: licenciamentos.get(id) ?? [],
    reexibicoes: reexibicoes.get(id) ?? [],
  });
}

/** Um produto, travado até o fim da transação (ver `fotografar`). */
export async function fotografiaProduto(
  executor: Executor,
  id: string,
): Promise<Fotografia | null> {
  const produto = await fotografar(executor, "produtos", id);
  if (!produto) return null;
  const filhos = await filhosDe(executor, (alias) => `${alias}.produto_id = @p0`, [id]);
  return { ...produto, ...filhos(id) };
}

/**
 * Vários produtos de uma vez, SEM trava: para registrar a inclusão em massa
 * depois do bulk copy da importação (que não roda numa transação nossa).
 * Blocos de 1.000 ids, numa lista JSON (um parâmetro só).
 */
export async function fotografiasDeProdutos(
  executor: Executor,
  ids: string[],
  modoElenco: ModoElenco = "lista",
): Promise<Map<string, Fotografia>> {
  const saida = new Map<string, Fotografia>();
  for (let inicio = 0; inicio < ids.length; inicio += 1000) {
    const params = [JSON.stringify(ids.slice(inicio, inicio + 1000))];
    const produtos = await executor.query<Fotografia & { id: string }>(
      `SELECT * FROM produtos WHERE id IN (SELECT value FROM OPENJSON(@p0))`,
      params,
    );
    const filhos = await filhosDe(
      executor,
      (alias) => `${alias}.produto_id IN (SELECT value FROM OPENJSON(@p0))`,
      params,
      modoElenco,
    );
    for (const produto of produtos) saida.set(produto.id, { ...produto, ...filhos(produto.id) });
  }
  return saida;
}

/**
 * Opções do `comHistorico` para um produto (linha + elenco, licenciamentos e
 * reexibições). A descrição sai do título, pelo padrão do histórico.
 */
export function historicoDoProduto(
  autor: Sessao | null,
  id: string,
  origem?: string,
): OpcoesHistorico {
  return { autor, cadastro: "produtos", registroId: id, fotografia: fotografiaProduto, origem };
}
