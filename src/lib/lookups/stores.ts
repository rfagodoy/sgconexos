import { createLookupStore } from "./store";
import type { ExtraField } from "./types";
import {
  listTiposSolicitacao,
  upsertTipoSolicitacao,
  deleteTipoSolicitacao,
  listSituacoesPagamento,
  upsertSituacaoPagamento,
  deleteSituacaoPagamento,
  listOrigemDespesa,
  upsertOrigemDespesa,
  deleteOrigemDespesa,
  listTiposObra,
  upsertTipoObra,
  deleteTipoObra,
  listFuncoes,
  upsertFuncao,
  deleteFuncao,
  listPaises,
  upsertPais,
  deletePais,
  listMoedas,
  upsertMoeda,
  deleteMoeda,
  listIndicesReajuste,
  upsertIndiceReajuste,
  deleteIndiceReajuste,
  listOrcamento,
  upsertOrcamento,
  deleteOrcamento,
} from "./actions";

export const tiposSolicitacaoStore = createLookupStore({
  storageKey: "conexos:tipos-solicitacao:v1",
  seed: [],
  actions: {
    listAll: listTiposSolicitacao,
    upsert: upsertTipoSolicitacao,
    delete: deleteTipoSolicitacao,
  },
});

export const situacoesPagamentoStore = createLookupStore({
  storageKey: "conexos:situacoes-pagamento:v1",
  seed: [],
  actions: {
    listAll: listSituacoesPagamento,
    upsert: upsertSituacaoPagamento,
    delete: deleteSituacaoPagamento,
  },
});

export const origemDespesaStore = createLookupStore({
  storageKey: "conexos:origem-despesa:v1",
  seed: [],
  actions: { listAll: listOrigemDespesa, upsert: upsertOrigemDespesa, delete: deleteOrigemDespesa },
});

export const tiposObraStore = createLookupStore({
  storageKey: "conexos:tipos-obra:v1",
  seed: [],
  actions: { listAll: listTiposObra, upsert: upsertTipoObra, delete: deleteTipoObra },
});

export const CONSIDERAR_FUNCAO_OPTIONS = [
  { value: "ELENCO_ARTISTICO", label: "Elenco artístico" },
  { value: "DIRECAO_CRIACAO", label: "Direção/criação" },
  { value: "DIRECAO_CRIACAO_BASE_ELENCO", label: "Direção/criação – Base elenco" },
];

export const funcoesStore = createLookupStore({
  storageKey: "conexos:funcoes:v1",
  seed: [],
  actions: { listAll: listFuncoes, upsert: upsertFuncao, delete: deleteFuncao },
});

export const paisesStore = createLookupStore({
  storageKey: "conexos:paises:v1",
  codeMode: "manual",
  codeLength: 3,
  seed: [],
  actions: { listAll: listPaises, upsert: upsertPais, delete: deletePais },
});

export const moedasStore = createLookupStore({
  storageKey: "conexos:moedas:v1",
  codeMode: "manual",
  codeLength: 3,
  seed: [],
  actions: { listAll: listMoedas, upsert: upsertMoeda, delete: deleteMoeda },
});

export const indicesReajusteStore = createLookupStore({
  storageKey: "conexos:indices-reajuste:v1",
  codeMode: "manual",
  codeLength: 10,
  seed: [],
  actions: {
    listAll: listIndicesReajuste,
    upsert: upsertIndiceReajuste,
    delete: deleteIndiceReajuste,
  },
});

export const orcamentoStore = createLookupStore({
  storageKey: "conexos:orcamento:v1",
  codeMode: "auto",
  codeLength: 3,
  seed: [],
  actions: { listAll: listOrcamento, upsert: upsertOrcamento, delete: deleteOrcamento },
});

export const funcoesExtraFields: ExtraField[] = [
  {
    key: "considerar",
    label: "Considerar função",
    type: "select",
    required: true,
    options: CONSIDERAR_FUNCAO_OPTIONS,
  },
];
