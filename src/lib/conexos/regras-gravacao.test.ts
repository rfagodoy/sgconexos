/**
 * Regras que o servidor aplica à gravação de conexos (1.4.31): lista branca da
 * edição de célula, regra de valor de cada campo, colunas de usuário, o valor
 * que o Ctrl+Z restaura e a montagem das linhas da geração.
 */
import { describe, expect, it } from "vitest";
import { validarAlterados } from "@/lib/validacao/alterados";
import {
  CAMPOS_EDITAVEIS_NA_GRADE,
  LIMITES_CAMPOS_GRADE,
  LOOKUPS_DO_CONEXO,
  MAX_TEXTO_DO_LEGADO,
  REGRAS_CAMPOS_GRADE,
  conferirCamposDaGrade,
  ehDataDoLegado,
  ehDataIso,
  ehVersaoDaLinha,
  operandoNumericoCabe,
  problemaDecimal,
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

  it("Ctrl+Z: a chave que volta ao valor declarado como sobrescrito passa sem o TIPO", () => {
    // "Roxo" saiu das opções: é o que estava lá.
    const volta = mesclarCustomFields({ cor: "Azul" }, { cor: "Roxo" }, definicoes, {
      cor: "Roxo",
    });
    expect(volta.falhas).toEqual([]);
    expect(volta.resultado).toEqual({ cor: "Roxo" });
    // Valor diferente do declarado segue a regra de sempre.
    const outro = mesclarCustomFields({ cor: "Azul" }, { cor: "Roxo" }, definicoes, {
      cor: "Preto",
    });
    expect(outro.falhas.map((falha) => falha.campo)).toEqual(["cf:cor"]);
  });
});

describe("Ctrl+Z não desliga o piso (pentest 27/11)", () => {
  const definicoes = new Map<string, DefinicaoColunaUsuario>([
    ["obs_usuario", { tipo: "texto", tamanhoMax: 10, opcoes: null }],
  ]);

  it("coluna de usuário que não existe é recusada mesmo declarada em `antes`", () => {
    const { falhas, mudou } = mesclarCustomFields({ cor: "Azul" }, { inventada: "x" }, definicoes, {
      inventada: "x",
    });
    expect(falhas.map((falha) => falha.campo)).toEqual(["cf:inventada"]);
    expect(mudou).toBe(false);
  });

  it("valor de coluna de usuário restaurado: fora do tamanho da coluna passa, além do legado não", () => {
    const longo = "x".repeat(50);
    expect(
      mesclarCustomFields({}, { obs_usuario: longo }, definicoes, { obs_usuario: longo }).falhas,
    ).toEqual([]);
    const enorme = "x".repeat(MAX_TEXTO_DO_LEGADO + 1);
    expect(
      mesclarCustomFields({}, { obs_usuario: enorme }, definicoes, { obs_usuario: enorme }).falhas,
    ).toHaveLength(1);
  });

  it("data fora de formato e Observações enormes são recusadas com `antes` igual ao patch", () => {
    const patch = {
      dataBase: "31/02/2026<b>",
      observacoes: "x".repeat(50_000),
      papel: "p".repeat(151),
      vendaBruta: "1e40",
    };
    const { falhas } = conferirCamposDaGrade({}, patch, { ...patch });
    expect(falhas.map((falha) => falha.campo).sort()).toEqual([
      "dataBase",
      "observacoes",
      "papel",
      "vendaBruta",
    ]);
  });

  it("o legado possível volta pelo Ctrl+Z, e só por ele", () => {
    const patch = {
      dataBase: "15/09/2016",
      aplicacaoInicio: "2016-09-15T00:00:00",
      observacoes: "o".repeat(3000),
      funcaoId: "f-inativa",
    };
    expect(conferirCamposDaGrade({}, patch, { ...patch }).falhas).toEqual([]);
    // Sem `antes`, a regra de hoje: data só aaaa-mm-dd, Observações até 2000.
    expect(
      conferirCamposDaGrade({}, patch, undefined)
        .falhas.map((falha) => falha.campo)
        .sort(),
    ).toEqual(["aplicacaoInicio", "dataBase", "observacoes"]);
    // `antes` com OUTRO valor não dispensa nada.
    expect(
      conferirCamposDaGrade({}, { dataBase: "15/09/2016" }, { dataBase: "16/09/2016" }).falhas,
    ).toHaveLength(1);
  });

  it("devolve os campos que mudam (para a conferência de cadastro ativo)", () => {
    const { alterados } = conferirCamposDaGrade(
      { funcaoId: "f-1", papel: "Rei" },
      { funcaoId: "f-2", papel: "Rei" },
      undefined,
    );
    expect(alterados).toEqual(["funcaoId"]);
  });

  it("todo campo com regra tem piso", () => {
    for (const campo of Object.keys(REGRAS_CAMPOS_GRADE)) {
      expect(LIMITES_CAMPOS_GRADE[campo as keyof typeof LIMITES_CAMPOS_GRADE], campo).toBeDefined();
    }
  });
});

