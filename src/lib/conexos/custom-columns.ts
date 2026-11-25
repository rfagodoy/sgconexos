import { useEffect, useSyncExternalStore } from "react";
import { setPreference } from "@/lib/preferences/store";
import { usePreferenciaPersistida } from "@/lib/preferences/persistido";
import { EVENTO_JANELA_COLUNAS } from "@/lib/eventos/protocolo";
import { migrarChavesUnificadas } from "./colunas-unificadas";

/**
 * Manutenção de colunas/campos configuráveis da tela de Conexos.
 *
 * Estratégia:
 * - As colunas NATIVAS continuam declaradas em `_app.conexos.tsx` (fonte da
 *   verdade técnica — tipos, accessors, totalizadores e fórmulas).
 * - Este módulo guarda apenas METADADOS editáveis sobre essas colunas
 *   (rótulo, visibilidade, tamanho máximo) + a lista de COLUNAS CUSTOMIZADAS
 *   criadas pelo usuário (que viram colunas extras na tabela e campos extras
 *   na ficha de manutenção).
 * - Todas as regras internas (fórmulas, validações, exportações) referenciam
 *   o `id` técnico — NUNCA o rótulo exibido. Renomear não quebra cálculo.
 */

export type CampoTipo =
  | "numero"
  | "data"
  | "hora"
  | "datahora"
  | "texto"
  | "valor"
  | "checkbox"
  | "lista";

export const CAMPO_TIPO_LABEL: Record<CampoTipo, string> = {
  numero: "Numérico",
  data: "Data",
  hora: "Hora",
  datahora: "Data/Hora",
  texto: "Texto",
  valor: "Valor",
  checkbox: "Check-box",
  lista: "Lista de opções",
};

/**
 * Entidades às quais uma coluna pode estar vinculada. Quando o campo não
 * pertence a um cadastro existente, usa-se "MANUTENCAO_CONEXOS" — esse campo
 * aparece apenas na tela de Manutenção de Conexos.
 */
export type EntidadeVinculada =
  | "MANUTENCAO_CONEXOS"
  | "CONTRATO"
  | "PRODUTO"
  | "PESSOA"
  | "ELENCO"
  | "LICENCIAMENTO"
  | "REEXIBICAO";

export const ENTIDADE_LABEL: Record<EntidadeVinculada, string> = {
  MANUTENCAO_CONEXOS: "Manutenção de Conexos",
  CONTRATO: "Contrato",
  PRODUTO: "Produto",
  PESSOA: "Pessoa / Participante",
  ELENCO: "Elenco artístico",
  LICENCIAMENTO: "Licenciamento (Venda)",
  REEXIBICAO: "Reexibição",
};

/** Override que o usuário pode aplicar a uma coluna NATIVA. */
export interface NativeOverride {
  /**
   * INERTE — não é mais lido. O rótulo virou de todos (`conexos_colunas_rotulo`,
   * migração 015) e vive em `ColumnsConfigState.rotulos`. Segue no tipo porque
   * as preferências antigas ainda o carregam.
   */
  label?: string;
  /** Tamanho máximo de caracteres — só pode AUMENTAR em relação ao default. */
  maxLength?: number;
  /**
   * INERTE para a grade: a visibilidade passou a ser da VISÃO. Só é lido uma
   * vez, para a configuração antiga do usuário virar a "Minha visão".
   */
  visible?: boolean;
}

/**
 * Coluna criada pelo usuário.
 *
 * ⚠️ A DEFINIÇÃO (nome técnico, tipo, rótulo, opções, tamanho) é SCHEMA
 * COMPARTILHADO e vive na tabela `conexos_colunas_usuario` — ver
 * `colunas-usuario-actions.ts` e `migrations/011`. Vinha de
 * `user_preferences`, o que deixava o significado do dado com uma pessoa
 * enquanto o dado (em `conexos.custom_fields`) era de todos.
 *
 * `visible` é o override ANTIGO por usuário e não decide mais nada na grade: a
 * visibilidade passou a ser da visão (ver `_app.conexos.tsx`).
 */
