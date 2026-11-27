/**
 * Entradas da edição de cadastros pela grade de Conexos (1.1.7): os esquemas
 * de validação e a lista de campos de pessoa editáveis.
 *
 * Arquivo PURO de propósito (só `zod`). O `.validator(...)` de um server
 * function roda no nível do módulo, e o módulo vai também para o navegador: se
 * os esquemas morassem junto com a lógica, que importa o driver do banco, o
 * navegador tentaria carregar `node:crypto` e a tela de Conexos não abriria.
 */
import { z } from "zod";

export const CAMPOS_PESSOA_EDITAVEIS = [
  "tipoCadastro",
  "cnpj",
  "cpf",
  "numeroIdentificacao",
  "codigoSap",
  "email",
  "dataNascimento",
  "participanteFalecido",
  "telefonesCelular",
  "telefonesFixo",
] as const;
export type CampoPessoaEditavel = (typeof CAMPOS_PESSOA_EDITAVEIS)[number];

export const editarCampoPessoaSchema = z.object({
  conexoId: z.string().min(1),
  alvo: z.enum(["participante", "contratada"]),
  campo: z.enum(CAMPOS_PESSOA_EDITAVEIS),
  valor: z.string().max(4000),
});

/**
 * Corrigir o NOME do participante no cadastro (1.4.1). Pela célula
 * "Participante", escolher outra pessoa troca o participante do conexo; a
 * correção do nome é uma ação à parte, com confirmação.
 */
/** De qual coluna vem a correção do nome (Contratado: 1.4.13). */
const alvoDoNome = z.enum(["participante", "contratada"]).default("participante");

export const corrigirNomeParticipanteSchema = z.object({
  conexoId: z.string().min(1),
  alvo: alvoDoNome,
  nome: z.string().trim().min(1, "Informe o nome.").max(400),
});

export const impactoNomeParticipanteSchema = z.object({
  conexoId: z.string().min(1),
  alvo: alvoDoNome,
});

/**
 * Trocar a parte do contrato pela célula. CONTRATADA não entra (1.4.31): a
 * contratada só muda pela troca no conexo, com motivo e histórico
 * (`troca-participante`), e a tela parou de mandar esse papel na 1.4.13 — mas
 * o servidor ainda o aceitava, e por aqui a contratada mudava no contrato
 * inteiro, sem motivo.
 */
export const trocarParteSchema = z.object({
  conexoId: z.string().min(1).max(150),
  papel: z.enum(["CONTRATANTE", "INTERVENIENTE"]),
  pessoaId: z.string().min(1).max(150).nullable(),
});

export const alterarTipoSchema = z.object({
  conexoId: z.string().min(1),
  lado: z.enum(["sa", "venda"]),
  tipo: z.enum(["VENDA", "SERVICOS_ARTISTICOS"]),
});
