import { z } from "zod";
import { cnpjStrip, cnpjIsValid } from "./cnpj";
import { isValidCPF, isValidCelular, isValidFixo } from "./validators";

/**
 * Campos que podem ficar vazios (1.4.13): na inclusão de herdeiro, e na edição
 * de um cadastro em que já estão vazios. Preenchidos, valem as mesmas regras.
 */
export interface CamposOpcionais {
  codigoSap?: boolean;
  email?: boolean;
}

const baseFields = (opcionais: CamposOpcionais) => ({
  nome: z
    .string()
    .trim()
    .min(1, "Nome/Razão Social é obrigatório")
    .max(100, "Máximo 100 caracteres"),
  codigoSap: z
    .string()
    .trim()
    .refine((v) => !!opcionais.codigoSap || v.length > 0, "Código SAP é obrigatório")
    .refine((v) => v.length <= 10, "Máximo 10 caracteres")
    .refine((v) => v === "" || /^\d+$/.test(v), "Código SAP deve conter apenas números"),
  email: z
    .string()
    .trim()
    .refine((v) => !!opcionais.email || v.length > 0, "E-mail é obrigatório")
    .refine((v) => v.length <= 75, "Máximo 75 caracteres")
    .refine((v) => v === "" || v.includes("@"), "E-mail deve conter @"),
  telefonesCelular: z
    .array(z.string())
    .transform((arr) => arr.map((s) => s.trim()).filter(Boolean))
    .refine((arr) => arr.every(isValidCelular), "Celulares devem ter formato (XX) XXXXX-XXXX"),
  telefonesFixo: z
    .array(z.string())
    .transform((arr) => arr.map((s) => s.trim()).filter(Boolean))
    .refine((arr) => arr.every(isValidFixo), "Telefones fixos devem ter formato (XX) XXXX-XXXX"),
  status: z.enum(["ATIVO", "INATIVO"]),
});

// ── campos exclusivos de Pessoa Física ───────────────────────────────────────
const pfFields = {
  dataNascimento: z
    .string()
    .optional()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Data de nascimento inválida")
    .refine((v) => {
      if (!v) return true;
      const d = new Date(v + "T00:00:00");
      return d <= new Date();
    }, "Data de nascimento não pode ser futura"),
  participanteFalecido: z.string().trim().max(50, "Máximo 50 caracteres").optional(),
};
// ─────────────────────────────────────────────────────────────────────────────

export function criarPessoaSchema(opcionais: CamposOpcionais = {}) {
  const base = baseFields(opcionais);
  return z.discriminatedUnion("tipoCadastro", [
    // ── Pessoa Física Brasileira ──────────────────────────────────────────────
    z.object({
      tipoCadastro: z.literal("PF_BRASILEIRA"),
      cpf: z.string().min(1, "CPF é obrigatório").refine(isValidCPF, "CPF inválido"),
      ...pfFields,
      ...base,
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
      ...base,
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
      ...base,
    }),

    // ── Pessoa Jurídica Estrangeira ───────────────────────────────────────────
    z.object({
      tipoCadastro: z.literal("PJ_ESTRANGEIRA"),
      numeroIdentificacao: z
        .string()
        .trim()
        .min(1, "Número de identificação é obrigatório")
        .max(15, "Máximo 15 caracteres"),
      ...base,
    }),
  ]);
}

export const pessoaSchema = criarPessoaSchema();
