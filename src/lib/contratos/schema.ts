import { z } from "zod";
import { moedasStore } from "@/lib/lookups/stores";

const dateString = z
  .string()
  .min(1, "Data obrigatória")
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");

const parte = z.object({
  pessoaId: z.string().min(1, "Selecione uma pessoa"),
  papel: z.enum(["CONTRATADA", "INTERVENIENTE", "CONTRATANTE"]),
});

const valorMonetario = z
  .number({ message: "Informe um valor" })
  .nonnegative("Valor não pode ser negativo")
  .max(9_999_999_999.99, "Valor excede o limite");

const taxa = z
  .number({ message: "Informe a taxa" })
  .nonnegative("Taxa não pode ser negativa")
  .max(999_999.9999, "Taxa excede o limite");

const percentual = z
  .number({ message: "Informe o percentual" })
  .min(0, "Mínimo 0%")
  .max(100, "Máximo 100%");

const financeiroVendaSchema = z.object({
  vendaBruta: valorMonetario,
  taxaConversao: taxa,
  deducoes: valorMonetario,
  valorBrutoContrato: z.number(),
  valorLiquidoRepasse: z.number(),
  percentualSobreVenda: percentual,
  percentualSobreVendaParcial: percentual.optional(),
});

const financeiroServicosSchema = z.object({
  percentualSobreReexibicao: percentual,
  percentualSobreReexibicaoParcial: percentual.optional(),
});

function isBRLMoeda(moedaId: string): boolean {
  const m = moedasStore.list().find((x) => x.id === moedaId);
  return m?.codigo === "BRL";
}

export const contratoSchema = z
  .object({
    tipoContrato: z.enum(["VENDA", "SERVICOS_ARTISTICOS"]),
    // numeroContrato: obrigatoriedade gerenciada via refine condicional abaixo
    numeroContrato: z
      .string()
      .trim()
      .max(25, "Máximo 25 caracteres")
      .optional()
      .or(z.literal("")),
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
    observacoes: z
      .string()
      .max(2000, "Máximo 2000 caracteres")
      .optional()
      .or(z.literal("")),
    status: z.enum(["ATIVO", "INATIVO"]),
    financeiroVenda: financeiroVendaSchema.optional(),
    financeiroServicos: financeiroServicosSchema.optional(),
  })
  // numeroContrato obrigatório somente para Serviços Artísticos
  .refine(
    (d) =>
      d.tipoContrato !== "SERVICOS_ARTISTICOS" ||
      (!!d.numeroContrato && d.numeroContrato.trim() !== ""),
    {
      path: ["numeroContrato"],
      message: "Número do contrato é obrigatório",
    },
  )
  // Término não pode ser anterior ao início
  .refine((d) => d.terminoVigencia >= d.inicioVigencia, {
    path: ["terminoVigencia"],
    message: "Término não pode ser anterior ao início",
  })
  // Serviços artísticos exige ao menos um Interveniente
  .refine(
    (d) =>
      d.tipoContrato !== "SERVICOS_ARTISTICOS" ||
      d.partes.some((p) => p.papel === "INTERVENIENTE"),
    {
      path: ["partes"],
      message: "Para serviços artísticos, é obrigatório informar um Interveniente",
    },
  )
  // Venda exige bloco financeiro de venda
  .refine(
    (d) => d.tipoContrato !== "VENDA" || !!d.financeiroVenda,
    {
      path: ["financeiroVenda"],
      message: "Dados financeiros obrigatórios",
    },
  )
  // Taxa de conversão obrigatória > 0 quando moeda != BRL
  .refine(
    (d) =>
      d.tipoContrato !== "VENDA" ||
      isBRLMoeda(d.moedaId) ||
      (d.financeiroVenda?.taxaConversao ?? 0) > 0,
    {
      path: ["financeiroVenda", "taxaConversao"],
      message: "Taxa de conversão é obrigatória para moeda diferente de BRL",
    },
  )
  // Serviços artísticos exige bloco financeiro de serviços
  .refine(
    (d) => d.tipoContrato !== "SERVICOS_ARTISTICOS" || !!d.financeiroServicos,
    {
      path: ["financeiroServicos"],
      message: "Dados financeiros obrigatórios",
    },
  )
  // instrumentoLicenciamento obrigatório para Venda
  .refine(
    (d) =>
      d.tipoContrato !== "VENDA" ||
      (!!d.instrumentoLicenciamento && d.instrumentoLicenciamento.trim() !== ""),
    {
      path: ["instrumentoLicenciamento"],
      message: "Instrumento de licenciamento é obrigatório para contratos do tipo Venda",
    },
  )
  // instrumentoLicenciamento exclusivo de Venda
  .refine(
    (d) =>
      d.tipoContrato === "VENDA" ||
      !d.instrumentoLicenciamento ||
      d.instrumentoLicenciamento === "",
    {
      path: ["instrumentoLicenciamento"],
      message: "Campo exclusivo para contratos do tipo Venda",
    },
  )
  // numeroContratoSUseLicenciamento exclusivo de Venda
  .refine(
    (d) =>
      d.tipoContrato === "VENDA" ||
      !d.numeroContratoSUseLicenciamento ||
      d.numeroContratoSUseLicenciamento === "",
    {
      path: ["numeroContratoSUseLicenciamento"],
      message: "Campo exclusivo para contratos do tipo Venda",
    },
  )
  // numeroContratoSUse exclusivo de Serviços Artísticos
  .refine(
    (d) =>
      d.tipoContrato === "SERVICOS_ARTISTICOS" ||
      !d.numeroContratoSUse ||
      d.numeroContratoSUse === "",
    {
      path: ["numeroContratoSUse"],
      message: "Campo exclusivo para contratos do tipo Serviços Artísticos",
    },
  );

export type ContratoFormInput = z.input<typeof contratoSchema>;
export type ContratoFormOutput = z.output<typeof contratoSchema>;