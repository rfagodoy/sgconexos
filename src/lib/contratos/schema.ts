import { z } from "zod";

const dateString = z
  .string()
  .min(1, "Data obrigatória")
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");

const parte = z.object({
  pessoaId: z.string().min(1, "Selecione uma pessoa"),
  papel: z.enum(["CONTRATADA", "INTERVENIENTE", "CONTRATANTE"]),
});

const percentual = z
  .number({ message: "Informe o percentual" })
  .min(0, "Mínimo 0%")
  .max(100, "Máximo 100%");

// Taxa de conversão e Deduções são de cada conexo desde a 1.3.0; a Venda
// bruta, desde a 1.4.6.
const financeiroVendaSchema = z.object({
  percentualSobreVenda: percentual,
  percentualSobreVendaParcial: percentual.optional(),
});

const financeiroServicosSchema = z.object({
  percentualSobreReexibicao: percentual,
  percentualSobreReexibicaoParcial: percentual.optional(),
});

export const contratoSchema = z
  .object({
    tipoContrato: z.enum(["VENDA", "SERVICOS_ARTISTICOS"]),
    // numeroContrato: obrigatoriedade gerenciada via refine condicional abaixo
    numeroContrato: z.string().trim().max(25, "Máximo 25 caracteres").optional().or(z.literal("")),
    instrumentoLicenciamento: z
      .string()
      .trim()
      .max(25, "Máximo 25 caracteres")
      .optional()
      .or(z.literal("")),
    numeroContratoSUseLicenciamento: z
      .string()
      .trim()
      .max(25, "Máximo 25 caracteres")
      .optional()
      .or(z.literal("")),
    numeroContratoSUse: z
      .string()
      .trim()
      .max(25, "Máximo 25 caracteres")
      .optional()
      .or(z.literal("")),
    partes: z.array(parte).min(1, "Inclua ao menos um envolvido"),
    inicioVigencia: dateString,
    terminoVigencia: dateString,
    indiceReajusteId: z.string().optional().or(z.literal("")),
    moedaId: z.string().min(1, "Moeda é obrigatória"),
    paisOrigemId: z.string().optional().or(z.literal("")),
    dataAssinatura: dateString,
    observacoes: z.string().max(2000, "Máximo 2000 caracteres").optional().or(z.literal("")),
    status: z.enum(["ATIVO", "INATIVO"]),
    financeiroVenda: financeiroVendaSchema.optional(),
    financeiroServicos: financeiroServicosSchema.optional(),
  })
  // numeroContrato obrigatório somente para Serviços Artísticos
  .refine(
    (dados) =>
      dados.tipoContrato !== "SERVICOS_ARTISTICOS" ||
      (!!dados.numeroContrato && dados.numeroContrato.trim() !== ""),
    {
      path: ["numeroContrato"],
      message: "Número do contrato é obrigatório",
    },
  )
  // Término não pode ser anterior ao início
  .refine((dados) => dados.terminoVigencia >= dados.inicioVigencia, {
    path: ["terminoVigencia"],
    message: "Término não pode ser anterior ao início",
  })
  // Serviços artísticos exige ao menos um Interveniente
  .refine(
    (dados) =>
      dados.tipoContrato !== "SERVICOS_ARTISTICOS" ||
      dados.partes.some((parteDoContrato) => parteDoContrato.papel === "INTERVENIENTE"),
    {
      path: ["partes"],
      message: "Para serviços artísticos, é obrigatório informar um Interveniente",
    },
  )
  // Venda exige bloco financeiro de venda
  .refine((dados) => dados.tipoContrato !== "VENDA" || !!dados.financeiroVenda, {
    path: ["financeiroVenda"],
    message: "Dados financeiros obrigatórios",
  })
  // Serviços artísticos exige bloco financeiro de serviços
  .refine((dados) => dados.tipoContrato !== "SERVICOS_ARTISTICOS" || !!dados.financeiroServicos, {
    path: ["financeiroServicos"],
    message: "Dados financeiros obrigatórios",
  })
  // instrumentoLicenciamento obrigatório para Venda
  .refine(
    (dados) =>
      dados.tipoContrato !== "VENDA" ||
      (!!dados.instrumentoLicenciamento && dados.instrumentoLicenciamento.trim() !== ""),
    {
      path: ["instrumentoLicenciamento"],
      message: "Instrumento de licenciamento é obrigatório para contratos do tipo Venda",
    },
  )
  // instrumentoLicenciamento exclusivo de Venda
  .refine(
    (dados) =>
      dados.tipoContrato === "VENDA" ||
      !dados.instrumentoLicenciamento ||
      dados.instrumentoLicenciamento === "",
    {
      path: ["instrumentoLicenciamento"],
      message: "Campo exclusivo para contratos do tipo Venda",
    },
  )
  // numeroContratoSUseLicenciamento exclusivo de Venda
  .refine(
    (dados) =>
      dados.tipoContrato === "VENDA" ||
      !dados.numeroContratoSUseLicenciamento ||
      dados.numeroContratoSUseLicenciamento === "",
    {
      path: ["numeroContratoSUseLicenciamento"],
      message: "Campo exclusivo para contratos do tipo Venda",
    },
  )
  // numeroContratoSUse exclusivo de Serviços Artísticos
  .refine(
    (dados) =>
      dados.tipoContrato === "SERVICOS_ARTISTICOS" ||
      !dados.numeroContratoSUse ||
      dados.numeroContratoSUse === "",
    {
      path: ["numeroContratoSUse"],
      message: "Campo exclusivo para contratos do tipo Serviços Artísticos",
    },
  );
