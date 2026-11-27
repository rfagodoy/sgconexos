import { describe, expect, it } from "vitest";
import { validarProduto, type ProdutoEntrada, FOTOS_POR_INTEGRANTE } from "./schema";

/** Produto como a carga deixou: elenco sem papel, licenciamento sem data base. */
const legado: ProdutoEntrada = {
  tipoObraId: "to-1",
  titulo: "Obra antiga",
  numeroCapitulos: 120,
  dataInicioGravacao: "",
  dataFimGravacao: "",
  dataInicioExibicao: "2020-01-01",
  dataFimExibicao: "2020-06-01",
  status: "ATIVO",
  elenco: [{ id: "el-1", contratoId: "c-sa", pessoaId: "p-1", funcaoId: "f-1", papel: "" }],
  licenciamentos: [{ id: "lc-1", contratoId: "c-venda" }],
  reexibicoes: [{ id: "rx-1", data: "2021-01-01" }],
};

const campos = (falhas: { campo: string }[]) => falhas.map((falha) => falha.campo).sort();

describe("validarProduto — legado intocado passa", () => {
  it("editar só o título não confere o elenco sem papel nem as datas vazias", () => {
    const resultado = validarProduto(legado, { ...legado, titulo: "Obra antiga (2020)" });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.diferencas.elenco.alterados.size).toBe(0);
    expect(resultado.diferencas.elenco.novos).toEqual([]);
    expect(resultado.vinculos.contratosElenco).toEqual([]);
    expect(resultado.recalcular).toBe(true);
  });

  it("salvar sem mudar nada não recalcula", () => {
    const resultado = validarProduto(legado, { ...legado });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.recalcular).toBe(false);
  });

  it("linha de elenco alterada só na função confere a função, não o papel", () => {
    const resultado = validarProduto(legado, {
      ...legado,
      elenco: [{ ...legado.elenco[0], funcaoId: "f-2" }],
    });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.vinculos.funcoes).toEqual([{ id: "f-2", campo: "elenco.0.funcaoId" }]);
    expect(resultado.vinculos.contratosElenco).toEqual([]);
  });

  it("licenciamento antigo alterado nas observações não exige a data base", () => {
    const resultado = validarProduto(legado, {
      ...legado,
      licenciamentos: [{ ...legado.licenciamentos[0], observacoes: "nota" }],
    });
    expect(resultado.falhas).toEqual([]);
  });

  it("trocar o contrato do licenciamento antigo exige a data base", () => {
    const resultado = validarProduto(legado, {
      ...legado,
      licenciamentos: [{ ...legado.licenciamentos[0], contratoId: "c-venda-2" }],
    });
    expect(campos(resultado.falhas)).toEqual(["licenciamentos.0.dataBase"]);
  });
});

