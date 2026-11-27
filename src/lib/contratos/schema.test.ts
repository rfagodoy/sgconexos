import { describe, expect, it } from "vitest";
import { planificarContrato, validarContrato, type ContratoEntrada } from "./schema";

/** Contrato de serviços artísticos como a carga deixou: sem vigência e sem interveniente. */
const legadoSA: ContratoEntrada = {
  tipoContrato: "SERVICOS_ARTISTICOS",
  numeroContrato: "SA-0001",
  partes: [{ pessoaId: "p-1", papel: "CONTRATADA" }],
  inicioVigencia: "",
  terminoVigencia: "",
  dataAssinatura: "",
  moedaId: "m-brl",
  status: "ATIVO",
  financeiroServicos: { percentualSobreReexibicao: 10 },
};

const vendaNova: ContratoEntrada = {
  tipoContrato: "VENDA",
  numeroContrato: "",
  instrumentoLicenciamento: "  LIC-1  ",
  partes: [{ pessoaId: "p-2", papel: "CONTRATANTE" }],
  inicioVigencia: "2026-01-01",
  terminoVigencia: "2026-12-31",
  dataAssinatura: "2026-01-01",
  moedaId: "m-usd",
  status: "ATIVO",
  financeiroVenda: { percentualSobreVenda: 20 },
};

const campos = (falhas: { campo: string }[]) => falhas.map((falha) => falha.campo).sort();

describe("validarContrato — legado (só o que muda)", () => {
  it("contrato sem vigência editado só nas observações é aceito", () => {
    const antes = planificarContrato(legadoSA);
    const { falhas } = validarContrato(antes, { ...legadoSA, observacoes: "nova nota" });
    expect(falhas).toEqual([]);
  });

  it("as partes em outra ordem não contam como alteração", () => {
    const comDuas: ContratoEntrada = {
      ...legadoSA,
      partes: [
        { pessoaId: "p-1", papel: "CONTRATADA" },
        { pessoaId: "p-9", papel: "CONTRATANTE" },
      ],
    };
    const antes = planificarContrato(comDuas);
    const { falhas } = validarContrato(antes, {
      ...comDuas,
      partes: [...comDuas.partes].reverse(),
      observacoes: "x",
    });
    expect(falhas).toEqual([]);
  });

  it("mexer na vigência do legado exige data válida", () => {
    const antes = planificarContrato(legadoSA);
    const { falhas } = validarContrato(antes, { ...legadoSA, inicioVigencia: "2026-02-30" });
    expect(campos(falhas)).toEqual(["inicioVigencia"]);
  });

  it("preencher só o início não esbarra no término vazio", () => {
    const antes = planificarContrato(legadoSA);
    const { falhas } = validarContrato(antes, { ...legadoSA, inicioVigencia: "2026-01-01" });
    expect(falhas).toEqual([]);
  });

  it("mexer nas partes do SA sem interveniente roda a regra do interveniente", () => {
    const antes = planificarContrato(legadoSA);
    const { falhas } = validarContrato(antes, {
      ...legadoSA,
      partes: [...legadoSA.partes, { pessoaId: "p-3", papel: "CONTRATANTE" }],
    });
    expect(falhas.map((falha) => falha.mensagem)).toContain(
      "Para serviços artísticos, é obrigatório informar um Interveniente",
    );
  });
});