export interface CustomColumn {
  id: string; // id estável, gerado uma vez (não renomeia)
  technicalName: string; // nome técnico do campo (estável)
  label: string; // rótulo exibido
  type: CampoTipo;
  maxLength?: number; // aplicável a texto/numero/valor
  entidade: EntidadeVinculada;
  /** Resolvido por usuário a partir de `overrides`. Não vem da tabela. */
  visible: boolean;
  /** Opções quando type === "lista". */
  opcoes?: string[];
  /** Marca como criada pelo usuário (sempre true neste array). */
  native: false;
  createdAt: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ColumnsConfigState {
  overrides: Record<string, NativeOverride>;
  custom: CustomColumn[];
  /** Rótulo das colunas NATIVAS renomeadas — compartilhado, vem do servidor. */
  rotulos: Record<string, string>;
}

/**
 * Chave da configuração de colunas. Mora no BANCO por usuário (via
 * `preferences/persistido`): ficava em localStorage, que é isolado por ORIGEM,
 * então a coluna personalizada criada abrindo o sistema por `localhost` não
 * existia ao abrir pelo IP da rede. Ver `useSincronizarColumnsConfig`.
 */
const STORAGE_KEY = "conexos:columns-config:v1";

/** O que vai para a preferência: só o que é de cada pessoa. */
type Gravado = { overrides: Record<string, NativeOverride> };

const VAZIO: ColumnsConfigState = { overrides: {}, custom: [], rotulos: {} };
const VAZIO_GRAVADO: Gravado = { overrides: {} };

const listeners = new Set<() => void>();
// Nasce vazio: o conteúdo chega do banco em `useSincronizarColumnsConfig`, que
// roda quando as preferências do usuário terminam de carregar.
let state: ColumnsConfigState = VAZIO;

/**
 * Último objeto gravado na preferência. O efeito de sincronização compara a
 * IDENTIDADE com ele para reconhecer o eco da própria escrita e não reaplicá-la.
 */
let ultimoGravado: Gravado | null = null;

function persist() {
  ultimoGravado = { overrides: state.overrides };
  void setPreference(STORAGE_KEY, ultimoGravado);
}

/** Definições vindas da tabela (schema compartilhado). */
let definicoes: Array<Omit<CustomColumn, "visible">> = [];

/** Recarrega o schema compartilhado e reemite. */
export async function recarregarColunasUsuario(): Promise<void> {
  const { listarColunasUsuario } = await import("./colunas-usuario-actions");
  const lista = await listarColunasUsuario();
  definicoes = lista.map((coluna) => ({
    id: coluna.id,
    technicalName: coluna.technicalName,
    label: coluna.label,
    type: coluna.type as CampoTipo,
    maxLength: coluna.maxLength,
    entidade: coluna.entidade as EntidadeVinculada,
    opcoes: coluna.opcoes,
    native: false as const,
    createdAt: coluna.criadoEm,
    createdBy: coluna.criadoPor,
    updatedAt: coluna.atualizadoEm,
    updatedBy: coluna.atualizadoPor,
  }));
  aplicar();
}

/** Recarrega os rótulos compartilhados das colunas nativas e reemite. */
export async function recarregarRotulosColunas(): Promise<void> {
  const { listarRotulosColunas } = await import("./colunas-rotulo-actions");
  // O `await` fica FORA do literal: `{ ...state, rotulos: await x }` copia o
  // `state` ANTES de esperar, e a lista de colunas de usuário que chegasse
  // nesse meio-tempo seria sobrescrita pela antiga (vazia) — elas sumiam da
  // tela, uma vez sim, outra não.
  const rotulos = await listarRotulosColunas();
  state = { ...state, rotulos };
  emit();
}

/**
 * Junta o schema (compartilhado) com a visibilidade (de cada usuário).
 *
 * ⚠️ Tem de rodar a CADA mudança de `overrides`, não só quando o schema chega.
 * `CustomColumn.visible` é uma cópia resolvida; se ninguém a recalcula, o
 * interruptor da coluna de usuário não se move e a grade não obedece — e todas
 * as trocas represadas aparecem de uma vez na próxima vez que o schema recarrega
 * (ao salvar a edição de uma coluna, por exemplo). Era esse o defeito do
 * "salvei uma e apareceram todas".
 */
function aplicar() {
  state = {
    ...state,
    custom: definicoes.map((definicao) => ({
      ...definicao,
      visible: effectiveVisible(`${CF}${definicao.technicalName}`, true, state.overrides),
    })),
  };
  emit();
}

/** Prefixo das chaves de coluna de usuário na grade e nas preferências. */
const CF = "cf:";

/**
 * Liga este store às preferências do usuário E ao schema compartilhado. Deve ser
 * chamado UMA vez, na tela que usa a configuração de colunas (a de Conexos).
 */
export function useSincronizarColumnsConfig() {
  const [doBanco] = usePreferenciaPersistida<Gravado>(STORAGE_KEY, VAZIO_GRAVADO);

  // As definições e os rótulos vêm de tabelas, não da preferência. Uma vez por
  // montagem.
  useEffect(() => {
    void recarregarColunasUsuario();
    void recarregarRotulosColunas();
  }, []);

  // Ao vivo: alguém renomeou, criou ou removeu uma coluna — o servidor avisa
  // pelo canal de eventos e a grade relê sem precisar de F5.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reler = () => {
      void recarregarColunasUsuario();
      void recarregarRotulosColunas();
    };
    window.addEventListener(EVENTO_JANELA_COLUNAS, reler);
    return () => window.removeEventListener(EVENTO_JANELA_COLUNAS, reler);
  }, []);

  useEffect(() => {
    // Identidade igual = foi este store que acabou de gravar; reaplicar
    // dispararia um emit em laço.
    if (doBanco === ultimoGravado) return;

    // Rótulos renomeados, visibilidade e tamanho das colunas que viraram uma só
    // seguem indexados pelos ids antigos. Migra na entrada, que é o único ponto
    // por onde a configuração do banco vira estado — assim a grade e o
    // gerenciador de colunas enxergam a mesma coisa.
    //
    // Migra na LEITURA e não grava de volta. Gravar aqui parecia mais limpo
    // (limparia as chaves mortas do banco), mas esta função roda ANTES de a
    // carga autoritativa do banco terminar: o `setPreference` sairia com o
    // valor semeado pelo localStorage e poderia sobrescrever no banco uma
    // configuração mais nova — e `setPreference` engole o erro, então a perda
    // seria silenciosa. As chaves antigas ficam no banco, inertes, até a próxima
    // vez que o usuário mexer em colunas (aí o store grava o estado inteiro, já
    // migrado).
    //
    // `doBanco.custom` é IGNORADO: a lista de colunas passou a vir da tabela
    // (migration 011). O que sobrou da preferência é `overrides` — visibilidade
    // e tamanho, que continuam sendo de cada pessoa. O `label` que ainda estiver
    // lá é ignorado: o rótulo virou de todos (migration 015). Configurações
    // antigas seguem com o `custom` gravado, inerte, até a próxima escrita.
    state = { ...state, overrides: migrarChavesUnificadas(doBanco.overrides ?? {}) };
    aplicar();
  }, [doBanco]);
}

