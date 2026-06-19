CREATE TABLE "access_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conexos" (
	"id" text PRIMARY KEY NOT NULL,
	"produto_id" text NOT NULL,
	"contrato_id" text,
	"elenco_item_id" text,
	"pessoa_id" text,
	"funcao_id" text,
	"papel" text,
	"origem" text NOT NULL,
	"licenciamento_id" text,
	"reexibicao_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"bloqueado" boolean DEFAULT false,
	"complemento_de_id" text,
	"motivo_complemento" text,
	"data_inicio_gravacao" text,
	"orcamento_id" text,
	"origem_despesa_id" text,
	"tipo_solicitacao_id" text,
	"situacao_pagamento_id" text,
	"indice_reajuste_id" text,
	"empresa_contratada_id" text,
	"cnpj_cpf" text,
	"numero_ap" text,
	"data_solicitacao" text,
	"data_base_atualizacao" text,
	"observacoes" text,
	"forma_participacao" text,
	"ordem" text,
	"base_calculo_tipo" text,
	"base_calculo" double precision,
	"media_criacao_direcao" double precision,
	"perc_sobre_venda" double precision,
	"perc_sobre_reexibicao" double precision,
	"perc_sobre_reexibicao_parcial" double precision,
	"perc_calculado" double precision,
	"media_ultimas_12" double precision,
	"valor_retribuicao_mensal" double precision,
	"total_pago_aplicacao" double precision,
	"total_pago_aplicacao_elenco" double precision,
	"total_pagar_reexibicao" double precision,
	"total_pagar_venda" double precision,
	"valor_pagar_reexibicao_dir_criacao" double precision,
	"valor_pagar_reexibicao_elenco" double precision,
	"valor_pagar_venda_dir_criacao" double precision,
	"valor_pagar_venda_elenco" double precision,
	"valor_pago" double precision,
	"valor_atualizado_reexibicao" double precision,
	"valor_atualizado_reexibicao_mes_corrente" double precision,
	"valor_atualizado_venda" double precision,
	"valor_variacao_reexibicao" double precision,
	"valor_variacao_venda" double precision,
	"variacao" double precision,
	"dc_bruto" double precision,
	"dc_aberto_ate" text,
	"dc_aberto" double precision,
	"dc_pagos" double precision,
	"custom_fields" jsonb DEFAULT '{}'::jsonb
);
--> statement-breakpoint
CREATE TABLE "conexos_audit" (
	"id" text PRIMARY KEY NOT NULL,
	"produto_id" text NOT NULL,
	"origem" text NOT NULL,
	"quantidade" integer NOT NULL,
	"detalhes" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"usuario" text,
	"usuario_nome" text,
	"tipo" text,
	"arquivo_nome" text,
	"erros" integer,
	"avisos" integer
);
--> statement-breakpoint
CREATE TABLE "contrato_partes" (
	"id" text PRIMARY KEY NOT NULL,
	"contrato_id" text NOT NULL,
	"pessoa_id" text NOT NULL,
	"papel" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contratos" (
	"id" text PRIMARY KEY NOT NULL,
	"tipo_contrato" text NOT NULL,
	"numero_contrato" text NOT NULL,
	"instrumento_licenciamento" text,
	"numero_contrato_suse_licenciamento" text,
	"numero_contrato_suse" text,
	"inicio_vigencia" text NOT NULL,
	"termino_vigencia" text NOT NULL,
	"data_assinatura" text NOT NULL,
	"observacoes" text,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"indice_reajuste_id" text,
	"moeda_id" text NOT NULL,
	"pais_origem_id" text,
	"venda_bruta" double precision,
	"taxa_conversao" double precision,
	"deducoes" double precision,
	"valor_bruto_contrato" double precision,
	"valor_liquido_repasse" double precision,
	"percentual_sobre_venda" double precision,
	"percentual_sobre_venda_parcial" double precision,
	"percentual_sobre_reexibicao" double precision,
	"percentual_sobre_reexibicao_parcial" double precision,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "elenco_items" (
	"id" text PRIMARY KEY NOT NULL,
	"produto_id" text NOT NULL,
	"contrato_id" text NOT NULL,
	"pessoa_id" text NOT NULL,
	"funcao_id" text NOT NULL,
	"papel" text NOT NULL,
	"fotos" text[] DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "funcoes" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"extra" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "indices_reajuste" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"extra" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "licenciamentos" (
	"id" text PRIMARY KEY NOT NULL,
	"produto_id" text NOT NULL,
	"contrato_id" text,
	"orcamento_id" text,
	"ordem" text,
	"data_base" text,
	"observacoes" text
);
--> statement-breakpoint
CREATE TABLE "managed_users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"login" text NOT NULL,
	"password_hash" text NOT NULL,
	"profile_id" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"ad_sync" boolean DEFAULT false NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "managed_users_login_unique" UNIQUE("login")
);
--> statement-breakpoint
CREATE TABLE "moedas" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"extra" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orcamento" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"extra" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "origem_despesa" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"extra" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "paises" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"extra" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pessoas" (
	"id" text PRIMARY KEY NOT NULL,
	"tipo_cadastro" text NOT NULL,
	"nome" text NOT NULL,
	"numero_identificacao" text,
	"cnpj" text,
	"cpf" text,
	"data_nascimento" text,
	"participante_falecido" text,
	"codigo_sap" text NOT NULL,
	"email" text NOT NULL,
	"telefones_celular" text[] DEFAULT '{}' NOT NULL,
	"telefones_fixo" text[] DEFAULT '{}' NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "processos" (
	"id" text PRIMARY KEY NOT NULL,
	"nome" text NOT NULL,
	"descricao" text,
	"bpmn_xml" text NOT NULL,
	"form_schema" jsonb DEFAULT '{}'::jsonb,
	"status" text DEFAULT 'RASCUNHO' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "produtos" (
	"id" text PRIMARY KEY NOT NULL,
	"tipo_obra_id" text NOT NULL,
	"titulo" text NOT NULL,
	"numero_capitulos" integer NOT NULL,
	"data_inicio_gravacao" text NOT NULL,
	"data_fim_gravacao" text NOT NULL,
	"data_inicio_exibicao" text NOT NULL,
	"data_fim_exibicao" text NOT NULL,
	"total_pago_elenco" double precision,
	"status" text DEFAULT 'RASCUNHO' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reexibicoes" (
	"id" text PRIMARY KEY NOT NULL,
	"produto_id" text NOT NULL,
	"data" text NOT NULL,
	"orcamento_id" text,
	"ordem" text,
	"data_base" text,
	"capitulos_reexibidos" integer,
	"canal" text,
	"horario" text,
	"observacoes" text
);
--> statement-breakpoint
CREATE TABLE "situacoes_pagamento" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"extra" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tipos_obra" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"extra" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tipos_solicitacao" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"status" text DEFAULT 'ATIVO' NOT NULL,
	"extra" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_preferences" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_contrato_id_contratos_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contratos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_elenco_item_id_elenco_items_id_fk" FOREIGN KEY ("elenco_item_id") REFERENCES "public"."elenco_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_pessoa_id_pessoas_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_funcao_id_funcoes_id_fk" FOREIGN KEY ("funcao_id") REFERENCES "public"."funcoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_licenciamento_id_licenciamentos_id_fk" FOREIGN KEY ("licenciamento_id") REFERENCES "public"."licenciamentos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_reexibicao_id_reexibicoes_id_fk" FOREIGN KEY ("reexibicao_id") REFERENCES "public"."reexibicoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_orcamento_id_orcamento_id_fk" FOREIGN KEY ("orcamento_id") REFERENCES "public"."orcamento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_origem_despesa_id_origem_despesa_id_fk" FOREIGN KEY ("origem_despesa_id") REFERENCES "public"."origem_despesa"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_tipo_solicitacao_id_tipos_solicitacao_id_fk" FOREIGN KEY ("tipo_solicitacao_id") REFERENCES "public"."tipos_solicitacao"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_situacao_pagamento_id_situacoes_pagamento_id_fk" FOREIGN KEY ("situacao_pagamento_id") REFERENCES "public"."situacoes_pagamento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_indice_reajuste_id_indices_reajuste_id_fk" FOREIGN KEY ("indice_reajuste_id") REFERENCES "public"."indices_reajuste"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexos" ADD CONSTRAINT "conexos_empresa_contratada_id_pessoas_id_fk" FOREIGN KEY ("empresa_contratada_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contrato_partes" ADD CONSTRAINT "contrato_partes_contrato_id_contratos_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contratos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contrato_partes" ADD CONSTRAINT "contrato_partes_pessoa_id_pessoas_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contratos" ADD CONSTRAINT "contratos_indice_reajuste_id_indices_reajuste_id_fk" FOREIGN KEY ("indice_reajuste_id") REFERENCES "public"."indices_reajuste"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contratos" ADD CONSTRAINT "contratos_moeda_id_moedas_id_fk" FOREIGN KEY ("moeda_id") REFERENCES "public"."moedas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contratos" ADD CONSTRAINT "contratos_pais_origem_id_paises_id_fk" FOREIGN KEY ("pais_origem_id") REFERENCES "public"."paises"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "elenco_items" ADD CONSTRAINT "elenco_items_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "elenco_items" ADD CONSTRAINT "elenco_items_contrato_id_contratos_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contratos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "elenco_items" ADD CONSTRAINT "elenco_items_pessoa_id_pessoas_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "elenco_items" ADD CONSTRAINT "elenco_items_funcao_id_funcoes_id_fk" FOREIGN KEY ("funcao_id") REFERENCES "public"."funcoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licenciamentos" ADD CONSTRAINT "licenciamentos_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licenciamentos" ADD CONSTRAINT "licenciamentos_contrato_id_contratos_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contratos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licenciamentos" ADD CONSTRAINT "licenciamentos_orcamento_id_orcamento_id_fk" FOREIGN KEY ("orcamento_id") REFERENCES "public"."orcamento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_tipo_obra_id_tipos_obra_id_fk" FOREIGN KEY ("tipo_obra_id") REFERENCES "public"."tipos_obra"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reexibicoes" ADD CONSTRAINT "reexibicoes_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reexibicoes" ADD CONSTRAINT "reexibicoes_orcamento_id_orcamento_id_fk" FOREIGN KEY ("orcamento_id") REFERENCES "public"."orcamento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_pref_user_key_idx" ON "user_preferences" USING btree ("user_id","key");