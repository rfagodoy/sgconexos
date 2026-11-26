/**
 * Exportação das listas para Excel (1.4.13): a planilha leva as colunas da tela,
 * na ordem da tela, com todas as linhas que a consulta encontrou.
 */
import { describe, expect, it } from "vitest";
import { buscarTodasAsLinhas } from "@/lib/cadastros/pagina";
import { colunasExportaveis, montarPlanilhaTabela, type ColunaExportavel } from "./exportar-tabela";

type Linha = { nome: string; nasc: string; qtd: number };

const COLUNAS: ColunaExportavel<Linha>[] = [
  { id: "nome", header: "Nome", type: "text", accessor: (linha) => linha.nome },
  { id: "nasc", header: "Nascimento", type: "date", accessor: (linha) => linha.nasc },
  { id: "qtd", header: "Quantidade", type: "number", accessor: (linha) => linha.qtd },
];

describe("colunasExportaveis", () => {
  it("tira a coluna de ações e mantém a ordem", () => {
    const ids = colunasExportaveis([
      COLUNAS[2],
      { id: "_actions", header: "", type: "text", accessor: () => "" },
      COLUNAS[0],
    ]).map((coluna) => coluna.id);
    expect(ids).toEqual(["qtd", "nome"]);
  });
});

describe("montarPlanilhaTabela", () => {
  it("cabeçalho com os rótulos, filtro e valores com o tipo certo", async () => {
    const wb = await montarPlanilhaTabela("Pessoas", COLUNAS, [
      { nome: "Ana", nasc: "1980-03-12", qtd: 7 },
      { nome: "Bia", nasc: "", qtd: 0 },
    ]);
    const ws = wb.getWorksheet("Pessoas")!;
    expect(ws.getRow(1).values).toEqual([undefined, "Nome", "Nascimento", "Quantidade"]);
    expect(ws.rowCount).toBe(3);
    expect(ws.autoFilter).toBeTruthy();

    const data = ws.getCell("B2");
    expect(data.value).toEqual(new Date(Date.UTC(1980, 2, 12)));
    expect(data.numFmt).toBe("dd/mm/yyyy");
    expect(ws.getCell("C2").value).toBe(7);
    // Data vazia é célula vazia, e o zero continua sendo número.
    expect(ws.getCell("B3").value).toBeNull();
    expect(ws.getCell("C3").value).toBe(0);
  });

  it("nome de aba com caractere proibido pelo Excel não quebra", async () => {
    const wb = await montarPlanilhaTabela("Origem/Despesa", COLUNAS, []);
    expect(wb.worksheets[0].name).toBe("Origem Despesa");
  });
});

describe("buscarTodasAsLinhas", () => {
  const CONSULTA = {
    page: 3,
    pageSize: 50,
    search: "ana",
    sort: { id: "nome", dir: "asc" as const },
    filters: {},
    totalizadores: { qtd: "soma" as const },
  };

  it("percorre os blocos com a mesma consulta, ignorando a página da tela", async () => {
    const pedidos: Array<{ page: number; pageSize: number; search?: string; tot: unknown }> = [];
    const linhas = await buscarTodasAsLinhas(
      async (consulta) => {
        pedidos.push({
          page: consulta.page,
          pageSize: consulta.pageSize,
          search: consulta.search,
          tot: consulta.totalizadores,
        });
        return { rows: consulta.page < 2 ? [1, 2] : [3], total: 5 };
      },
      CONSULTA,
      2,
    );
    expect(linhas).toEqual([1, 2, 1, 2, 3]);
    expect(pedidos.map((pedido) => pedido.page)).toEqual([0, 1, 2]);
    expect(pedidos.every((pedido) => pedido.pageSize === 2 && pedido.search === "ana")).toBe(true);
    expect(pedidos[0].tot).toEqual({});
  });

  it("para quando o bloco vem cheio e o seguinte vem vazio", async () => {
    const linhas = await buscarTodasAsLinhas(
      async (consulta) => ({ rows: consulta.page === 0 ? [1, 2] : [], total: 2 }),
      CONSULTA,
      2,
    );
    expect(linhas).toEqual([1, 2]);
  });
});
