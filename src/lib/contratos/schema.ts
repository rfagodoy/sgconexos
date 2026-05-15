import { z } from "zod";

const dateString = z
  .string()
  .min(1, "Data obrigatória")
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");

const parte = z.object({
  pessoaId: z.string().min(1, "Selecione uma pessoa"),
  papel: z.enum(["CONTRATADA", "INTERVENIENTE", "CLIENTE"]),
});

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
  );

export type ContratoFormInput = z.input<typeof contratoSchema>;
export type ContratoFormOutput = z.output<typeof contratoSchema>;
