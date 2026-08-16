import { useEffect, useSyncExternalStore } from "react";
import { setPreference } from "@/lib/preferences/store";
import { usePreferenciaPersistida } from "@/lib/preferences/persistido";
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
  /** Rótulo apresentado ao usuário (não afeta regras). */
  label?: string;
  /** Tamanho máximo de caracteres — só pode AUMENTAR em relação ao default. */
  maxLength?: number;
  /** Visibilidade. (A tela mantém um mapa próprio de visibleCols por compat.) */
  visible?: boolean;
}

/** Coluna criada pelo usuário. */
export interface CustomColumn {
  id: string; // id estável, gerado uma vez (não renomeia)
  technicalName: string; // nome técnico do campo (estável)
  label: string; // rótulo exibido
  type: CampoTipo;
  maxLength?: number; // aplicável a texto/numero/valor
  entidade: EntidadeVinculada;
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
}

/**
 * Chave da configuração de colunas. Mora no BANCO por usuário (via
 * `preferences/persistido`): ficava em localStorage, que é isolado por ORIGEM,
 * então a coluna personalizada criada abrindo o sistema por `localhost` não
 * existia ao abrir pelo IP da rede. Ver `useSincronizarColumnsConfig`.
 */
const STORAGE_KEY = "conexos:columns-config:v1";

const VAZIO: ColumnsConfigState = { overrides: {}, custom: [] };

const listeners = new Set<() => void>();
// Nasce vazio: o conteúdo chega do banco em `useSincronizarColumnsConfig`, que
// roda quando as preferências do usuário terminam de carregar.
let state: ColumnsConfigState = VAZIO;

function persist() {
  void setPreference(STORAGE_KEY, state);
}

/**
 * Liga este store às preferências do usuário. Deve ser chamado UMA vez, na tela
 * que usa a configuração de colunas (a de Conexos) — sem isso o store fica
 * vazio, porque não há mais leitura de `localStorage` no carregamento do módulo.
 */
export function useSincronizarColumnsConfig() {
  const [doBanco] = usePreferenciaPersistida<ColumnsConfigState>(STORAGE_KEY, VAZIO);
  useEffect(() => {
    // Identidade igual = foi este store que acabou de gravar; reaplicar
    // dispararia um emit em laço.
    if (doBanco === state) return;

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
    state = {
      overrides: migrarChavesUnificadas(doBanco.overrides ?? {}),
      custom: Array.isArray(doBanco.custom) ? doBanco.custom : [],
    };

    emit();
  }, [doBanco]);
}

function emit() {
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useColumnsConfig(): ColumnsConfigState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => ({ overrides: {}, custom: [] }),
  );
}

export function getColumnsConfigSnapshot(): ColumnsConfigState {
  return state;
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
  persist();
  emit();
}

export function addCustomColumn(
  data: Omit<CustomColumn, "id" | "native" | "createdAt"> & { id?: string },
  user?: { username?: string; displayName?: string },
): CustomColumn {
  const id = data.id ?? `cc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const col: CustomColumn = {
    ...data,
    id,
    native: false,
    createdAt: new Date().toISOString(),
    createdBy: user?.displayName ?? user?.username,
    visible: data.visible ?? true,
  };
  state = { ...state, custom: [...state.custom, col] };
  persist();
  emit();
  return col;
}

export function updateCustomColumn(
  id: string,
  patch: Partial<Pick<CustomColumn, "label" | "visible" | "maxLength" | "entidade" | "opcoes">>,
  user?: { username?: string; displayName?: string },
) {
  state = {
    ...state,
    custom: state.custom.map((c) => {
      if (c.id !== id) return c;
      // Tipo e nome técnico são imutáveis (regra 6).
      // maxLength só pode aumentar.
      let nextMax = c.maxLength;
      if (patch.maxLength != null) {
        nextMax = Math.max(c.maxLength ?? 0, patch.maxLength);
      }
      return {
        ...c,
        ...patch,
        maxLength: nextMax,
        updatedAt: new Date().toISOString(),
        updatedBy: user?.displayName ?? user?.username,
      };
    }),
  };
  persist();
  emit();
}

export function removeCustomColumn(id: string) {
  state = { ...state, custom: state.custom.filter((c) => c.id !== id) };
  persist();
  emit();
}

/** Util para a UI: rótulo efetivo (override > default). */
export function effectiveLabel(id: string, fallback: string, overrides = state.overrides): string {
  const ov = overrides[id]?.label?.trim();
  return ov && ov.length > 0 ? ov : fallback;
}

/** Util para a UI: visibilidade efetiva. */
export function effectiveVisible(
  id: string,
  fallback = true,
  overrides = state.overrides,
): boolean {
  const v = overrides[id]?.visible;
  return v == null ? fallback : v;
}

/**
 * Mapeia o tipo "de negócio" do campo configurável para o ColumnType da
 * data-table genérica.
 */
export function tipoToColumnType(t: CampoTipo): "text" | "number" | "money" | "date" | "enum" {
  switch (t) {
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
export function defaultMaxLengthForType(t: CampoTipo): number | undefined {
  switch (t) {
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
