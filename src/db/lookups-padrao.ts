/**
 * Cadastros básicos que toda instalação precisa ter — a configuração de
 * negócio, não dado de demonstração.
 *
 * Existe como módulo separado porque DUAS coisas precisam exatamente destes
 * mesmos valores, e divergir entre elas seria invisível:
 *
 *   1. `seed.ts`            — popula a base de desenvolvimento;
 *   2. `seed-config.sql`    — o que a INSTALAÇÃO do cliente recebe, gerado
 *                             daqui por `scripts/gerar-seed-config.ts`.
 *
 * ⚠️ Ao mexer aqui, rode `npm run gen:seed-config` para regerar o SQL. O
 * `check:seed-config` denuncia se os dois saírem do lugar.
 *
 * O `extra.considerar` das FUNÇÕES não é rótulo: é o que separa elenco de
 * direção/criação no cálculo do RF007 (`calculados.ts`). Uma função cadastrada
 * sem essa marca produz valor errado **sem dar erro**.
 */

export type ItemLookup = {
  nome: string;
  /** Quando ausente, vira a posição com dois dígitos ("01", "02", …). */
  codigo?: string;
  extra?: Record<string, string>;
};

export type LookupPadrao = {
  /** Tabela física. */
  tabela: string;
  /** Prefixo dos ids, herdado de quando os lookups viviam no localStorage. */
  chave: string;
  itens: ItemLookup[];
};

export const LOOKUPS_PADRAO: LookupPadrao[] = [
  {
    tabela: "tipos_solicitacao",
    chave: "conexos:tipos-solicitacao:v1",
    itens: [{ nome: "PJ" }, { nome: "PF" }],
  },
  {
    tabela: "situacoes_pagamento",
    chave: "conexos:situacoes-pagamento:v1",
    itens: [
      { nome: "Aguardando liberação" },
      { nome: "Em aberto" },
      { nome: "Pago" },
      { nome: "Bloqueado – Aguardando conclusão de cessão de direitos" },
      { nome: "Bloqueado – Dados bancários desatualizados" },
      { nome: "Bloqueado – Empresa baixada na Receita Federal" },
      { nome: "Bloqueado – Empresa inapta/suspensa na Receita Federal" },
      { nome: "Bloqueado – Interveniente falecido – Inventário em andamento" },
    ],
  },
  {
    tabela: "origem_despesa",
    chave: "conexos:origem-despesa:v1",
    itens: [{ nome: "Venda" }, { nome: "Reexibição" }],
  },
  {
    tabela: "tipos_obra",
    chave: "conexos:tipos-obra:v1",
    itens: [{ nome: "Novela" }, { nome: "Série" }],
  },
  {
    tabela: "funcoes",
    chave: "conexos:funcoes:v1",
    itens: [
      { nome: "Ator", extra: { considerar: "ELENCO_ARTISTICO" } },
      { nome: "Atriz", extra: { considerar: "ELENCO_ARTISTICO" } },
      { nome: "Narrador", extra: { considerar: "ELENCO_ARTISTICO" } },
      { nome: "Narradora", extra: { considerar: "ELENCO_ARTISTICO" } },
      { nome: "Direção – Base elenco", extra: { considerar: "DIRECAO_CRIACAO_BASE_ELENCO" } },
      { nome: "Roteirista", extra: { considerar: "DIRECAO_CRIACAO" } },
      { nome: "Autor", extra: { considerar: "DIRECAO_CRIACAO" } },
      { nome: "Autora", extra: { considerar: "DIRECAO_CRIACAO" } },
    ],
  },
  {
    tabela: "paises",
    chave: "conexos:paises:v1",
    itens: [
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
  },
  {
    tabela: "moedas",
    chave: "conexos:moedas:v1",
    itens: [
      { codigo: "BRL", nome: "Real" },
      { codigo: "EUR", nome: "Euro" },
      { codigo: "GBP", nome: "Libra" },
      { codigo: "USD", nome: "Dólar Americano" },
    ],
  },
  {
    tabela: "indices_reajuste",
    chave: "conexos:indices-reajuste:v1",
    itens: [
      { codigo: "01", nome: "IPCA" },
      { codigo: "02", nome: "IGP-M" },
    ],
  },
  // `orcamento` não tem valor padrão: a lista nasce vazia de propósito, porque
  // depende do plano de contas do cliente.
];

/** Linhas prontas para inserir, com id e código resolvidos. */
export function linhasDoLookup(lookup: LookupPadrao) {
  return lookup.itens.map((it, i) => ({
    id: `${lookup.chave}-${i + 1}`,
    codigo: it.codigo ?? String(i + 1).padStart(2, "0"),
    nome: it.nome,
    status: "ATIVO",
    extra: it.extra ? JSON.stringify(it.extra) : null,
  }));
}