describe("validarProduto — linhas novas", () => {
  it("elenco novo sem papel é recusado e entra nos vínculos a conferir", () => {
    const resultado = validarProduto(legado, {
      ...legado,
      elenco: [
        ...legado.elenco,
        { id: "el-2", contratoId: "c-venda", pessoaId: "p-2", funcaoId: "f-1", papel: "" },
      ],
    });
    expect(campos(resultado.falhas)).toEqual(["elenco.1.papel"]);
    // O tipo do contrato (VENDA no elenco → recusa) é o servidor que confere:
    expect(resultado.vinculos.contratosElenco).toEqual([
      { contratoId: "c-venda", campo: "elenco.1.contratoId" },
    ]);
    expect(resultado.diferencas.elenco.novos).toEqual(["el-2"]);
  });

  it("linha de elenco incompleta é recusada mesmo no rascunho", () => {
    const resultado = validarProduto(null, {
      ...legado,
      status: "RASCUNHO",
      elenco: [{ id: "el-9", contratoId: "", pessoaId: "", funcaoId: "", papel: "" }],
    });
    expect(campos(resultado.falhas)).toEqual([
      "elenco.0.contratoId",
      "elenco.0.funcaoId",
      "elenco.0.pessoaId",
    ]);
  });

  it("reexibição nova sem data base, com canal e ordem não numérica é recusada", () => {
    const resultado = validarProduto(legado, {
      ...legado,
      reexibicoes: [
        ...legado.reexibicoes,
        { id: "rx-2", data: "2026-13-01", ordem: "1a", canal: "TV" },
      ],
    });
    expect(campos(resultado.falhas)).toEqual([
      "reexibicoes.1.canal",
      "reexibicoes.1.data",
      "reexibicoes.1.dataBase",
      "reexibicoes.1.ordem",
    ]);
  });

  it("id repetido na mesma lista é recusado", () => {
    const resultado = validarProduto(legado, {
      ...legado,
      reexibicoes: [...legado.reexibicoes, { ...legado.reexibicoes[0] }],
    });
    expect(campos(resultado.falhas)).toEqual(["reexibicoes.1"]);
  });

  it("fotos: só imagem e no máximo o limite por integrante", () => {
    const foto = "data:image/png;base64,AAAA";
    const resultado = validarProduto(legado, {
      ...legado,
      elenco: [
        { ...legado.elenco[0], fotos: Array(FOTOS_POR_INTEGRANTE + 1).fill(foto) },
        { id: "el-3", contratoId: "c", pessoaId: "p", funcaoId: "f", papel: "X", fotos: ["oi"] },
      ],
    });
    expect(campos(resultado.falhas)).toEqual(["elenco.0.fotos", "elenco.1.fotos"]);
  });

  it("foto NOVA só PNG, JPEG, WebP ou GIF; a já gravada passa como está (1.4.31)", () => {
    const svg = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
    const png = "data:image/png;base64,AAAA";
    const nova = validarProduto(legado, {
      ...legado,
      elenco: [{ ...legado.elenco[0], fotos: [svg] }],
    });
    expect(nova.falhas.map((falha) => falha.mensagem)).toEqual([
      "Foto inválida: use PNG, JPEG, WebP ou GIF",
    ]);
    for (const tipo of ["png", "jpeg", "webp", "gif"]) {
      const certa = validarProduto(legado, {
        ...legado,
        elenco: [{ ...legado.elenco[0], fotos: [`data:image/${tipo};base64,AAAA`] }],
      });
      expect(certa.falhas, tipo).toEqual([]);
    }
    // Um SVG que já estava gravado não impede de pôr uma foto nova ao lado.
    const comSvg: ProdutoEntrada = {
      ...legado,
      elenco: [{ ...legado.elenco[0], fotos: [svg] }],
    };
    expect(validarProduto(comSvg, { ...comSvg, titulo: "Outro título" }).falhas).toEqual([]);
    expect(
      validarProduto(comSvg, { ...comSvg, elenco: [{ ...comSvg.elenco[0], fotos: [svg, png] }] })
        .falhas,
    ).toEqual([]);
  });

  it("linha removida aparece na diferença", () => {
    const resultado = validarProduto(legado, { ...legado, reexibicoes: [] });
    expect(resultado.diferencas.reexibicoes.removidos).toEqual(["rx-1"]);
    expect(resultado.recalcular).toBe(true);
  });
});

describe("validarProduto — níveis", () => {
  const rascunho: ProdutoEntrada = {
    ...legado,
    tipoObraId: "",
    titulo: "  Novo  ",
    numeroCapitulos: 0,
    dataInicioExibicao: "",
    dataFimExibicao: "",
    status: "RASCUNHO",
    elenco: [],
    licenciamentos: [],
    reexibicoes: [],
  };

  it("rascunho só exige o título (aparado)", () => {
    const resultado = validarProduto(null, rascunho);
    expect(resultado.falhas).toEqual([]);
    expect(resultado.produto.titulo).toBe("Novo");
    expect(validarProduto(null, { ...rascunho, titulo: "   " }).falhas.length).toBe(1);
  });

  it("ativar o rascunho confere tudo", () => {
    const resultado = validarProduto(rascunho, { ...rascunho, status: "ATIVO" });
    expect(campos(resultado.falhas)).toEqual([
      "dataFimExibicao",
      "dataFimGravacao",
      "dataInicioExibicao",
      "dataInicioGravacao",
      "numeroCapitulos",
      "tipoObraId",
    ]);
  });

  it("capítulos: zero é recusado no cadastro completo; fração é aceita", () => {
    expect(campos(validarProduto(legado, { ...legado, numeroCapitulos: 0 }).falhas)).toEqual([
      "numeroCapitulos",
    ]);
    expect(validarProduto(legado, { ...legado, numeroCapitulos: 2.2863 }).falhas).toEqual([]);
    expect(campos(validarProduto(legado, { ...legado, numeroCapitulos: 1000 }).falhas)).toEqual([
      "numeroCapitulos",
    ]);
  });

  it("fim da exibição antes do início é recusado quando uma das datas muda", () => {
    const resultado = validarProduto(legado, { ...legado, dataFimExibicao: "2019-12-31" });
    expect(campos(resultado.falhas)).toEqual(["dataFimExibicao"]);
  });
});

