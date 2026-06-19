import {
  pgTable,
  text,
  boolean,
  doublePrecision,
  integer,
  jsonb,
  timestamp,
} from "drizzle-orm/pg-core";

// ─── UTILITÁRIO: colunas de auditoria de sistema ─────────────────────────────

const systemTimestamps = {
  criadoEm:     timestamp("criado_em",     { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
};

// ─── TABELAS DE LOOKUP ───────────────────────────────────────────────────────
//
// Todas as tabelas de lookup têm a mesma estrutura base:
// id, codigo, nome, status, extra (JSONB para campos opcionais), timestamps.
//

export const tiposSolicitacao = pgTable("tipos_solicitacao", {
  id:     text("id").primaryKey(),
  codigo: text("codigo").notNull(),
  nome:   text("nome").notNull(),
  status: text("status").notNull().default("ATIVO"),
  extra:  jsonb("extra").$type<Record<string, string>>(),
  ...systemTimestamps,
});

export const situacoesPagamento = pgTable("situacoes_pagamento", {
  id:     text("id").primaryKey(),
  codigo: text("codigo").notNull(),
  nome:   text("nome").notNull(),
  status: text("status").notNull().default("ATIVO"),
  extra:  jsonb("extra").$type<Record<string, string>>(),
  ...systemTimestamps,
});

export const origemDespesa = pgTable("origem_despesa", {
  id:     text("id").primaryKey(),
  codigo: text("codigo").notNull(),
  nome:   text("nome").notNull(),
  status: text("status").notNull().default("ATIVO"),
  extra:  jsonb("extra").$type<Record<string, string>>(),
  ...systemTimestamps,
});

export const tiposObra = pgTable("tipos_obra", {
  id:     text("id").primaryKey(),
  codigo: text("codigo").notNull(),
  nome:   text("nome").notNull(),
  status: text("status").notNull().default("ATIVO"),
  extra:  jsonb("extra").$type<Record<string, string>>(),
  ...systemTimestamps,
});

// campo extra: considera ("ELENCO_ARTISTICO" | "DIRECAO_CRIACAO")
export const funcoes = pgTable("funcoes", {
  id:     text("id").primaryKey(),
  codigo: text("codigo").notNull(),
  nome:   text("nome").notNull(),
  status: text("status").notNull().default("ATIVO"),
  extra:  jsonb("extra").$type<Record<string, string>>(),
  ...systemTimestamps,
});

export const paises = pgTable("paises", {
  id:     text("id").primaryKey(),
  codigo: text("codigo").notNull(),
  nome:   text("nome").notNull(),
  status: text("status").notNull().default("ATIVO"),
  extra:  jsonb("extra").$type<Record<string, string>>(),
  ...systemTimestamps,
});

export const moedas = pgTable("moedas", {
  id:     text("id").primaryKey(),
  codigo: text("codigo").notNull(),
  nome:   text("nome").notNull(),
  status: text("status").notNull().default("ATIVO"),
  extra:  jsonb("extra").$type<Record<string, string>>(),
  ...systemTimestamps,
});

export const indicesReajuste = pgTable("indices_reajuste", {
  id:     text("id").primaryKey(),
  codigo: text("codigo").notNull(),
  nome:   text("nome").notNull(),
  status: text("status").notNull().default("ATIVO"),
  extra:  jsonb("extra").$type<Record<string, string>>(),
  ...systemTimestamps,
});

export const orcamento = pgTable("orcamento", {
  id:     text("id").primaryKey(),
  codigo: text("codigo").notNull(),
  nome:   text("nome").notNull(),
  status: text("status").notNull().default("ATIVO"),
  extra:  jsonb("extra").$type<Record<string, string>>(),
  ...systemTimestamps,
});

// ─── PESSOAS ─────────────────────────────────────────────────────────────────

export const pessoas = pgTable("pessoas", {
  id:                   text("id").primaryKey(),
  tipoCadastro:         text("tipo_cadastro").notNull(), // PF_BRASILEIRA | PF_ESTRANGEIRA | PJ_BRASILEIRA | PJ_ESTRANGEIRA
  nome:                 text("nome").notNull(),
  numeroIdentificacao:  text("numero_identificacao"),    // estrangeiros
  cnpj:                 text("cnpj"),                    // PJ brasileira
  cpf:                  text("cpf"),                     // PF brasileira
  dataNascimento:       text("data_nascimento"),         // YYYY-MM-DD
  participanteFalecido: text("participante_falecido"),
  codigoSap:            text("codigo_sap").notNull(),
  email:                text("email").notNull(),
  telefonesCelular:     text("telefones_celular").array().notNull().default([]),
  telefonesFixo:        text("telefones_fixo").array().notNull().default([]),
  status:               text("status").notNull().default("ATIVO"),
  ...systemTimestamps,
});

// ─── CONTRATOS ───────────────────────────────────────────────────────────────

export const contratos = pgTable("contratos", {
  id:             text("id").primaryKey(),
  tipoContrato:   text("tipo_contrato").notNull(), // VENDA | SERVICOS_ARTISTICOS
  numeroContrato: text("numero_contrato").notNull(),

  // Campos exclusivos de contratos de Venda
  instrumentoLicenciamento:          text("instrumento_licenciamento"),
  numeroContratoSUseLicenciamento:   text("numero_contrato_suse_licenciamento"),

  // Campo exclusivo de contratos de Serviços Artísticos
  numeroContratoSUse: text("numero_contrato_suse"),

  inicioVigencia:  text("inicio_vigencia").notNull(),
  terminoVigencia: text("termino_vigencia").notNull(),
  dataAssinatura:  text("data_assinatura").notNull(),
  observacoes:     text("observacoes"),
  status:          text("status").notNull().default("ATIVO"),

  // Chaves estrangeiras para lookups
  indiceReajusteId: text("indice_reajuste_id").references(() => indicesReajuste.id),
  moedaId:          text("moeda_id").notNull().references(() => moedas.id),
  paisOrigemId:     text("pais_origem_id").references(() => paises.id),

  // Financeiro – Venda
  vendaBruta:                   doublePrecision("venda_bruta"),
  taxaConversao:                doublePrecision("taxa_conversao"),
  deducoes:                     doublePrecision("deducoes"),
  valorBrutoContrato:           doublePrecision("valor_bruto_contrato"),
  valorLiquidoRepasse:          doublePrecision("valor_liquido_repasse"),
  percentualSobreVenda:         doublePrecision("percentual_sobre_venda"),
  percentualSobreVendaParcial:  doublePrecision("percentual_sobre_venda_parcial"),

  // Financeiro – Serviços Artísticos
  percentualSobreReexibicao:         doublePrecision("percentual_sobre_reexibicao"),
  percentualSobreReexibicaoParcial:  doublePrecision("percentual_sobre_reexibicao_parcial"),

  ...systemTimestamps,
});

// Partes do contrato (relação N:N entre contratos e pessoas com papel)
export const contratoPartes = pgTable("contrato_partes", {
  id:          text("id").primaryKey(),
  contratoId:  text("contrato_id").notNull().references(() => contratos.id, { onDelete: "cascade" }),
  pessoaId:    text("pessoa_id").notNull().references(() => pessoas.id),
  papel:       text("papel").notNull(), // CONTRATADA | INTERVENIENTE | CONTRATANTE
});

// ─── PRODUTOS ────────────────────────────────────────────────────────────────

export const produtos = pgTable("produtos", {
  id:                  text("id").primaryKey(),
  tipoObraId:          text("tipo_obra_id").notNull().references(() => tiposObra.id),
  titulo:              text("titulo").notNull(),
  numeroCapitulos:     integer("numero_capitulos").notNull(),
  dataInicioGravacao:  text("data_inicio_gravacao").notNull(),
  dataFimGravacao:     text("data_fim_gravacao").notNull(),
  dataInicioExibicao:  text("data_inicio_exibicao").notNull(),
  dataFimExibicao:     text("data_fim_exibicao").notNull(),
  totalPagoElenco:     doublePrecision("total_pago_elenco"),
  status:              text("status").notNull().default("RASCUNHO"),
  ...systemTimestamps,
});

// Elenco do produto (sub-registros)
export const elencoItems = pgTable("elenco_items", {
  id:          text("id").primaryKey(),
  produtoId:   text("produto_id").notNull().references(() => produtos.id, { onDelete: "cascade" }),
  contratoId:  text("contrato_id").notNull().references(() => contratos.id),
  pessoaId:    text("pessoa_id").notNull().references(() => pessoas.id),
  funcaoId:    text("funcao_id").notNull().references(() => funcoes.id),
  papel:       text("papel").notNull(),
  fotos:       text("fotos").array().notNull().default([]),
});

// Licenciamentos do produto (sub-registros)
export const licenciamentos = pgTable("licenciamentos", {
  id:           text("id").primaryKey(),
  produtoId:    text("produto_id").notNull().references(() => produtos.id, { onDelete: "cascade" }),
  contratoId:   text("contrato_id").references(() => contratos.id),
  orcamentoId:  text("orcamento_id").references(() => orcamento.id),
  ordem:        text("ordem"),
  dataBase:     text("data_base"),
  observacoes:  text("observacoes"),
});

// Reexibições do produto (sub-registros)
export const reexibicoes = pgTable("reexibicoes", {
  id:                   text("id").primaryKey(),
  produtoId:            text("produto_id").notNull().references(() => produtos.id, { onDelete: "cascade" }),
  data:                 text("data").notNull(),
  orcamentoId:          text("orcamento_id").references(() => orcamento.id),
  ordem:                text("ordem"),
  dataBase:             text("data_base"),
  capitulosReexibidos:  integer("capitulos_reexibidos"),
  canal:                text("canal"),
  horario:              text("horario"),
  observacoes:          text("observacoes"),
});

// ─── CONEXOS ─────────────────────────────────────────────────────────────────

export const conexos = pgTable("conexos", {
  id:             text("id").primaryKey(),
  produtoId:      text("produto_id").notNull().references(() => produtos.id),
  contratoId:     text("contrato_id").references(() => contratos.id),
  elencoItemId:   text("elenco_item_id").references(() => elencoItems.id),
  pessoaId:       text("pessoa_id").references(() => pessoas.id),
  funcaoId:       text("funcao_id").references(() => funcoes.id),
  papel:          text("papel"),
  origem:         text("origem").notNull(), // VENDA | REEXIBICAO | IMPORTACAO
  licenciamentoId: text("licenciamento_id").references(() => licenciamentos.id),
  reexibicaoId:   text("reexibicao_id").references(() => reexibicoes.id),
  criadoEm:       timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),

  // Bloqueio / complementação
  bloqueado:          boolean("bloqueado").default(false),
  complementoDeId:    text("complemento_de_id"), // referência circular → sem FK declarada aqui
  motivoComplemento:  text("motivo_complemento"),

  // Snapshot do produto no momento da geração
  dataInicioGravacao: text("data_inicio_gravacao"),

  // Campos operacionais (editáveis pelo usuário)
  orcamentoId:          text("orcamento_id").references(() => orcamento.id),
  origemDespesaId:      text("origem_despesa_id").references(() => origemDespesa.id),
  tipoSolicitacaoId:    text("tipo_solicitacao_id").references(() => tiposSolicitacao.id),
  situacaoPagamentoId:  text("situacao_pagamento_id").references(() => situacoesPagamento.id),
  indiceReajusteId:     text("indice_reajuste_id").references(() => indicesReajuste.id),
  empresaContratadaId:  text("empresa_contratada_id").references(() => pessoas.id),
  cnpjCpf:              text("cnpj_cpf"),
  numeroAP:             text("numero_ap"),
  dataSolicitacao:      text("data_solicitacao"),
  dataBaseAtualizacao:  text("data_base_atualizacao"),
  observacoes:          text("observacoes"),
  formaParticipacao:    text("forma_participacao"),
  ordem:                text("ordem"),
  baseCalculoTipo:      text("base_calculo_tipo"),

  // Campos financeiros
  baseCalculo:                       doublePrecision("base_calculo"),
  mediaCriacaoDirecao:               doublePrecision("media_criacao_direcao"),
  percSobreVenda:                    doublePrecision("perc_sobre_venda"),
  percSobreReexibicao:               doublePrecision("perc_sobre_reexibicao"),
  percSobreReexibicaoParcial:        doublePrecision("perc_sobre_reexibicao_parcial"),
  percCalculado:                     doublePrecision("perc_calculado"),
  mediaUltimas12:                    doublePrecision("media_ultimas_12"),
  valorRetribuicaoMensal:            doublePrecision("valor_retribuicao_mensal"),
  totalPagoAplicacao:                doublePrecision("total_pago_aplicacao"),
  totalPagoAplicacaoElenco:          doublePrecision("total_pago_aplicacao_elenco"),
  totalPagarReexibicao:              doublePrecision("total_pagar_reexibicao"),
  totalPagarVenda:                   doublePrecision("total_pagar_venda"),
  valorPagarReexibicaoDirCriacao:    doublePrecision("valor_pagar_reexibicao_dir_criacao"),
  valorPagarReexibicaoElenco:        doublePrecision("valor_pagar_reexibicao_elenco"),
  valorPagarVendaDirCriacao:         doublePrecision("valor_pagar_venda_dir_criacao"),
  valorPagarVendaElenco:             doublePrecision("valor_pagar_venda_elenco"),
  valorPago:                         doublePrecision("valor_pago"),
  valorAtualizadoReexibicao:         doublePrecision("valor_atualizado_reexibicao"),
  valorAtualizadoReexibicaoMesCorrente: doublePrecision("valor_atualizado_reexibicao_mes_corrente"),
  valorAtualizadoVenda:              doublePrecision("valor_atualizado_venda"),
  valorVariacaoReexibicao:           doublePrecision("valor_variacao_reexibicao"),
  valorVariacaoVenda:                doublePrecision("valor_variacao_venda"),
  variacao:                          doublePrecision("variacao"),
  dcBruto:                           doublePrecision("dc_bruto"),
  dcAbertoAte:                       text("dc_aberto_ate"),
  dcAberto:                          doublePrecision("dc_aberto"),
  dcPagos:                           doublePrecision("dc_pagos"),

  // Campos customizados (criados pelo usuário via "Manutenção de colunas")
  customFields: jsonb("custom_fields").$type<Record<string, unknown>>().default({}),
});

// ─── AUDITORIA DE CONEXOS ─────────────────────────────────────────────────────

export const conexosAudit = pgTable("conexos_audit", {
  id:           text("id").primaryKey(),
  produtoId:    text("produto_id").notNull(),
  origem:       text("origem").notNull(), // VENDA | REEXIBICAO | IMPORTACAO
  quantidade:   integer("quantidade").notNull(),
  detalhes:     text("detalhes"),
  criadoEm:     timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  usuario:      text("usuario"),
  usuarioNome:  text("usuario_nome"),
  tipo:         text("tipo"), // GERACAO | IMPORTACAO | COMPLEMENTO | ATUALIZACAO
  arquivoNome:  text("arquivo_nome"),
  erros:        integer("erros"),
  avisos:       integer("avisos"),
});

// ─── PROCESSOS BPMN ──────────────────────────────────────────────────────────

export const processos = pgTable("processos", {
  id:          text("id").primaryKey(),
  nome:        text("nome").notNull(),
  descricao:   text("descricao"),
  bpmnXml:     text("bpmn_xml").notNull(),
  formSchema:  jsonb("form_schema").$type<Record<string, unknown>>().default({}),
  status:      text("status").notNull().default("RASCUNHO"), // RASCUNHO | ATIVO | INATIVO
  ...systemTimestamps,
});

export type DbProcesso       = typeof processos.$inferSelect;
export type DbProcessoInsert = typeof processos.$inferInsert;

// ─── ADMINISTRAÇÃO: PERFIS E USUÁRIOS ────────────────────────────────────────

export const accessProfiles = pgTable("access_profiles", {
  id:          text("id").primaryKey(),
  name:        text("name").notNull(),
  description: text("description").notNull().default(""),
  permissions: jsonb("permissions").notNull().$type<string[]>().default([]),
  isSystem:    boolean("is_system").notNull().default(false),
  createdAt:   timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:   timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const managedUsers = pgTable("managed_users", {
  id:                 text("id").primaryKey(),
  name:               text("name").notNull(),
  email:              text("email").notNull(),
  login:              text("login").notNull().unique(),
  passwordHash:       text("password_hash").notNull(),
  profileId:          text("profile_id").notNull(),
  active:             boolean("active").notNull().default(true),
  adSync:             boolean("ad_sync").notNull().default(false),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  createdAt:          timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:          timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type DbAccessProfile = typeof accessProfiles.$inferSelect;
export type DbManagedUser   = typeof managedUsers.$inferSelect;

// ─── PREFERÊNCIAS DO USUÁRIO ─────────────────────────────────────────────────
//
// Armazena configurações de personalização por usuário (ex.: ordem de colunas,
// visões salvas). Chave composta (user_id + key) garante unicidade.
//

import { uniqueIndex } from "drizzle-orm/pg-core";

// Tipo que representa qualquer valor JSON válido (serializable por definição)
type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [k: string]: JsonValue };

export const userPreferences = pgTable(
  "user_preferences",
  {
    id:        text("id").primaryKey(),          // "{userId}:{key}"
    userId:    text("user_id").notNull(),
    key:       text("key").notNull(),
    value:     jsonb("value").notNull().$type<JsonValue>(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("user_pref_user_key_idx").on(t.userId, t.key)],
);

export type DbUserPreference = typeof userPreferences.$inferSelect;

// ─── TIPOS INFERIDOS (usados pelas server functions) ─────────────────────────

export type DbPessoa              = typeof pessoas.$inferSelect;
export type DbPessoaInsert        = typeof pessoas.$inferInsert;
export type DbContrato            = typeof contratos.$inferSelect;
export type DbContratoInsert      = typeof contratos.$inferInsert;
export type DbContratoPartes      = typeof contratoPartes.$inferSelect;
export type DbProduto             = typeof produtos.$inferSelect;
export type DbProdutoInsert       = typeof produtos.$inferInsert;
export type DbElencoItem          = typeof elencoItems.$inferSelect;
export type DbLicenciamento       = typeof licenciamentos.$inferSelect;
export type DbReexibicao          = typeof reexibicoes.$inferSelect;
export type DbConexo              = typeof conexos.$inferSelect;
export type DbConexoInsert        = typeof conexos.$inferInsert;
export type DbConexoAudit         = typeof conexosAudit.$inferSelect;
export type DbLookupItem          = typeof tiposSolicitacao.$inferSelect;
