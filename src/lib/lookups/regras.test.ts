/**
 * Regras dos cadastros auxiliares (1.4.31): as mesmas na tela e no servidor,
 * conferidas sobre o que muda.
 */
import { describe, expect, it } from "vitest";
import {
  REGRAS_LOOKUP,
  fraseEmUso,
  normalizarCodigo,
  proximoCodigo,
  validarLookup,
  type DadosLookup,
} from "./regras";

const ITEM: DadosLookup = { codigo: "BRL", nome: "Real", status: "ATIVO", extra: null };
const campos = (resultado: ReturnType<typeof validarLookup>) =>
  resultado.falhas.map((falha) => falha.campo);

describe("configuração", () => {
  it("guarda o que estava espalhado nas rotas e no store", () => {
    expect(REGRAS_LOOKUP.moedas).toMatchObject({
      codeMode: "manual",
      codeLength: 3,
      nameMaxLength: 30,
    });
    expect(REGRAS_LOOKUP.situacoes_pagamento.nameMaxLength).toBe(100);
    expect(REGRAS_LOOKUP.indices_reajuste.codeLength).toBe(10);
    expect(REGRAS_LOOKUP.orcamento).toMatchObject({ codeMode: "auto", codeLength: 3 });
    expect(REGRAS_LOOKUP.tipos_obra).toMatchObject({
      codeMode: "auto",
      codeLength: 2,
      nameMaxLength: 50,
    });
    expect(REGRAS_LOOKUP.funcoes.extraFields.map((campo) => campo.key)).toEqual(["considerar"]);
  });
});

describe("nome", () => {
  it("obrigatório, aparado e com o tamanho da tabela", () => {
    expect(campos(validarLookup("moedas", null, { ...ITEM, nome: "   " }))).toEqual(["nome"]);
    expect(campos(validarLookup("moedas", null, { ...ITEM, nome: "x".repeat(31) }))).toEqual([
      "nome",
    ]);
    const ok = validarLookup("situacoes_pagamento", null, {
      ...ITEM,
      nome: ` ${"x".repeat(100)} `,
    });
    expect(ok.falhas).toEqual([]);
    expect(ok.valores.nome).toHaveLength(100);
  });
});

describe("código manual", () => {
  it("obrigatório, em maiúsculas e com o tamanho da tabela", () => {
    expect(campos(validarLookup("paises", null, { ...ITEM, codigo: "" }))).toEqual(["codigo"]);
    expect(campos(validarLookup("paises", null, { ...ITEM, codigo: "ABCD" }))).toEqual(["codigo"]);
    expect(validarLookup("paises", null, { ...ITEM, codigo: " bra " }).valores.codigo).toBe("BRA");
  });

  it("código vazio da carga que não muda: aceito", () => {
    const legado = { ...ITEM, codigo: "" };
    expect(validarLookup("paises", legado, { ...legado, nome: "Brasil" }).falhas).toEqual([]);
  });

  it("código trocado por vazio: recusado", () => {
    expect(campos(validarLookup("moedas", ITEM, { ...ITEM, codigo: "" }))).toEqual(["codigo"]);
  });

  it("só caixa diferente não é mudança", () => {
    const resultado = validarLookup(
      "moedas",
      { ...ITEM, codigo: "brl" },
      { ...ITEM, codigo: "BRL" },
    );
    expect(resultado.alterados).not.toContain("codigo");
  });
});

describe("código automático", () => {
  it("não é conferido (o servidor numera)", () => {
    expect(validarLookup("tipos_obra", null, { ...ITEM, codigo: "qualquer coisa" }).falhas).toEqual(
      [],
    );
  });

  it("próximo código: maior número + 1, com zeros", () => {
    expect(proximoCodigo(["01", "07", "x"], 2)).toBe("08");
    expect(proximoCodigo(["25", "100"], 3)).toBe("101");
    expect(proximoCodigo([], 3)).toBe("001");
  });
});

describe("campos extras", () => {
  const FUNCAO: DadosLookup = {
    codigo: "01",
    nome: "Ator",
    status: "ATIVO",
    extra: { considerar: "ELENCO_ARTISTICO" },
  };

  it("funções: considerar obrigatório e dentro das três opções", () => {
    expect(validarLookup("funcoes", null, FUNCAO).falhas).toEqual([]);
    expect(campos(validarLookup("funcoes", null, { ...FUNCAO, extra: null }))).toEqual(["extra"]);
    expect(
      campos(validarLookup("funcoes", null, { ...FUNCAO, extra: { considerar: "OUTRO" } })),
    ).toEqual(["extra"]);
    expect(
      campos(validarLookup("funcoes", FUNCAO, { ...FUNCAO, extra: { considerar: "" } })),
    ).toEqual(["extra"]);
  });

  it("chave que a tabela não tem: recusada", () => {
    expect(
      campos(
        validarLookup("funcoes", null, {
          ...FUNCAO,
          extra: { considerar: "DIRECAO_CRIACAO", invasor: "x" },
        }),
      ),
    ).toEqual(["extra"]);
    expect(campos(validarLookup("moedas", null, { ...ITEM, extra: { cor: "azul" } }))).toEqual([
      "extra",
    ]);
  });

  it("extra vazio vale como nenhum", () => {
    const resultado = validarLookup("moedas", null, { ...ITEM, extra: {} });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.valores.extra).toBeNull();
  });
});

describe("exclusão em uso", () => {
  it("diz o que usa o registro, somando o mesmo rótulo", () => {
    expect(fraseEmUso([{ rotulo: "conexos", quantidade: 0 }])).toBeNull();
    const frase = fraseEmUso([
      { rotulo: "conexos", quantidade: 1200 },
      { rotulo: "contratos", quantidade: 3 },
      { rotulo: "conexos", quantidade: 1 },
    ]);
    expect(frase).toContain("em uso por 1.201 conexos e 3 contratos");
  });
});

describe("normalizarCodigo", () => {
  it("apara e põe em maiúsculas", () => {
    expect(normalizarCodigo("  usd ")).toBe("USD");
    expect(normalizarCodigo(null)).toBe("");
  });
});