describe("ehDataDoLegado", () => {
  it("aceita os formatos que o legado pode ter, de um dia que existe", () => {
    for (const data of [
      "2026-02-28",
      "2026-02-28T10:30",
      "2026-02-28T10:30:15.123Z",
      "2026-02-28T10:30:15-03:00",
      "28/02/2026",
    ]) {
      expect(ehDataDoLegado(data), data).toBe(true);
    }
    for (const data of [
      "31/02/2026",
      "31/02/2026<b>",
      "2026-02-31",
      "2026-02-28T25:00",
      "2026-02-28 ",
      "amanhã",
    ]) {
      expect(ehDataDoLegado(data), data).toBe(false);
    }
  });
});

describe("problemaDecimal", () => {
  it("cabe no DECIMAL(28,10): até 18 dígitos antes da vírgula", () => {
    expect(problemaDecimal("999999999999999999.9999999999")).toBeNull();
    expect(problemaDecimal("-999999999999999999")).toBeNull();
    expect(problemaDecimal(12.5)).toBeNull();
    expect(problemaDecimal("1.5e-7")).toBeNull();
    // Casas a mais são arredondadas pelo servidor, não recusadas.
    expect(problemaDecimal("0." + "1".repeat(40))).toBeNull();
    expect(problemaDecimal("1" + "0".repeat(18))).toMatch(/fora do intervalo/);
    expect(problemaDecimal(1e40)).toMatch(/fora do intervalo/);
    expect(problemaDecimal("1e40")).toMatch(/fora do intervalo/);
    expect(problemaDecimal("9".repeat(60))).not.toBeNull();
  });

  it("lixo e expoente absurdo são recusados sem tentar ler", () => {
    expect(problemaDecimal("abc")).toBe("não é um número.");
    expect(problemaDecimal("")).toBe("não é um número.");
    expect(problemaDecimal(Number.NaN)).toBe("não é um número.");
    expect(problemaDecimal(Number.POSITIVE_INFINITY)).toBe("não é um número.");
    expect(problemaDecimal("1e999999999")).toBe("não é um número.");
    expect(problemaDecimal(true)).toBe("não é um número.");
  });

  it("vale na regra da grade", () => {
    const falhas = validarAlterados(
      REGRAS_CAMPOS_GRADE as never,
      {},
      { vendaBruta: 1e40, deducoes: "1".repeat(60), taxaConversao: "0.1234567890123456" },
    ).falhas;
    expect(falhas.map((falha) => falha.campo).sort()).toEqual(["deducoes", "vendaBruta"]);
  });
});

describe("operandoNumericoCabe e ehVersaoDaLinha", () => {
  it("operando de filtro: texto qualquer passa, número precisa caber no DECIMAL(38,10)", () => {
    expect(operandoNumericoCabe("")).toBe(true);
    expect(operandoNumericoCabe("abc")).toBe(true);
    expect(operandoNumericoCabe("2315,04")).toBe(true);
    expect(operandoNumericoCabe("9".repeat(28))).toBe(true);
    expect(operandoNumericoCabe("9".repeat(29))).toBe(false);
    expect(operandoNumericoCabe("1e40")).toBe(false);
    expect(operandoNumericoCabe("1e999999999")).toBe(false);
  });

  it("versão: o ISO que o servidor devolve", () => {
    expect(ehVersaoDaLinha("2026-11-27T02:06:26.536Z")).toBe(true);
    expect(ehVersaoDaLinha("2026-01-01T03:00:00Z")).toBe(true);
    expect(ehVersaoDaLinha("2026-01-01T03:00:00.123-03:00")).toBe(true);
    expect(ehVersaoDaLinha("2026-02-31T03:00:00Z")).toBe(false);
    expect(ehVersaoDaLinha("ontem")).toBe(false);
    expect(ehVersaoDaLinha("2026-01-01T03:00:00")).toBe(false);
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
