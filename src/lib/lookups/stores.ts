import { createLookupStore } from "./store";
import type { ExtraField } from "./types";

export const tiposSolicitacaoStore = createLookupStore({
  storageKey: "conexos:tipos-solicitacao:v1",
  seed: [{ nome: "PJ" }, { nome: "PF" }],
});

export const situacoesPagamentoStore = createLookupStore({
  storageKey: "conexos:situacoes-pagamento:v1",
  seed: [
    { nome: "Aguardando liberação" },
    { nome: "Em aberto" },
    { nome: "Pago" },
    { nome: "Bloqueado – Aguardando conclusão de cessão de direitos" },
    { nome: "Bloqueado – Dados bancários desatualizados" },
    { nome: "Bloqueado – Empresa baixada na Receita Federal" },
    { nome: "Bloqueado – Empresa inapta/suspensa na Receita Federal" },
    { nome: "Bloqueado – Interveniente falecido – Inventário em andamento" },
  ],
});

export const origemDespesaStore = createLookupStore({
  storageKey: "conexos:origem-despesa:v1",
  seed: [{ nome: "Venda" }, { nome: "Reexibição" }],
});

export const tiposObraStore = createLookupStore({
  storageKey: "conexos:tipos-obra:v1",
  seed: [{ nome: "Novela" }, { nome: "Série" }],
});

export const CONSIDERAR_FUNCAO_OPTIONS = [
  { value: "ELENCO_ARTISTICO", label: "Elenco artístico" },
  { value: "DIRECAO_CRIACAO", label: "Direção/criação" },
];

export const funcoesStore = createLookupStore({
  storageKey: "conexos:funcoes:v1",
  seed: [
    { nome: "Ator", extra: { considerar: "ELENCO_ARTISTICO" } },
    { nome: "Atriz", extra: { considerar: "ELENCO_ARTISTICO" } },
    { nome: "Narrador", extra: { considerar: "ELENCO_ARTISTICO" } },
    { nome: "Narradora", extra: { considerar: "ELENCO_ARTISTICO" } },
    { nome: "Direção – Base elenco", extra: { considerar: "DIRECAO_CRIACAO" } },
    { nome: "Roteirista", extra: { considerar: "DIRECAO_CRIACAO" } },
    { nome: "Autor", extra: { considerar: "DIRECAO_CRIACAO" } },
    { nome: "Autora", extra: { considerar: "DIRECAO_CRIACAO" } },
  ],
});

// ===== Cadastros com código manual (texto, 3 caracteres) =====

export const paisesStore = createLookupStore({
  storageKey: "conexos:paises:v1",
  codeMode: "manual",
  codeLength: 3,
  seed: [
    { codigo: "BRA", nome: "Brasil" },
    { codigo: "USA", nome: "Estados Unidos" },
    { codigo: "GBR", nome: "Reino Unido" },
    { codigo: "PRT", nome: "Portugal" },
    { codigo: "ESP", nome: "Espanha" },
    { codigo: "FRA", nome: "França" },
    { codigo: "ITA", nome: "Itália" },
    { codigo: "DEU", nome: "Alemanha" },
    { codigo: "ARG", nome: "Argentina" },
    { codigo: "MEX", nome: "México" },
  ],
});

export const moedasStore = createLookupStore({
  storageKey: "conexos:moedas:v1",
  codeMode: "manual",
  codeLength: 3,
  seed: [
    { codigo: "BRL", nome: "Real" },
    { codigo: "EUR", nome: "Euro" },
    { codigo: "GBP", nome: "Libra" },
    { codigo: "USD", nome: "Dólar Americano" },
  ],
});

export const indicesReajusteStore = createLookupStore({
  storageKey: "conexos:indices-reajuste:v1",
  codeMode: "manual",
  codeLength: 3,
  seed: [
    { codigo: "01", nome: "IPCA" },
    { codigo: "02", nome: "IGP-M" },
  ],
});

export const orcamentoStore = createLookupStore({
  storageKey: "conexos:orcamento:v1",
  codeMode: "manual",
  codeLength: 3,
  seed: [],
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
