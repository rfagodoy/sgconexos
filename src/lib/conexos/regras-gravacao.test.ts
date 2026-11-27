/**
 * Regras que o servidor aplica à gravação de conexos (1.4.31): lista branca da
 * edição de célula, regra de valor de cada campo, colunas de usuário, o valor
 * que o Ctrl+Z restaura e a montagem das linhas da geração.
 */
import { describe, expect, it } from "vitest";
import { validarAlterados } from "@/lib/validacao/alterados";
import {
  CAMPOS_EDITAVEIS_NA_GRADE,
  LOOKUPS_DO_CONEXO,
  REGRAS_CAMPOS_GRADE,
  ehDataIso,
  escolherOrigemDespesa,
  mesclarCustomFields,
  montarLinhasGeradas,
  normalizarOpcoes,
  valorRestaurado,
  type DefinicaoColunaUsuario,
} from "./regras-gravacao";

describe("lista branca da edição de célula", () => {
  it("não deixa a grade mudar participante, obra, contrato, origem nem complemento", () => {
    for (const campo of [
      "pessoaId",
      "empresaContratadaId",
      "favorecidoPessoaId",
      "produtoId",
      "contratoId",
      "licenciamentoId",
      "reexibicaoId",
      "elencoItemId",
      "origem",
      "criadoEm",
      "bloqueado",
      "complementoDeId",
      "motivoComplemento",
      "numeroAP",
      "dataSolicitacao",
      "valorPago",
      "dcBruto",
      "id",
    ]) {
      expect(CAMPOS_EDITAVEIS_NA_GRADE as readonly string[], campo).not.toContain(campo);
    }
  });

  it("todo campo editável tem regra de valor (menos as colunas de usuário)", () => {
    for (const campo of CAMPOS_EDITAVEIS_NA_GRADE) {
      if (campo === "customFields") continue;
      expect(REGRAS_CAMPOS_GRADE[campo], campo).toBeDefined();
    }
    for (const campo of Object.keys(LOOKUPS_DO_CONEXO)) {
      expect(CAMPOS_EDITAVEIS_NA_GRADE as readonly string[]).toContain(campo);
    }
  });
});

describe("regras de valor", () => {
  const conferir = (antes: Record<string, unknown>, novo: Record<string, unknown>) =>
    validarAlterados(REGRAS_CAMPOS_GRADE as never, antes, novo).falhas.map((falha) => falha.campo);

  it("data: aaaa-mm-dd de um dia que existe, ou vazio", () => {
    expect(ehDataIso("2026-02-28")).toBe(true);
    expect(ehDataIso("2026-02-31")).toBe(false);
    expect(ehDataIso("28/02/2026")).toBe(false);
    expect(
      conferir({}, { dataBase: "2026-11-26", aplicacaoInicio: null, dataBaseAtualizacao: "" }),
    ).toEqual([]);
    expect(conferir({}, { dataBase: "26/11/2026", aplicacaoTermino: "2026-13-01" }).sort()).toEqual(
      ["aplicacaoTermino", "dataBase"],
    );
  });

  it("textos com o tamanho da coluna", () => {
    expect(conferir({}, { papel: "x".repeat(150), ordem: "1" })).toEqual([]);
    expect(conferir({}, { papel: "x".repeat(151) })).toEqual(["papel"]);
    expect(conferir({}, { ordem: "x".repeat(151) })).toEqual(["ordem"]);
    expect(conferir({}, { observacoes: "x".repeat(2001) })).toEqual(["observacoes"]);
  });

  it("decimal como texto exato ou número; lixo é recusado", () => {
    expect(
      conferir({}, { vendaBruta: "1234567.1234567891", deducoes: 10, variacao: null }),
    ).toEqual([]);
    expect(conferir({}, { vendaBruta: "abc" })).toEqual(["vendaBruta"]);
  });

  it("valor antigo fora da regra que não muda não é conferido", () => {
    expect(conferir({ dataBase: "15/09/2016" }, { dataBase: "15/09/2016" })).toEqual([]);
  });
});

