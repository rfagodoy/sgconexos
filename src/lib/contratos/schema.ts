import { z } from "zod";
import { moedasStore } from "@/lib/lookups/stores";

const dateString = z
  .string()
  .min(1, "Data obrigatória")
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");

const parte = z.object({
  pessoaId: z.string().min(1, "Selecione uma pessoa"),
  papel: z.enum(["CONTRATADA", "INTERVENIENTE", "CLIENTE"]),
});

// Valor monetário: até 10 dígitos inteiros, 2 decimais
const valorMonetario = z
  .number({ message: "Informe um valor" })
  .nonnegative("Valor não pode ser negativo")
  .max(9_999_999_999.99, "Valor excede o limite");

// Taxa: até 10 dígitos, 4 decimais
const taxa = z
  .number({ message: "Informe a taxa" })
  .nonnegative("Taxa não pode ser negativa")
  .max(999_999.9999, "Taxa excede o limite");

// Percentual: até 3 dígitos inteiros, 2 decimais (0 a 100)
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
    numeroContrato: z
      .string()
      .trim()
      .min(1, "Número do contrato é obrigatório")
      .max(25, "Máximo 25 caracteres"),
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
  .refine((d) => d.terminoVigencia >= d.inicioVigencia, {
    path: ["terminoVigencia"],
    message: "Término não pode ser anterior ao início",
  })
  .refine(
    (d) =>
      d.tipoContrato !== "SERVICOS_ARTISTICOS" ||
      d.partes.some((p) => p.papel === "INTERVENIENTE"),
    {
      path: ["partes"],
      message: "Para serviços artísticos, é obrigatório informar um Interveniente",
    },
  )
  // Regras financeiras: Venda exige bloco de venda
  .refine(
    (d) => d.tipoContrato !== "VENDA" || !!d.financeiroVenda,
    { path: ["financeiroVenda"], message: "Dados financeiros obrigatórios" },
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
  // Serviços artísticos exige bloco de serviços
  .refine(
    (d) => d.tipoContrato !== "SERVICOS_ARTISTICOS" || !!d.financeiroServicos,
    { path: ["financeiroServicos"], message: "Dados financeiros obrigatórios" },
  );

export type ContratoFormInput = z.input<typeof contratoSchema>;
export type ContratoFormOutput = z.output<typeof contratoSchema>;