describe("validarProduto — ativação do rascunho com linhas já salvas (1.4.31)", () => {
  // Rascunho salvo com elenco, licenciamento e reexibição: a ativação confere
  // tudo, mas o que gravar continua saindo do banco.
  const rascunho: ProdutoEntrada = {
    ...legado,
    dataInicioGravacao: "2019-06-01",
    dataFimGravacao: "2019-12-01",
    status: "RASCUNHO",
    elenco: [
      { id: "el-1", contratoId: "c-sa", pessoaId: "p-1", funcaoId: "f-1", papel: "Herói" },
      { id: "el-2", contratoId: "c-sa", pessoaId: "p-2", funcaoId: "f-1", papel: "Vilã" },
    ],
    licenciamentos: [{ id: "lc-1", contratoId: "c-venda", dataBase: "2020-01-01" }],
    reexibicoes: [{ id: "rx-1", data: "2021-01-01", dataBase: "2020-01-01" }],
  };

  it("linhas salvas não viram novas: nada a inserir nem a regravar", () => {
    const resultado = validarProduto(rascunho, { ...rascunho, status: "ATIVO" });
    expect(resultado.falhas).toEqual([]);
    for (const lista of ["elenco", "licenciamentos", "reexibicoes"] as const) {
      expect(resultado.diferencas[lista].novos).toEqual([]);
      expect(resultado.diferencas[lista].alterados.size).toBe(0);
      expect(resultado.diferencas[lista].removidos).toEqual([]);
    }
    expect(resultado.recalcular).toBe(false);
  });

  it("mas confere tudo: os vínculos das linhas salvas vão ao banco", () => {
    const resultado = validarProduto(rascunho, { ...rascunho, status: "ATIVO" });
    expect(resultado.vinculos.contratosElenco.map((item) => item.campo)).toEqual([
      "elenco.0.contratoId",
      "elenco.1.contratoId",
    ]);
    expect(resultado.vinculos.contratosLicenciamento).toEqual([
      { contratoId: "c-venda", campo: "licenciamentos.0.contratoId" },
    ]);
  });

  it("linha salva fora da regra é recusada na ativação", () => {
    const comFalha = { ...rascunho, elenco: [{ ...rascunho.elenco[0], papel: "" }] };
    const resultado = validarProduto(comFalha, { ...comFalha, status: "ATIVO" });
    expect(campos(resultado.falhas)).toEqual(["elenco.0.papel"]);
  });

  it("removida, alterada e nova na ativação saem contra o banco", () => {
    const resultado = validarProduto(rascunho, {
      ...rascunho,
      status: "ATIVO",
      elenco: [
        { ...rascunho.elenco[0], papel: "Herói (jovem)" },
        { id: "el-3", contratoId: "c-sa", pessoaId: "p-3", funcaoId: "f-1", papel: "Mãe" },
      ],
      reexibicoes: [],
    });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.diferencas.elenco.novos).toEqual(["el-3"]);
    expect([...resultado.diferencas.elenco.alterados]).toEqual([["el-1", ["papel"]]]);
    expect(resultado.diferencas.elenco.removidos).toEqual(["el-2"]);
    expect(resultado.diferencas.reexibicoes.removidos).toEqual(["rx-1"]);
    expect(resultado.diferencas.licenciamentos.novos).toEqual([]);
    expect(resultado.recalcular).toBe(true);
  });
});
