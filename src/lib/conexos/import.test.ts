/**
 * Regras de célula da importação: número em português, data, percentual,
 * origem e documentos. É o que decide se um valor da planilha entra, e como.
 */
import { describe, expect, it } from "vitest";
import {
  fracaoDePercentual,
  parseDateISO,
  parseNumberBR,
  temMaisCasasQueOLimite,
  textoTemMaisCasasQueOLimite,
} from "./import";
import {
  camposEscalaresDeCelulas,
  documentoValido,
  origemBaseDeRotulo,
  participantePJDeCelulas,
} from "./import-xlsx";

describe("número", () => {
  it("aceita o formato brasileiro e o com ponto decimal", () => {
    expect(parseNumberBR("1.234,56")).toBe(1234.56);
    expect(parseNumberBR("1234.56")).toBe(1234.56);
  });
  it("célula vazia ou texto não vira zero: devolve NaN, que quem chama confere", () => {
    expect(parseNumberBR("")).toBeNaN();
    expect(parseNumberBR("abc")).toBeNaN();
  });
  it("mais de 10 casas é acusado, para virar aviso na conferência", () => {
    expect(temMaisCasasQueOLimite(1.123456789012)).toBe(true);
    expect(temMaisCasasQueOLimite(1.25)).toBe(false);
    expect(textoTemMaisCasasQueOLimite("1,12345678901")).toBe(true);
    expect(textoTemMaisCasasQueOLimite("1,1234567890")).toBe(false);
  });
});

describe("data", () => {
  it("aceita DD/MM/AAAA e AAAA-MM-DD, e devolve sempre AAAA-MM-DD", () => {
    expect(parseDateISO("15/03/2024")).toBe("2024-03-15");
    expect(parseDateISO("5/3/2024")).toBe("2024-03-05");
    expect(parseDateISO("2024-03-15")).toBe("2024-03-15");
  });

  it("número de série do Excel vira a data dele", () => {
    expect(parseDateISO("45366")).toBe("2024-03-15");
    expect(parseDateISO("42290")).toBe("2015-10-13");
  });

  it("recusa data que não existe no calendário", () => {
    // `new Date("2024-02-31")` não falha: rola para 2 de março. Até a 1.2 a
    // data era gravada assim, como texto, sem aviso.
    expect(parseDateISO("31/02/2024")).toBeNull();
    expect(parseDateISO("2024-02-31")).toBeNull();
    expect(parseDateISO("31/04/2024")).toBeNull();
    expect(parseDateISO("29/02/2023")).toBeNull();
    expect(parseDateISO("00/01/2024")).toBeNull();
    expect(parseDateISO("15/13/2024")).toBeNull();
  });

  it("aceita 29 de fevereiro em ano bissexto", () => {
    expect(parseDateISO("29/02/2024")).toBe("2024-02-29");
  });

  it("texto qualquer não é data", () => {
    expect(parseDateISO("")).toBeNull();
    expect(parseDateISO("amanhã")).toBeNull();
  });
});

describe("percentual (1.1.12)", () => {
  it("a planilha traz 2,32 e o banco guarda a fração 0,0232", () => {
    expect(fracaoDePercentual("2.32")).toBe("0.0232");
    expect(fracaoDePercentual("2.3197")).toBe("0.023197");
    expect(fracaoDePercentual("-15")).toBe("-0.15");
  });
});

describe("origem da despesa", () => {
  it("reconhece venda e reexibição sem depender de caixa, acento ou abreviação", () => {
    for (const rotulo of ["Venda", "venda ", "VENDA"])
      expect(origemBaseDeRotulo(rotulo)).toBe("VENDA");
    for (const rotulo of [
      "Reexibição",
      "Reexibicao",
      "Reexib.",
      "Reexibição Parcial - Cláusula",
      "Reexibição Parcial - Obra",
    ])
      expect(origemBaseDeRotulo(rotulo)).toBe("REEXIBICAO");
  });

  it("origem desconhecida não é adivinhada", () => {
    for (const rotulo of ["", "Coisa", "Licenciamento"])
      expect(origemBaseDeRotulo(rotulo)).toBeUndefined();
  });
});

describe("campos escalares do conexo", () => {
  it("converte número, data e variação (em %) da planilha", () => {
    const { campos, problemas } = camposEscalaresDeCelulas({
      papel: "Rei",
      mediaUltimas12: "1.234,56",
      variacao: "2,32",
      dataBaseAtualizacao: "15/03/2024",
    });
    expect(problemas).toEqual([]);
    expect(campos).toEqual({
      papel: "Rei",
      mediaUltimas12: "1234.56",
      variacao: "0.0232",
      dataBaseAtualizacao: "2024-03-15",
    });
  });

  it("data impossível vira problema, e não um valor gravado", () => {
    const { campos, problemas } = camposEscalaresDeCelulas({ dataBaseAtualizacao: "31/02/2024" });
    expect(campos.dataBaseAtualizacao).toBeUndefined();
    expect(problemas.map((problema) => problema.campo)).toContain("dataBaseAtualizacao");
  });
});

describe("documento de pessoa", () => {
  it("aceita CPF e CNPJ com ou sem máscara, como vieram", () => {
    expect(documentoValido("123.456.789-09")).toBe("123.456.789-09");
    expect(documentoValido("12345678909")).toBe("12345678909");
    expect(documentoValido("12.345.678/0001-90")).toBe("12.345.678/0001-90");
  });
  it("descarta o que não é documento: vazio, letras e só zeros", () => {
    for (const documento of ["", "abc", "00000000000"])
      expect(documentoValido(documento)).toBeUndefined();
  });
});

/** Os casos da regra "participante é sempre PF" (1.4.16), com o esperado. */
const CASOS_PARTICIPANTE_PJ: Array<[string, Record<string, string>, boolean]> = [
  ["sem tipo e sem documento", { participante: "Ana" }, false],
  ["CPF", { participante: "Ana", participanteCpf: "123.456.789-09" }, false],
  ["CNPJ sem CPF", { participante: "Ana", participanteCnpj: "12.345.678/0001-90" }, true],
  ["CNPJ só de zeros", { participante: "Ana", participanteCnpj: "00.000.000/0000-00" }, false],
  [
    "CNPJ e CPF sem tipo",
    { participante: "Ana", participanteCnpj: "12345678000190", participanteCpf: "12345678909" },
    false,
  ],
  ["tipo PJ escrito", { participante: "Ana", participanteTipoCadastro: "PJ Brasileira" }, true],
  [
    "tipo com acento e caixa",
    { participante: "Ana", participanteTipoCadastro: "PESSOA JURÍDICA ESTRANGEIRA" },
    true,
  ],
  [
    "tipo PF manda, mesmo com CNPJ",
    {
      participante: "Ana",
      participanteTipoCadastro: "PF Brasileira",
      participanteCnpj: "12345678000190",
    },
    false,
  ],
  [
    "tipo desconhecido cai no documento",
    { participante: "Ana", participanteTipoCadastro: "xyz", participanteCnpj: "12345678000190" },
    true,
  ],
  ["sem participante", { participanteTipoCadastro: "PJ Brasileira" }, false],
];

describe("participante pessoa jurídica", () => {
  for (const [nome, celulas, pj] of CASOS_PARTICIPANTE_PJ)
    it(nome, () => expect(participantePJDeCelulas(celulas)).toBe(pj));
});
