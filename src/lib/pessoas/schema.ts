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

/**
 * Teto dos telefones (1.4.31): até 10 de cada tipo, cada um com até 20
 * caracteres. A validação de formato conta só os dígitos, e sem teto um pedido
 * direto gravava um texto de qualquer tamanho com 11 dígitos no meio.
 */
export const MAX_TELEFONES = 10;
export const MAX_CARACTERES_TELEFONE = 20;

const listaDeTelefones = () =>
  z
    .array(
      z
        .string()
        .max(MAX_CARACTERES_TELEFONE, `Máximo ${MAX_CARACTERES_TELEFONE} caracteres por telefone`),
    )
    .max(MAX_TELEFONES, `Máximo ${MAX_TELEFONES} telefones`);

const baseFields = (opcionais: CamposOpcionais) => ({
  nome: z
    .string()
    .trim()
    .min(1, "Nome/Razão Social é obrigatório")
    .max(100, "Máximo 100 caracteres"),
  codigoSap: z
    .string()
    .trim()
    .refine((valor) => !!opcionais.codigoSap || valor.length > 0, "Código SAP é obrigatório")
    .refine((valor) => valor.length <= 10, "Máximo 10 caracteres")
    .refine(
      (valor) => valor === "" || /^\d+$/.test(valor),
      "Código SAP deve conter apenas números",
    ),
  email: z
    .string()
    .trim()
    .refine((valor) => !!opcionais.email || valor.length > 0, "E-mail é obrigatório")
    .refine((valor) => valor.length <= 75, "Máximo 75 caracteres")
    .refine((valor) => valor === "" || valor.includes("@"), "E-mail deve conter @"),
  telefonesCelular: listaDeTelefones()
    .transform((arr) => arr.map((texto) => texto.trim()).filter(Boolean))
    .refine((arr) => arr.every(isValidCelular), "Celulares devem ter formato (XX) XXXXX-XXXX"),
  telefonesFixo: listaDeTelefones()
    .transform((arr) => arr.map((texto) => texto.trim()).filter(Boolean))
    .refine((arr) => arr.every(isValidFixo), "Telefones fixos devem ter formato (XX) XXXX-XXXX"),
  status: z.enum(["ATIVO", "INATIVO"]),
});

// ── campos exclusivos de Pessoa Física ───────────────────────────────────────
const pfFields = {
  dataNascimento: z
    .string()
    .optional()
    .refine((valor) => !valor || /^\d{4}-\d{2}-\d{2}$/.test(valor), "Data de nascimento inválida")
    .refine((valor) => {
      if (!valor) return true;
      const data = new Date(valor + "T00:00:00");
      return data <= new Date();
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
      cpf: z
        .string()
        .min(1, "CPF é obrigatório")
        .max(14, "CPF inválido")
        .refine(isValidCPF, "CPF inválido"),
      ...pfFields,
      ...base,
    }),

    // ── Pessoa Jurídica Brasileira ────────────────────────────────────────────
    z.object({
      tipoCadastro: z.literal("PJ_BRASILEIRA"),
      cnpj: z
        .string()
        .min(1, "CNPJ é obrigatório")
        .max(18, "CNPJ inválido")
        .transform((valor) => cnpjStrip(valor))
        .refine((valor) => valor.length === 14, "CNPJ deve ter 14 caracteres")
        .refine((valor) => cnpjIsValid(valor), "CNPJ inválido"),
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
