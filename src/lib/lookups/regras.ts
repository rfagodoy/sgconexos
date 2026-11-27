/**
 * Regras dos cadastros auxiliares (lookups), num lugar só (1.4.31) — puro,
 * serve à tela e ao servidor.
 *
 * Até a 1.4.30 a regra estava espalhada: o modo do código em `stores.ts`, o
 * tamanho do nome em cada rota, o "Considerar função" obrigatório só no
 * formulário. O servidor gravava o que viesse — uma chamada direta gravava
 * nome vazio, código repetido ou um `considerar` fora das três opções (que
 * decide o ramo elenco × direção do cálculo). Agora a tela e o servidor leem
 * as mesmas regras daqui.
 *
 * Como no resto da 1.4.31, na edição só o que MUDA é conferido: a carga trouxe
 * 3 índices, 3 moedas e 38 países com código VAZIO, e eles continuam editáveis
 * enquanto o código não for mexido.
 */
import { z } from "zod";
import { validarAlterados, type FalhaDeCampo } from "@/lib/validacao/alterados";
import type { ExtraField } from "./types";

export type TabelaLookup =
  | "tipos_solicitacao"
  | "situacoes_pagamento"
  | "origem_despesa"
  | "tipos_obra"
  | "funcoes"
  | "paises"
  | "moedas"
  | "indices_reajuste"
  | "orcamento";

export const CONSIDERAR_FUNCAO_OPTIONS = [
  { value: "ELENCO_ARTISTICO", label: "Elenco artístico" },
  { value: "DIRECAO_CRIACAO", label: "Direção/criação" },
  { value: "DIRECAO_CRIACAO_BASE_ELENCO", label: "Direção/criação – Base elenco" },
];

/** Tamanho máximo de um campo extra de texto (o `maxLength` do formulário). */
export const EXTRA_TEXTO_MAX = 50;

export interface RegraLookup {
  /** `auto`: o servidor numera (sequencial); `manual`: quem cadastra informa. */
  codeMode: "auto" | "manual";
  codeLength: number;
  nameMaxLength: number;
  /** Campos de `extra` aceitos — qualquer outra chave é recusada. */
  extraFields: ExtraField[];
}

const NOME_PADRAO = 50;

const auto2: RegraLookup = {
  codeMode: "auto",
  codeLength: 2,
  nameMaxLength: NOME_PADRAO,
  extraFields: [],
};

export const REGRAS_LOOKUP: Record<TabelaLookup, RegraLookup> = {
  tipos_solicitacao: auto2,
  situacoes_pagamento: { ...auto2, nameMaxLength: 100 },
  origem_despesa: auto2,
  tipos_obra: auto2,
  funcoes: {
    ...auto2,
    extraFields: [
      {
        key: "considerar",
        label: "Considerar função",
        type: "select",
        required: true,
        options: CONSIDERAR_FUNCAO_OPTIONS,
      },
    ],
  },
  paises: { codeMode: "manual", codeLength: 3, nameMaxLength: NOME_PADRAO, extraFields: [] },
  moedas: { codeMode: "manual", codeLength: 3, nameMaxLength: 30, extraFields: [] },
  indices_reajuste: {
    codeMode: "manual",
    codeLength: 10,
    nameMaxLength: NOME_PADRAO,
    extraFields: [],
  },
  orcamento: { codeMode: "auto", codeLength: 3, nameMaxLength: NOME_PADRAO, extraFields: [] },
};

/**
 * Quem usa cada lookup (as chaves estrangeiras da base, levantadas em
 * 26/11/2026). Serve para a recusa da exclusão dizer O QUE usa o registro, em
 * vez da frase genérica do erro 547. Tabela e coluna são constantes do código.
 */
export interface UsoDeCadastro {
  tabela: string;
  coluna: string;
  rotulo: string;
}

export const USOS_LOOKUP: Record<TabelaLookup, UsoDeCadastro[]> = {
  tipos_solicitacao: [{ tabela: "conexos", coluna: "tipo_solicitacao_id", rotulo: "conexos" }],
  situacoes_pagamento: [{ tabela: "conexos", coluna: "situacao_pagamento_id", rotulo: "conexos" }],
  origem_despesa: [{ tabela: "conexos", coluna: "origem_despesa_id", rotulo: "conexos" }],
  tipos_obra: [{ tabela: "produtos", coluna: "tipo_obra_id", rotulo: "produtos" }],
  funcoes: [
    { tabela: "conexos", coluna: "funcao_id", rotulo: "conexos" },
    { tabela: "elenco_items", coluna: "funcao_id", rotulo: "itens de elenco de contratos" },
  ],
  paises: [
    { tabela: "conexos", coluna: "territorio_exibicao_id", rotulo: "conexos" },
    { tabela: "contratos", coluna: "pais_origem_id", rotulo: "contratos" },
  ],
  moedas: [{ tabela: "contratos", coluna: "moeda_id", rotulo: "contratos" }],
  indices_reajuste: [
    { tabela: "conexos", coluna: "indice_reajuste_id", rotulo: "conexos" },
    { tabela: "contratos", coluna: "indice_reajuste_id", rotulo: "contratos" },
  ],
  orcamento: [
    { tabela: "conexos", coluna: "orcamento_id", rotulo: "conexos" },
    { tabela: "licenciamentos", coluna: "orcamento_id", rotulo: "licenciamentos" },
    { tabela: "reexibicoes", coluna: "orcamento_id", rotulo: "reexibições" },
  ],
};

/**
 * A frase da exclusão recusada por uso, ou `null` se nada usa o registro.
 * "em uso por 12 conexos e 3 contratos" — o mesmo rótulo somado (conexos que
 * usam o registro por mais de uma coluna entram somados).
 */
