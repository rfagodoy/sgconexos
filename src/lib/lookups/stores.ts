import { createLookupStore } from "./store";
import { CONSIDERAR_FUNCAO_OPTIONS } from "./regras";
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
  tabela: "tipos_solicitacao",
  seed: [],
  actions: {
    listAll: listTiposSolicitacao,
    upsert: upsertTipoSolicitacao,
    delete: deleteTipoSolicitacao,
  },
});

export const situacoesPagamentoStore = createLookupStore({
  storageKey: "conexos:situacoes-pagamento:v1",
  tabela: "situacoes_pagamento",
  seed: [],
  actions: {
    listAll: listSituacoesPagamento,
    upsert: upsertSituacaoPagamento,
    delete: deleteSituacaoPagamento,
  },
});

export const origemDespesaStore = createLookupStore({
  storageKey: "conexos:origem-despesa:v1",
  tabela: "origem_despesa",
  seed: [],
  actions: { listAll: listOrigemDespesa, upsert: upsertOrigemDespesa, delete: deleteOrigemDespesa },
});

export const tiposObraStore = createLookupStore({
  storageKey: "conexos:tipos-obra:v1",
  tabela: "tipos_obra",
  seed: [],
  actions: { listAll: listTiposObra, upsert: upsertTipoObra, delete: deleteTipoObra },
});

// As regras de cada tabela (modo e tamanho do código, tamanho do nome, campos
// extras) moram em `regras.ts` desde a 1.4.31: a tela e o servidor as leem de lá.
export { CONSIDERAR_FUNCAO_OPTIONS };

export const funcoesStore = createLookupStore({
  storageKey: "conexos:funcoes:v1",
  tabela: "funcoes",
  seed: [],
  actions: { listAll: listFuncoes, upsert: upsertFuncao, delete: deleteFuncao },
});

export const paisesStore = createLookupStore({
  storageKey: "conexos:paises:v1",
  tabela: "paises",
  seed: [],
  actions: { listAll: listPaises, upsert: upsertPais, delete: deletePais },
});

export const moedasStore = createLookupStore({
  storageKey: "conexos:moedas:v1",
  tabela: "moedas",
  seed: [],
  actions: { listAll: listMoedas, upsert: upsertMoeda, delete: deleteMoeda },
});

export const indicesReajusteStore = createLookupStore({
  storageKey: "conexos:indices-reajuste:v1",
  tabela: "indices_reajuste",
  seed: [],
  actions: {
    listAll: listIndicesReajuste,
    upsert: upsertIndiceReajuste,
    delete: deleteIndiceReajuste,
  },
});

export const orcamentoStore = createLookupStore({
  storageKey: "conexos:orcamento:v1",
  tabela: "orcamento",
  seed: [],
  actions: { listAll: listOrcamento, upsert: upsertOrcamento, delete: deleteOrcamento },
});