function emit() {
  for (const ouvinte of listeners) ouvinte();
}

function subscribe(ouvinte: () => void) {
  listeners.add(ouvinte);
  return () => listeners.delete(ouvinte);
}

export function useColumnsConfig(): ColumnsConfigState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => VAZIO,
  );
}

/** Atualiza override de uma coluna nativa (apenas campos permitidos). */
export function setNativeOverride(id: string, patch: NativeOverride, defaultMaxLength?: number) {
  const current = state.overrides[id] ?? {};
  const next: NativeOverride = { ...current, ...patch };

  // Regra: maxLength só pode aumentar a partir do default (ou do valor atual).
  if (patch.maxLength != null) {
    const minimum = Math.max(defaultMaxLength ?? 0, current.maxLength ?? defaultMaxLength ?? 0);
    if (patch.maxLength < minimum) next.maxLength = minimum;
  }

  state = { ...state, overrides: { ...state.overrides, [id]: next } };
  aplicar();
  persist();
}

/**
 * Renomeia uma coluna NATIVA para TODOS os usuários. Exige
 * `conexos.gerenciar_colunas` no servidor. Rótulo vazio volta ao padrão.
 */
export async function setRotuloNativo(id: string, rotulo: string | null): Promise<void> {
  const { definirRotuloColuna } = await import("./colunas-rotulo-actions");
  await definirRotuloColuna({ data: { colunaId: id, rotulo } });
  await recarregarRotulosColunas();
}