describe("validarContrato — inclusão (tudo)", () => {
  it("venda completa passa, com o número igual ao instrumento aparado", () => {
    const { falhas, contrato } = validarContrato(null, vendaNova);
    expect(falhas).toEqual([]);
    expect(contrato.instrumentoLicenciamento).toBe("LIC-1");
    expect(contrato.numeroContrato).toBe("LIC-1");
  });

  it("recusa término antes do início, percentual fora de 0..100 e observação longa", () => {
    const { falhas } = validarContrato(null, {
      ...vendaNova,
      terminoVigencia: "2025-12-31",
      financeiroVenda: { percentualSobreVenda: 150 },
      observacoes: "x".repeat(2001),
    });
    expect(campos(falhas)).toEqual([
      "financeiroVenda.percentualSobreVenda",
      "observacoes",
      "terminoVigencia",
    ]);
  });

  it("venda com interveniente, índice e sUse de SA é recusada", () => {
    const { falhas } = validarContrato(null, {
      ...vendaNova,
      partes: [...vendaNova.partes, { pessoaId: "p-4", papel: "INTERVENIENTE" }],
      indiceReajusteId: "ipca",
      numeroContratoSUse: "123",
    });
    expect(campos(falhas)).toEqual(["indiceReajusteId", "numeroContratoSUse", "partes"]);
  });

  it("venda sem instrumento e sem financeiro é recusada", () => {
    const { falhas } = validarContrato(null, {
      ...vendaNova,
      instrumentoLicenciamento: "",
      financeiroVenda: undefined,
    });
    expect(campos(falhas)).toEqual([
      "financeiroVenda.percentualSobreVenda",
      "instrumentoLicenciamento",
    ]);
  });

  it("SA sem interveniente, sem número e com a mesma pessoa duas vezes no mesmo papel", () => {
    const { falhas } = validarContrato(null, {
      ...legadoSA,
      numeroContrato: " ",
      inicioVigencia: "2026-01-01",
      terminoVigencia: "2026-02-01",
      dataAssinatura: "2026-01-01",
      partes: [
        { pessoaId: "p-1", papel: "CONTRATADA" },
        { pessoaId: "p-1", papel: "CONTRATADA" },
      ],
    });
    expect(falhas.map((falha) => falha.campo).sort()).toEqual([
      "numeroContrato",
      "partes",
      "partes",
    ]);
  });

  it("sem partes é recusado", () => {
    const { falhas } = validarContrato(null, { ...vendaNova, partes: [] });
    expect(campos(falhas)).toEqual(["partes"]);
  });

  it("número com mais de 25 caracteres é recusado", () => {
    const { falhas } = validarContrato(null, {
      ...vendaNova,
      instrumentoLicenciamento: "x".repeat(26),
    });
    expect(campos(falhas)).toEqual(["instrumentoLicenciamento"]);
  });
});

describe("validarContrato — percentual vazio no legado (1.4.31)", () => {
  // Contrato da carga com `percentual_sobre_reexibicao` NULL: o formulário
  // abre o campo vazio e manda `NaN` (`toNum("")`) ao salvar.
  const semPercentual: ContratoEntrada = { ...legadoSA, financeiroServicos: undefined };
  const doFormulario = (entrada: ContratoEntrada, percentual: number): ContratoEntrada => ({
    ...entrada,
    financeiroServicos: { percentualSobreReexibicao: percentual },
  });

  it("vazio que continua vazio (NaN do formulário) não conta como alteração", () => {
    const antes = planificarContrato(semPercentual);
    const { falhas, contrato } = validarContrato(
      antes,
      doFormulario({ ...semPercentual, observacoes: "nova nota" }, Number.NaN),
    );
    expect(falhas).toEqual([]);
    expect(contrato.percentualSobreReexibicao).toBeNull();
  });

  it("o mesmo vale para o % sobre venda vazio", () => {
    const vendaSemPercentual: ContratoEntrada = { ...vendaNova, financeiroVenda: undefined };
    const antes = planificarContrato(vendaSemPercentual);
    const { falhas } = validarContrato(antes, {
      ...vendaSemPercentual,
      observacoes: "x",
      financeiroVenda: { percentualSobreVenda: Number.NaN },
    });
    expect(falhas).toEqual([]);
  });

  it("apagar um percentual que existia é recusado", () => {
    const antes = planificarContrato(legadoSA);
    const { falhas } = validarContrato(antes, doFormulario(legadoSA, Number.NaN));
    expect(campos(falhas)).toEqual(["financeiroServicos.percentualSobreReexibicao"]);
  });

  it("na inclusão, o vazio (NaN) é recusado", () => {
    const { falhas } = validarContrato(null, {
      ...vendaNova,
      financeiroVenda: { percentualSobreVenda: Number.NaN },
    });
    expect(campos(falhas)).toEqual(["financeiroVenda.percentualSobreVenda"]);
  });
});
