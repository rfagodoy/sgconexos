/**
 * Troca do participante de um conexo (1.3.0): os motivos e os esquemas de
 * validação.
 *
 * Arquivo PURO de propósito (só `zod`), pelo mesmo motivo de
 * `edicao-cadastros-entradas.ts`: o `.validator(...)` roda no nível do módulo,
 * e o módulo vai também para o navegador.
 */
import { z } from "zod";
import type { BulkColumn } from "@/db/client";

/**
 * Colunas da troca para bulk copy (importação). `id` e `criado_em` são do
 * banco. Moram aqui, e não em `troca-participante.ts`, porque a importação de
 * atualização também chega ao navegador — e lá a sessão não pode ser importada.
 */
export const COLS_TROCA: BulkColumn[] = [
  { name: "conexo_id", type: "nvarchar", nullable: false },
  { name: "pessoa_anterior_id", type: "nvarchar" },
  { name: "pessoa_nova_id", type: "nvarchar", nullable: false },
  { name: "motivo", type: "nvarchar", nullable: false },
  { name: "descricao", type: "nvarchar" },
  { name: "canal", type: "nvarchar", nullable: false },
  { name: "lote", type: "nvarchar" },
  { name: "import_id", type: "nvarchar" },
  { name: "usuario", type: "nvarchar", nullable: false },
  { name: "usuario_nome", type: "nvarchar" },
  { name: "alvo", type: "nvarchar", nullable: false },
];

/**
 * O que está sendo trocado no conexo. O Contratado e/ou favorecido (1.4.13)
 * segue as mesmas regras do Participante; o que muda é a coluna gravada.
 */
export const ALVOS_TROCA = ["PARTICIPANTE", "CONTRATADO"] as const;
export type AlvoTroca = (typeof ALVOS_TROCA)[number];

/** Como cada alvo é chamado na tela e nos registros. */
export const NOME_DO_ALVO: Record<AlvoTroca, string> = {
  PARTICIPANTE: "Participante",
  CONTRATADO: "Contratado e/ou favorecido",
};

/**
 * Por que o participante mudou. Decisão do Rafael (25/10/2026): só o motivo,
 * sem documento; "Outro" exige descrição. `IMPORTACAO` não aparece na tela —
 * é o motivo que a importação grava, com o nome do arquivo na descrição.
 */
export const MOTIVOS_TROCA = {
  CESSAO: "Cessão de direitos",
  HERANCA: "Herança / espólio",
  CORRECAO: "Correção (pessoa errada)",
  OUTRO: "Outro",
  IMPORTACAO: "Importação",
} as const;
export type MotivoTroca = keyof typeof MOTIVOS_TROCA;

/** Os motivos que a pessoa escolhe na tela, na ordem em que aparecem. */
export const MOTIVOS_DA_TELA = ["CESSAO", "HERANCA", "CORRECAO", "OUTRO"] as const;

/** Por onde a troca entrou — aparece no histórico. */
export const CANAIS_TROCA = {
  GRADE: "grade",
  IMPORTACAO: "importação",
  REGERACAO: "regeração dos conexos",
  REGRA: "regra da obra (conexo novo)",
} as const;
export type CanalTroca = keyof typeof CANAIS_TROCA;

/** Teto de conexos por troca: o bastante para uma obra inteira. */
export const MAX_CONEXOS_POR_TROCA = 20_000;

const conexoIds = z.array(z.string().min(1).max(150)).min(1).max(MAX_CONEXOS_POR_TROCA);

const alvo = z.enum(ALVOS_TROCA).default("PARTICIPANTE");

export const previaTrocaSchema = z.object({ conexoIds, alvo });

export const trocarParticipanteSchema = z
  .object({
    conexoIds,
    alvo,
    pessoaId: z.string().min(1).max(150),
    motivo: z.enum(MOTIVOS_DA_TELA),
    descricao: z.string().trim().max(500).optional(),
    /** Conexos com situação "Pago" ficam fora, salvo se marcado. */
    incluirPagos: z.boolean(),
    /** Conexos novos da obra, com a pessoa de antes, já nascem com a nova. */
    conexosFuturos: z.boolean(),
  })
  .refine((entrada) => entrada.motivo !== "OUTRO" || !!entrada.descricao, {
    path: ["descricao"],
    message: "Descreva o motivo.",
  });
export type EntradaTroca = z.infer<typeof trocarParticipanteSchema>;

export const historicoTrocaSchema = z.object({ conexoId: z.string().min(1).max(150), alvo });

export const encerrarRegraSchema = z.object({ regraId: z.string().min(1).max(60) });