describe("mesclarCustomFields", () => {
  const definicoes = new Map<string, DefinicaoColunaUsuario>([
    ["texto_curto", { tipo: "texto", tamanhoMax: 5, opcoes: null }],
    ["numero_ap", { tipo: "numero", tamanhoMax: null, opcoes: null }],
    ["quando", { tipo: "data", tamanhoMax: null, opcoes: null }],
    ["hora", { tipo: "hora", tamanhoMax: null, opcoes: null }],
    ["ok", { tipo: "checkbox", tamanhoMax: null, opcoes: null }],
    ["cor", { tipo: "lista", tamanhoMax: null, opcoes: ["Azul", "Verde"] }],
  ]);

  it("mescla no JSON gravado: chave ausente fica, null tira, valor novo entra", () => {
    const { resultado, falhas, mudou } = mesclarCustomFields(
      { texto_curto: "a", numero_ap: 1, legado_sem_coluna: "x" },
      { numero_ap: 2, texto_curto: null },
      definicoes,
    );
    expect(falhas).toEqual([]);
    expect(mudou).toBe(true);
    expect(resultado).toEqual({ numero_ap: 2, legado_sem_coluna: "x" });
  });

  it("chave sem coluna definida só é recusada quando MUDA", () => {
    const igual = mesclarCustomFields({ legado: "x" }, { legado: "x" }, definicoes);
    expect(igual.falhas).toEqual([]);
    expect(igual.mudou).toBe(false);
    const nova = mesclarCustomFields({}, { inventada: "x" }, definicoes);
    expect(nova.falhas.map((falha) => falha.campo)).toEqual(["cf:inventada"]);
  });

  it("valor do tipo da coluna", () => {
    const { falhas } = mesclarCustomFields(
      {},
      {
        texto_curto: "123456",
        numero_ap: "12",
        quando: "2026-02-30",
        hora: "25:00",
        ok: "talvez",
        cor: "Roxo",
      },
      definicoes,
    );
    expect(falhas.map((falha) => falha.campo).sort()).toEqual([
      "cf:cor",
      "cf:hora",
      "cf:numero_ap",
      "cf:ok",
      "cf:quando",
      "cf:texto_curto",
    ]);
    const certo = mesclarCustomFields(
      {},
      {
        texto_curto: "12345",
        numero_ap: 12,
        quando: "2026-02-28",
        hora: "23:59",
        ok: "Sim",
        cor: "Azul",
      },
      definicoes,
    );
    expect(certo.falhas).toEqual([]);
  });

  it("customFields: null inteiro (apagar tudo) é recusado", () => {
    expect(mesclarCustomFields({ a: 1 }, null, definicoes).falhas).toHaveLength(1);
  });

  it("Ctrl+Z: a chave que volta ao valor declarado como sobrescrito passa sem regra", () => {
    // "Roxo" saiu das opções e "legado" não tem coluna: são o que estava lá.
    const volta = mesclarCustomFields(
      { cor: "Azul", legado: "y" },
      { cor: "Roxo", legado: "x" },
      definicoes,
      { cor: "Roxo", legado: "x" },
    );
    expect(volta.falhas).toEqual([]);
    expect(volta.resultado).toEqual({ cor: "Roxo", legado: "x" });
    // Valor diferente do declarado segue a regra de sempre.
    const outro = mesclarCustomFields({ cor: "Azul" }, { cor: "Roxo" }, definicoes, {
      cor: "Preto",
    });
    expect(outro.falhas.map((falha) => falha.campo)).toEqual(["cf:cor"]);
  });
});

