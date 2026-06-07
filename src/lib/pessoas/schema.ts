import { z } from "zod";
import { cnpjStrip, cnpjIsValid } from "./cnpj";
import { isValidCPF, isValidCelular, isValidFixo } from "./validators";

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

// ── campos exclusivos de Pessoa Física ───────────────────────────────────────
const pfFields = {
  dataNascimento: z
    .string()
    .optional()
    .refine(
      (v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v),
      "Data de nascimento inválida",
    )
    .refine((v) => {
      if (!v) return true;
      const d = new Date(v + "T00:00:00");
      return d <= new Date();
    }, "Data de nascimento não pode ser futura"),
  participanteFalecido: z
    .string()
    .trim()
    .max(50, "Máximo 50 caracteres")
    .optional(),
};
// ─────────────────────────────────────────────────────────────────────────────

export const pessoaSchema = z.discriminatedUnion("tipoCadastro", [
  // ── Pessoa Física Brasileira ──────────────────────────────────────────────
  z.object({
    tipoCadastro: z.literal("PF_BRASILEIRA"),
    cpf: z
      .string()
      .min(1, "CPF é obrigatório")
      .refine(isValidCPF, "CPF inválido"),
    ...pfFields,
    ...baseFields,
  }),

  // ── Pessoa Jurídica Brasileira ────────────────────────────────────────────
  z.object({
    tipoCadastro: z.literal("PJ_BRASILEIRA"),
    cnpj: z
      .string()
      .min(1, "CNPJ é obrigatório")
      .transform((v) => cnpjStrip(v))
      .refine((v) => v.length === 14, "CNPJ deve ter 14 caracteres")
      .refine((v) => cnpjIsValid(v), "CNPJ inválido"),
    ...baseFields,
  }),

  // ── Pessoa Física Estrangeira ─────────────────────────────────────────────
  z.object({
    tipoCadastro: z.literal("PF_ESTRANGEIRA"),
    numeroIdentificacao: z
      .string()
      .trim()
      .min(1, "Número de identificação é obrigatório")
      .max(15, "Máximo 15 caracteres"),
    ...pfFields,
    ...baseFields,
  }),

  // ── Pessoa Jurídica Estrangeira ───────────────────────────────────────────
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