CREATE INDEX "conexos_produto_origem_reex_idx" ON "conexos" USING btree ("produto_id","origem","reexibicao_id");--> statement-breakpoint
CREATE INDEX "conexos_produto_idx" ON "conexos" USING btree ("produto_id");--> statement-breakpoint
CREATE INDEX "conexos_pessoa_idx" ON "conexos" USING btree ("pessoa_id");--> statement-breakpoint
CREATE INDEX "conexos_contrato_idx" ON "conexos" USING btree ("contrato_id");--> statement-breakpoint
CREATE INDEX "conexos_audit_criado_em_idx" ON "conexos_audit" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "conexos_audit_produto_idx" ON "conexos_audit" USING btree ("produto_id");--> statement-breakpoint
CREATE INDEX "contrato_partes_contrato_idx" ON "contrato_partes" USING btree ("contrato_id");--> statement-breakpoint
CREATE INDEX "contratos_numero_idx" ON "contratos" USING btree ("numero_contrato");--> statement-breakpoint
CREATE INDEX "contratos_moeda_idx" ON "contratos" USING btree ("moeda_id");--> statement-breakpoint
CREATE INDEX "elenco_items_produto_idx" ON "elenco_items" USING btree ("produto_id");--> statement-breakpoint
CREATE INDEX "licenciamentos_produto_idx" ON "licenciamentos" USING btree ("produto_id");--> statement-breakpoint
CREATE INDEX "pessoas_nome_idx" ON "pessoas" USING btree ("nome");--> statement-breakpoint
CREATE INDEX "produtos_titulo_idx" ON "produtos" USING btree ("titulo");--> statement-breakpoint
CREATE INDEX "produtos_tipo_obra_idx" ON "produtos" USING btree ("tipo_obra_id");--> statement-breakpoint
CREATE INDEX "reexibicoes_produto_idx" ON "reexibicoes" USING btree ("produto_id");