describe("valorRestaurado", () => {
  it("só vale para o campo declarado e com o mesmo valor", () => {
    expect(valorRestaurado({ funcaoId: "f-inativa" }, "funcaoId", "f-inativa")).toBe(true);
    expect(valorRestaurado({ funcaoId: "f-inativa" }, "funcaoId", "f-outra")).toBe(false);
    expect(valorRestaurado({ funcaoId: "f-inativa" }, "orcamentoId", "f-inativa")).toBe(false);
    expect(valorRestaurado(undefined, "funcaoId", "f-inativa")).toBe(false);
    expect(valorRestaurado({ percSobreVenda: "12.5" }, "percSobreVenda", 12.5)).toBe(true);
  });
});

describe("normalizarOpcoes", () => {
  it("tira espaço, vazias e repetidas, na ordem", () => {
    expect(normalizarOpcoes([" Azul ", "", "Verde", "Azul", "  "])).toEqual(["Azul", "Verde"]);
    expect(normalizarOpcoes(null)).toEqual([]);
  });
});

describe("montarLinhasGeradas", () => {
  const elenco = [
    { id: "e1", contratoId: "c1", pessoaId: "pe1", funcaoId: "f1", papel: "Rei " },
    { id: "e2", contratoId: "c2", pessoaId: "pe2", funcaoId: "f2", papel: null },
  ];
  const longa = "x".repeat(2500);
  const lic = { id: "l1", orcamentoId: "o1", ordem: "3", dataBase: "01/2020", observacoes: longa };

  it("venda: uma linha por item do elenco, com o licenciamento como ponto de partida", () => {
    const linhas = montarLinhasGeradas({
      produtoId: "p1",
      origem: "VENDA",
      elenco,
      fontes: [lic],
      origemDespesaId: "od1",
    });
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toMatchObject({
      produtoId: "p1",
      origem: "VENDA",
      elencoItemId: "e1",
      contratoId: "c1",
      pessoaId: "pe1",
      funcaoId: "f1",
      // Como está no banco: nada de aparar nem de conferir contra a tela.
      papel: "Rei ",
      licenciamentoId: "l1",
      reexibicaoId: null,
      origemDespesaId: "od1",
      orcamentoId: "o1",
      ordem: "3",
      dataBase: "01/2020",
    });
    // Observação da carga com mais de 2000 caracteres vai inteira.
    expect(linhas[0].observacoes).toHaveLength(2500);
  });

  it("venda sem licenciamento: as linhas saem sem ele", () => {
    const [linha] = montarLinhasGeradas({
      produtoId: "p1",
      origem: "VENDA",
      elenco: elenco.slice(0, 1),
      fontes: [],
      origemDespesaId: null,
    });
    expect(linha).toMatchObject({ licenciamentoId: null, orcamentoId: null, observacoes: null });
  });

  it("reexibição: elenco × reexibições, sem licenciamento", () => {
    const rx = (id: string) => ({
      id,
      orcamentoId: null,
      ordem: null,
      dataBase: null,
      observacoes: id,
    });
    const linhas = montarLinhasGeradas({
      produtoId: "p1",
      origem: "REEXIBICAO",
      elenco,
      fontes: [rx("r1"), rx("r2")],
      origemDespesaId: "od2",
    });
    expect(linhas.map((linha) => `${linha.reexibicaoId}:${linha.elencoItemId}`)).toEqual([
      "r1:e1",
      "r1:e2",
      "r2:e1",
      "r2:e2",
    ]);
    expect(linhas.every((linha) => linha.licenciamentoId === null)).toBe(true);
    expect(linhas[2].observacoes).toBe("r2");
  });
});

describe("escolherOrigemDespesa", () => {
  it("nome igual primeiro, senão o que contém o termo; nada quando não há", () => {
    const ativos = [
      { id: "a", nome: "Reexibição parcial" },
      { id: "b", nome: "Venda" },
      { id: "c", nome: "Reexibição" },
    ];
    expect(escolherOrigemDespesa(ativos, "venda")).toBe("b");
    expect(escolherOrigemDespesa(ativos, "reexib")).toBe("a");
    expect(escolherOrigemDespesa([], "venda")).toBeNull();
  });
});