/**
 * Cria a coluna no SCHEMA — vale para todos os usuários.
 *
 * Exige `conexos.gerenciar_colunas` no servidor. O autor é lido da sessão lá;
 * o parâmetro `user` sumiu porque identidade vinda do cliente não é aceita.
 */
export async function addCustomColumn(
  data: Omit<CustomColumn, "id" | "native" | "createdAt" | "visible">,
): Promise<CustomColumn> {
  const { criarColunaUsuario } = await import("./colunas-usuario-actions");
  const criada = await criarColunaUsuario({
    data: {
      technicalName: data.technicalName,
      label: data.label,
      type: data.type,
      maxLength: data.maxLength ?? null,
      entidade: data.entidade,
      opcoes: data.opcoes ?? null,
    },
  });
  await recarregarColunasUsuario();
  return state.custom.find((coluna) => coluna.id === criada.id)!;
}

/**
 * Altera a coluna.
 *
 * `visible` é a única parte que NÃO vai ao servidor: é de cada usuário, e vira
 * override local — esconder uma coluna não pode escondê-la para os outros. Tipo
 * e nome técnico continuam imutáveis; `maxLength` só aumenta (imposto também no
 * servidor).
 */
export async function updateCustomColumn(
  id: string,
  patch: Partial<Pick<CustomColumn, "label" | "visible" | "maxLength" | "entidade" | "opcoes">>,
): Promise<void> {
  const { visible, ...compartilhado } = patch;

  if (visible !== undefined) {
    const col = state.custom.find((coluna) => coluna.id === id);
    if (col) setNativeOverride(`${CF}${col.technicalName}`, { visible });
  }

  if (Object.keys(compartilhado).length === 0) return;

  const { atualizarColunaUsuario } = await import("./colunas-usuario-actions");
  await atualizarColunaUsuario({
    data: {
      id,
      ...(compartilhado.label !== undefined ? { label: compartilhado.label } : {}),
      ...(compartilhado.maxLength !== undefined ? { maxLength: compartilhado.maxLength } : {}),
      ...(compartilhado.entidade !== undefined ? { entidade: compartilhado.entidade } : {}),
      ...(compartilhado.opcoes !== undefined ? { opcoes: compartilhado.opcoes ?? null } : {}),
    },
  });
  await recarregarColunasUsuario();
}

/**
 * Remove a definição. Devolve quantos conexos ficam com valor órfão, para a tela
 * poder avisar — o DADO não é apagado (ver `removerColunaUsuario`).
 */
export async function removeCustomColumn(id: string): Promise<{ conexosComValor: number }> {
  const { removerColunaUsuario } = await import("./colunas-usuario-actions");
  const resultado = await removerColunaUsuario({ data: { id } });
  await recarregarColunasUsuario();
  return { conexosComValor: resultado.conexosComValor ?? 0 };
}

/** Util para a UI: rótulo efetivo (renomeado para todos > padrão). */
export function effectiveLabel(id: string, fallback: string, rotulos = state.rotulos): string {
  const rotulo = rotulos[id]?.trim();
  return rotulo && rotulo.length > 0 ? rotulo : fallback;
}

/** Util para a UI: visibilidade efetiva. */
export function effectiveVisible(
  id: string,
  fallback = true,
  overrides = state.overrides,
): boolean {
  const visivel = overrides[id]?.visible;
  return visivel == null ? fallback : visivel;
}

/**
 * Mapeia o tipo "de negócio" do campo configurável para o ColumnType da
 * data-table genérica.
 */
export function tipoToColumnType(tipo: CampoTipo): "text" | "number" | "money" | "date" | "enum" {
  switch (tipo) {
    case "numero":
      return "number";
    case "valor":
      return "money";
    case "data":
    case "datahora":
      return "date";
    case "lista":
    case "checkbox":
      return "enum";
    case "hora":
    case "texto":
    default:
      return "text";
  }
}

/** Default razoável de maxLength por tipo, para colunas nativas/customizadas. */
export function defaultMaxLengthForType(tipo: CampoTipo): number | undefined {
  switch (tipo) {
    case "texto":
      return 255;
    case "numero":
    case "valor":
      return 18;
    case "hora":
      return 5;
    case "data":
      return 10;
    case "datahora":
      return 16;
    default:
      return undefined;
  }
}