export function fraseEmUso(
  usos: ReadonlyArray<{ rotulo: string; quantidade: number }>,
): string | null {
  const somados = new Map<string, number>();
  for (const uso of usos) {
    if (uso.quantidade > 0)
      somados.set(uso.rotulo, (somados.get(uso.rotulo) ?? 0) + uso.quantidade);
  }
  if (!somados.size) return null;
  const partes = [...somados].map(
    ([rotulo, quantidade]) => `${quantidade.toLocaleString("pt-BR")} ${rotulo}`,
  );
  const lista =
    partes.length > 1
      ? `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`
      : partes[0];
  return (
    `Não é possível excluir: o registro está em uso por ${lista}. Nada foi alterado. ` +
    `Para tirá-lo das listas sem perder o histórico, inative-o.`
  );
}

/** Próximo código sequencial: maior código numérico + 1, com zeros à esquerda. */
export function proximoCodigo(codigos: ReadonlyArray<string>, codeLength: number): string {
  const maior = codigos.reduce((acc, codigo) => Math.max(acc, parseInt(codigo, 10) || 0), 0);
  return (maior + 1).toString().padStart(codeLength, "0");
}

/** Código como é gravado: sem espaços nas pontas, em maiúsculas. */
export function normalizarCodigo(codigo: string | null | undefined): string {
  return (codigo ?? "").trim().toUpperCase();
}

/** `extra` vazio ({} ou só valores vazios) vale como nenhum. */
function extraOuNulo(
  extra: Record<string, string> | null | undefined,
): Record<string, string> | null {
  if (!extra) return null;
  const cheio = Object.entries(extra).filter(([, valor]) => valor !== "" && valor != null);
  return cheio.length ? Object.fromEntries(cheio) : null;
}

export interface DadosLookup {
  codigo: string;
  nome: string;
  status: "ATIVO" | "INATIVO";
  extra: Record<string, string> | null;
}

function schemaDoExtra(regra: RegraLookup): z.ZodType {
  return z
    .record(z.string(), z.string())
    .nullable()
    .superRefine((extra, ctx) => {
      const chaves = new Set(regra.extraFields.map((campo) => campo.key));
      for (const chave of Object.keys(extra ?? {})) {
        if (!chaves.has(chave))
          ctx.addIssue({ code: "custom", message: `campo "${chave}" não existe neste cadastro` });
      }
      for (const campo of regra.extraFields) {
        const valor = (extra?.[campo.key] ?? "").trim();
        if (!valor) {
          if (campo.required)
            ctx.addIssue({ code: "custom", message: `${campo.label} é obrigatório` });
          continue;
        }
        if (campo.type === "select") {
          if (!campo.options?.some((opcao) => opcao.value === valor))
            ctx.addIssue({ code: "custom", message: `${campo.label}: opção inválida` });
        } else if (valor.length > EXTRA_TEXTO_MAX) {
          ctx.addIssue({
            code: "custom",
            message: `${campo.label}: máximo ${EXTRA_TEXTO_MAX} caracteres`,
          });
        }
      }
    })
    .transform((extra) => {
      const limpo = Object.fromEntries(
        Object.entries(extra ?? {}).map(([chave, valor]) => [chave, valor.trim()]),
      );
      return extraOuNulo(limpo);
    });
}

function shapeDoLookup(regra: RegraLookup) {
  return {
    nome: z
      .string()
      .trim()
      .min(1, "Campo obrigatório.")
      .max(regra.nameMaxLength, `Máximo ${regra.nameMaxLength} caracteres.`),
    // Só para código manual: o automático é do servidor (ver `actions.ts`).
    codigo: z
      .string()
      .transform(normalizarCodigo)
      .refine((codigo) => codigo.length > 0, "Campo obrigatório.")
      .refine(
        (codigo) => codigo.length <= regra.codeLength,
        `Máximo ${regra.codeLength} caracteres.`,
      ),
    status: z.enum(["ATIVO", "INATIVO"]),
    extra: schemaDoExtra(regra),
  };
}

/**
 * Confere uma gravação de lookup: tudo na inclusão (`antes` nulo), só o que
 * mudou na edição. O código manual é comparado já normalizado ("abc" igual a
 * "ABC" não é mudança); o automático não entra — quem chama o decide.
 */
export function validarLookup(
  tabela: TabelaLookup,
  antes: DadosLookup | null,
  novo: DadosLookup,
): { valores: DadosLookup; falhas: FalhaDeCampo[]; alterados: string[] } {
  const regra = REGRAS_LOOKUP[tabela];
  const shape: Partial<Record<keyof DadosLookup, z.ZodType>> = shapeDoLookup(regra);
  if (regra.codeMode === "auto") delete shape.codigo;
  const antesNormal = antes ? { ...antes, extra: extraOuNulo(antes.extra) } : null;
  const novoNormal: DadosLookup = {
    ...novo,
    extra: extraOuNulo(novo.extra),
    codigo:
      regra.codeMode === "manual" &&
      antes &&
      normalizarCodigo(novo.codigo) === normalizarCodigo(antes.codigo)
        ? antes.codigo
        : novo.codigo,
  };
  const { valores, falhas, alterados } = validarAlterados(shape, antesNormal, novoNormal);
  return { valores: valores as DadosLookup, falhas, alterados };
}

/** Rótulos dos campos para a frase da recusa. */
export const ROTULOS_LOOKUP: Record<string, string> = {
  codigo: "Código",
  nome: "Nome",
  status: "Status",
  extra: "Campos adicionais",
};
