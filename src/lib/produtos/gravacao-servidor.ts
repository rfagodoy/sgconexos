/**
 * Conferências e gravações do `upsertProduto` que dependem do banco (1.4.31) —
 * só SERVIDOR, carregado com `import()` dentro do handler.
 *
 * Ficam fora de `actions.ts` porque o `actions.ts` também vai para o pacote da
 * tela (só os handlers são trocados pela chamada ao servidor): uma função de
 * módulo que usa `ErroHttp` arrastaria `@/lib/auth/sessao` (e `node:crypto`)
 * para o navegador e quebraria o `npm run build`.
 */
import { ErroHttp } from "@/lib/auth/sessao";
import type { Executor } from "@/lib/historico/registrar";
import type { FalhaDeCampo } from "@/lib/validacao/alterados";
import { recusarSeHouverFalhas } from "@/lib/validacao/servidor";
import { rotuloDoCampoProduto, type VinculosProduto } from "./schema";

/** Lista de ids como UM parâmetro (OPENJSON): o elenco passa de 20 mil linhas. */
const EM_LISTA = "(SELECT value FROM OPENJSON(@p0))";

/** Recusa 400 com a frase da regra, no formato do resto da 1.4.31. */
export function recusarFalhasDoProduto(falhas: FalhaDeCampo[]): void {
  recusarSeHouverFalhas(
    falhas,
    Object.fromEntries(falhas.map((falha) => [falha.campo, rotuloDoCampoProduto(falha.campo)])),
  );
}

/**
 * O que só o banco responde, para os vínculos NOVOS (linha nova ou com o
 * campo alterado). O vínculo que já existia continua, mesmo apontando para um
 * cadastro hoje inativo (decisão de 26/11/2026).
 */
export async function conferirVinculosDoProduto(
  executor: Executor,
  vinculos: VinculosProduto,
): Promise<void> {
  const falhas: FalhaDeCampo[] = [];
  const statusDe = async (tabela: string, ids: string[]) => {
    const unicos = [...new Set(ids)];
    if (!unicos.length) return new Map<string, string>();
    const linhas = await executor.query<{ id: string; status: string }>(
      `SELECT id, status FROM ${tabela} WHERE id IN ${EM_LISTA}`,
      [JSON.stringify(unicos)],
    );
    return new Map(linhas.map((linha) => [linha.id, linha.status]));
  };

  if (vinculos.tipoObraId) {
    const status = await statusDe("tipos_obra", [vinculos.tipoObraId]);
    const situacao = status.get(vinculos.tipoObraId);
    if (situacao !== "ATIVO")
      falhas.push({
        campo: "tipoObraId",
        mensagem: situacao ? "Tipo de obra inativo" : "Tipo de obra não encontrado",
      });
  }

  // Contratos: o do elenco é de serviços artísticos; o do licenciamento, de venda.
  const contratoIds = [
    ...vinculos.contratosElenco.map((item) => item.contratoId),
    ...vinculos.contratosLicenciamento.map((item) => item.contratoId),
  ];
  const contratos = new Map<string, { tipo: string; status: string }>();
  if (contratoIds.length) {
    const linhas = await executor.query<{ id: string; tipo: string; status: string }>(
      `SELECT id, tipo_contrato AS tipo, status FROM contratos WHERE id IN ${EM_LISTA}`,
      [JSON.stringify([...new Set(contratoIds)])],
    );
    for (const linha of linhas) contratos.set(linha.id, linha);
  }
  const conferirContrato = (
    item: { contratoId: string; campo: string },
    tipo: "SERVICOS_ARTISTICOS" | "VENDA",
  ) => {
    const contrato = contratos.get(item.contratoId);
    if (!contrato) falhas.push({ campo: item.campo, mensagem: "Contrato não encontrado" });
    else if (contrato.tipo !== tipo)
      falhas.push({
        campo: item.campo,
        mensagem:
          tipo === "VENDA"
            ? "Licenciamento aceita só contrato de Venda"
            : "Elenco aceita só contrato de Serviços Artísticos",
      });
    else if (contrato.status !== "ATIVO")
      falhas.push({ campo: item.campo, mensagem: "Contrato inativo não pode ser escolhido" });
  };
  for (const item of vinculos.contratosElenco) conferirContrato(item, "SERVICOS_ARTISTICOS");
  for (const item of vinculos.contratosLicenciamento) conferirContrato(item, "VENDA");

  // Pessoa do elenco: PF e parte do contrato — a mesma lista que a tela
  // oferece (`contratoPartesPF`).
  if (vinculos.pessoasElenco.length) {
    const partes = await executor.query<{ contratoId: string; pessoaId: string; status: string }>(
      `SELECT cp.contrato_id AS contratoId, cp.pessoa_id AS pessoaId, p.status
         FROM contrato_partes cp
         JOIN pessoas p ON p.id = cp.pessoa_id
        WHERE cp.contrato_id IN ${EM_LISTA}
          AND p.tipo_cadastro IN ('PF_BRASILEIRA', 'PF_ESTRANGEIRA')`,
      [JSON.stringify([...new Set(vinculos.pessoasElenco.map((item) => item.contratoId))])],
    );
    const pfs = new Map(partes.map((parte) => [`${parte.contratoId}|${parte.pessoaId}`, parte]));
    for (const item of vinculos.pessoasElenco) {
      const parte = pfs.get(`${item.contratoId}|${item.pessoaId}`);
      if (!parte)
        falhas.push({
          campo: item.campo,
          mensagem: "A pessoa precisa ser pessoa física e parte do contrato escolhido",
        });
      else if (item.pessoaNova && parte.status !== "ATIVO")
        falhas.push({ campo: item.campo, mensagem: "Pessoa inativa não pode ser escolhida" });
    }
  }

  const conferirApoio = async (
    tabela: string,
    itens: Array<{ id: string; campo: string }>,
    rotulo: string,
  ) => {
    const status = await statusDe(
      tabela,
      itens.map((item) => item.id),
    );
    for (const item of itens) {
      const situacao = status.get(item.id);
      if (situacao !== "ATIVO")
        falhas.push({
          campo: item.campo,
          mensagem: situacao ? `${rotulo} inativo(a)` : `${rotulo} não encontrado(a)`,
        });
    }
  };
  await conferirApoio("funcoes", vinculos.funcoes, "Função");
  await conferirApoio("orcamento", vinculos.orcamentos, "Item de orçamento");

  recusarFalhasDoProduto(falhas);
}

