import { z } from "zod";
import { isValidCPF, isValidCNPJ, isValidCelular, isValidFixo } from "./validators";

const baseFields = {
  nome: z
    .string()
    .trim()
    .min(1, "Nome/Razão Social é obrigatório")
    .max(100, "Máximo 100 caracteres"),
  codigoSap: z
    .string()
    .trim()
    .min(1, "Código SAP é obrigatório")
    .max(10, "Máximo 10 caracteres")
    .regex(/^\d+$/, "Código SAP deve conter apenas números"),
  email: z
    .string()
    .trim()
    .min(1, "E-mail é obrigatório")
    .max(75, "Máximo 75 caracteres")
    .refine((v) => v.includes("@"), "E-mail deve conter @"),
  telefonesCelular: z
    .array(z.string())
    .transform((arr) => arr.map((s) => s.trim()).filter(Boolean))
    .refine(
      (arr) => arr.every(isValidCelular),
      "Celulares devem ter formato (XX) XXXXX-XXXX",
    ),
  telefonesFixo: z
    .array(z.string())
    .transform((arr) => arr.map((s) => s.trim()).filter(Boolean))
    .refine(
      (arr) => arr.every(isValidFixo),
      "Telefones fixos devem ter formato (XX) XXXX-XXXX",
    ),
  status: z.enum(["ATIVO", "INATIVO"]),
};

export const pessoaSchema = z.discriminatedUnion("tipoCadastro", [
  z.object({
    tipoCadastro: z.literal("PF_BRASILEIRA"),
    cpf: z
      .string()
      .min(1, "CPF é obrigatório")
      .refine(isValidCPF, "CPF inválido"),
    ...baseFields,
  }),
  z.object({
    tipoCadastro: z.literal("PJ_BRASILEIRA"),
    cnpj: z
      .string()
      .min(1, "CNPJ é obrigatório")
      .refine(isValidCNPJ, "CNPJ inválido"),
    ...baseFields,
  }),
  z.object({
    tipoCadastro: z.literal("PF_ESTRANGEIRA"),
    numeroIdentificacao: z
      .string()
      .trim()
      .min(1, "Número de identificação é obrigatório")
      .max(15, "Máximo 15 caracteres"),
    ...baseFields,
  }),
  z.object({
    tipoCadastro: z.literal("PJ_ESTRANGEIRA"),
    numeroIdentificacao: z
      .string()
      .trim()
      .min(1, "Número de identificação é obrigatório")
      .max(15, "Máximo 15 caracteres"),
    ...baseFields,
  }),
]);

export type PessoaFormInput = z.input<typeof pessoaSchema>;
export type PessoaFormOutput = z.output<typeof pessoaSchema>;