/**
 * Linhas NOVAS (id que este produto não tinha) com id que já existe: são de
 * OUTRO produto. Até a 1.4.30 o UPDATE filtrava só pelo id, e uma chamada
 * direta reescrevia o elenco de qualquer produto mandando o id da linha.
 *
 * Só procura nos OUTROS produtos (1.4.31): a linha deste produto não é
 * "de outro" — a ativação do rascunho chegou a recusar as próprias linhas.
 */
export async function exigirIdsLivres(
  executor: Executor,
  tabela: "elenco_items" | "licenciamentos" | "reexibicoes",
  produtoId: string,
  ids: string[],
  rotulo: string,
): Promise<void> {
  if (!ids.length) return;
  const usados = await executor.query<{ id: string }>(
    `SELECT TOP (5) id FROM ${tabela} WHERE id IN ${EM_LISTA} AND produto_id <> @p1`,
    [JSON.stringify(ids), produtoId],
  );
  if (usados.length)
    throw new ErroHttp(
      400,
      `${rotulo}: a linha ${usados.map((linha) => linha.id).join(", ")} pertence a outro produto.`,
    );
}

/**
 * Remove as linhas que saíram — recusando (409) se alguma tem conexo: apagar
 * um filho referenciado por conexos (FK NO ACTION) abortaria a transação.
 */
export async function removerLinhas(
  executor: Executor,
  tabela: "elenco_items" | "licenciamentos" | "reexibicoes",
  colunaNoConexo: string,
  ids: string[],
  mensagem: string,
): Promise<void> {
  for (let inicio = 0; inicio < ids.length; inicio += 1000) {
    const lote = ids.slice(inicio, inicio + 1000);
    const lista = JSON.stringify(lote);
    const usados = await executor.query<{ n: number }>(
      `SELECT count(*) AS n FROM conexos WHERE ${colunaNoConexo} IN ${EM_LISTA}`,
      [lista],
    );
    if (Number(usados[0]?.n ?? 0) > 0)
      throw new ErroHttp(
        409,
        `${mensagem} (${Number(usados[0].n).toLocaleString("pt-BR")} conexo(s)). Estorne ou exclua os conexos correspondentes antes.`,
      );
    await executor.execute(`DELETE FROM ${tabela} WHERE id IN ${EM_LISTA}`, [lista]);
  }
}
