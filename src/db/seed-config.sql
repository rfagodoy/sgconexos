/* ============================================================================
   SGConexos — CADASTROS BÁSICOS (configuração de negócio)
   ----------------------------------------------------------------------------
   ⚠️ ARQUIVO GERADO. Não edite à mão.
      Fonte:  src/db/lookups-padrao.ts
      Gerar:  npm run gen:seed-config
      Conferir: npm run check:seed-config

   Aplicado pelo `db-setup.mjs` na instalação. Idempotente: cada INSERT é
   guardado por `if not exists`, então reaplicar não duplica nem sobrescreve
   o que o cliente tiver editado pelas telas de Cadastros.

   NÃO contém dado transacional (pessoas, contratos, produtos, conexos).
   ============================================================================ */

/* ── tipos_solicitacao (2) ─────────────────────────────────────────── */
IF NOT EXISTS (SELECT 1 FROM tipos_solicitacao WHERE id = N'conexos:tipos-solicitacao:v1-1')
  INSERT INTO tipos_solicitacao (id, codigo, nome, status, extra)
  VALUES (N'conexos:tipos-solicitacao:v1-1', N'01', N'PJ', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM tipos_solicitacao WHERE id = N'conexos:tipos-solicitacao:v1-2')
  INSERT INTO tipos_solicitacao (id, codigo, nome, status, extra)
  VALUES (N'conexos:tipos-solicitacao:v1-2', N'02', N'PF', N'ATIVO', NULL);

/* ── situacoes_pagamento (8) ───────────────────────────────────────── */
IF NOT EXISTS (SELECT 1 FROM situacoes_pagamento WHERE id = N'conexos:situacoes-pagamento:v1-1')
  INSERT INTO situacoes_pagamento (id, codigo, nome, status, extra)
  VALUES (N'conexos:situacoes-pagamento:v1-1', N'01', N'Aguardando liberação', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM situacoes_pagamento WHERE id = N'conexos:situacoes-pagamento:v1-2')
  INSERT INTO situacoes_pagamento (id, codigo, nome, status, extra)
  VALUES (N'conexos:situacoes-pagamento:v1-2', N'02', N'Em aberto', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM situacoes_pagamento WHERE id = N'conexos:situacoes-pagamento:v1-3')
  INSERT INTO situacoes_pagamento (id, codigo, nome, status, extra)
  VALUES (N'conexos:situacoes-pagamento:v1-3', N'03', N'Pago', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM situacoes_pagamento WHERE id = N'conexos:situacoes-pagamento:v1-4')
  INSERT INTO situacoes_pagamento (id, codigo, nome, status, extra)
  VALUES (N'conexos:situacoes-pagamento:v1-4', N'04', N'Bloqueado – Aguardando conclusão de cessão de direitos', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM situacoes_pagamento WHERE id = N'conexos:situacoes-pagamento:v1-5')
  INSERT INTO situacoes_pagamento (id, codigo, nome, status, extra)
  VALUES (N'conexos:situacoes-pagamento:v1-5', N'05', N'Bloqueado – Dados bancários desatualizados', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM situacoes_pagamento WHERE id = N'conexos:situacoes-pagamento:v1-6')
  INSERT INTO situacoes_pagamento (id, codigo, nome, status, extra)
  VALUES (N'conexos:situacoes-pagamento:v1-6', N'06', N'Bloqueado – Empresa baixada na Receita Federal', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM situacoes_pagamento WHERE id = N'conexos:situacoes-pagamento:v1-7')
  INSERT INTO situacoes_pagamento (id, codigo, nome, status, extra)
  VALUES (N'conexos:situacoes-pagamento:v1-7', N'07', N'Bloqueado – Empresa inapta/suspensa na Receita Federal', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM situacoes_pagamento WHERE id = N'conexos:situacoes-pagamento:v1-8')
  INSERT INTO situacoes_pagamento (id, codigo, nome, status, extra)
  VALUES (N'conexos:situacoes-pagamento:v1-8', N'08', N'Bloqueado – Interveniente falecido – Inventário em andamento', N'ATIVO', NULL);

/* ── origem_despesa (2) ────────────────────────────────────────────── */
IF NOT EXISTS (SELECT 1 FROM origem_despesa WHERE id = N'conexos:origem-despesa:v1-1')
  INSERT INTO origem_despesa (id, codigo, nome, status, extra)
  VALUES (N'conexos:origem-despesa:v1-1', N'01', N'Venda', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM origem_despesa WHERE id = N'conexos:origem-despesa:v1-2')
  INSERT INTO origem_despesa (id, codigo, nome, status, extra)
  VALUES (N'conexos:origem-despesa:v1-2', N'02', N'Reexibição', N'ATIVO', NULL);

/* ── tipos_obra (2) ────────────────────────────────────────────────── */
IF NOT EXISTS (SELECT 1 FROM tipos_obra WHERE id = N'conexos:tipos-obra:v1-1')
  INSERT INTO tipos_obra (id, codigo, nome, status, extra)
  VALUES (N'conexos:tipos-obra:v1-1', N'01', N'Novela', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM tipos_obra WHERE id = N'conexos:tipos-obra:v1-2')
  INSERT INTO tipos_obra (id, codigo, nome, status, extra)
  VALUES (N'conexos:tipos-obra:v1-2', N'02', N'Série', N'ATIVO', NULL);

/* ── funcoes (8) ───────────────────────────────────────────────────── */
IF NOT EXISTS (SELECT 1 FROM funcoes WHERE id = N'conexos:funcoes:v1-1')
  INSERT INTO funcoes (id, codigo, nome, status, extra)
  VALUES (N'conexos:funcoes:v1-1', N'01', N'Ator', N'ATIVO', N'{"considerar":"ELENCO_ARTISTICO"}');
IF NOT EXISTS (SELECT 1 FROM funcoes WHERE id = N'conexos:funcoes:v1-2')
  INSERT INTO funcoes (id, codigo, nome, status, extra)
  VALUES (N'conexos:funcoes:v1-2', N'02', N'Atriz', N'ATIVO', N'{"considerar":"ELENCO_ARTISTICO"}');
IF NOT EXISTS (SELECT 1 FROM funcoes WHERE id = N'conexos:funcoes:v1-3')
  INSERT INTO funcoes (id, codigo, nome, status, extra)
  VALUES (N'conexos:funcoes:v1-3', N'03', N'Narrador', N'ATIVO', N'{"considerar":"ELENCO_ARTISTICO"}');
IF NOT EXISTS (SELECT 1 FROM funcoes WHERE id = N'conexos:funcoes:v1-4')
  INSERT INTO funcoes (id, codigo, nome, status, extra)
  VALUES (N'conexos:funcoes:v1-4', N'04', N'Narradora', N'ATIVO', N'{"considerar":"ELENCO_ARTISTICO"}');
IF NOT EXISTS (SELECT 1 FROM funcoes WHERE id = N'conexos:funcoes:v1-5')
  INSERT INTO funcoes (id, codigo, nome, status, extra)
  VALUES (N'conexos:funcoes:v1-5', N'05', N'Direção – Base elenco', N'ATIVO', N'{"considerar":"DIRECAO_CRIACAO_BASE_ELENCO"}');
IF NOT EXISTS (SELECT 1 FROM funcoes WHERE id = N'conexos:funcoes:v1-6')
  INSERT INTO funcoes (id, codigo, nome, status, extra)
  VALUES (N'conexos:funcoes:v1-6', N'06', N'Roteirista', N'ATIVO', N'{"considerar":"DIRECAO_CRIACAO"}');
IF NOT EXISTS (SELECT 1 FROM funcoes WHERE id = N'conexos:funcoes:v1-7')
  INSERT INTO funcoes (id, codigo, nome, status, extra)
  VALUES (N'conexos:funcoes:v1-7', N'07', N'Autor', N'ATIVO', N'{"considerar":"DIRECAO_CRIACAO"}');
IF NOT EXISTS (SELECT 1 FROM funcoes WHERE id = N'conexos:funcoes:v1-8')
  INSERT INTO funcoes (id, codigo, nome, status, extra)
  VALUES (N'conexos:funcoes:v1-8', N'08', N'Autora', N'ATIVO', N'{"considerar":"DIRECAO_CRIACAO"}');

/* ── paises (10) ────────────────────────────────────────────────────── */
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-1')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-1', N'BRA', N'Brasil', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-2')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-2', N'USA', N'Estados Unidos', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-3')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-3', N'GBR', N'Reino Unido', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-4')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-4', N'PRT', N'Portugal', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-5')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-5', N'ESP', N'Espanha', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-6')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-6', N'FRA', N'França', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-7')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-7', N'ITA', N'Itália', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-8')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-8', N'DEU', N'Alemanha', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-9')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-9', N'ARG', N'Argentina', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM paises WHERE id = N'conexos:paises:v1-10')
  INSERT INTO paises (id, codigo, nome, status, extra)
  VALUES (N'conexos:paises:v1-10', N'MEX', N'México', N'ATIVO', NULL);

/* ── moedas (4) ────────────────────────────────────────────────────── */
IF NOT EXISTS (SELECT 1 FROM moedas WHERE id = N'conexos:moedas:v1-1')
  INSERT INTO moedas (id, codigo, nome, status, extra)
  VALUES (N'conexos:moedas:v1-1', N'BRL', N'Real', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM moedas WHERE id = N'conexos:moedas:v1-2')
  INSERT INTO moedas (id, codigo, nome, status, extra)
  VALUES (N'conexos:moedas:v1-2', N'EUR', N'Euro', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM moedas WHERE id = N'conexos:moedas:v1-3')
  INSERT INTO moedas (id, codigo, nome, status, extra)
  VALUES (N'conexos:moedas:v1-3', N'GBP', N'Libra', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM moedas WHERE id = N'conexos:moedas:v1-4')
  INSERT INTO moedas (id, codigo, nome, status, extra)
  VALUES (N'conexos:moedas:v1-4', N'USD', N'Dólar Americano', N'ATIVO', NULL);

/* ── indices_reajuste (2) ──────────────────────────────────────────── */
IF NOT EXISTS (SELECT 1 FROM indices_reajuste WHERE id = N'conexos:indices-reajuste:v1-1')
  INSERT INTO indices_reajuste (id, codigo, nome, status, extra)
  VALUES (N'conexos:indices-reajuste:v1-1', N'01', N'IPCA', N'ATIVO', NULL);
IF NOT EXISTS (SELECT 1 FROM indices_reajuste WHERE id = N'conexos:indices-reajuste:v1-2')
  INSERT INTO indices_reajuste (id, codigo, nome, status, extra)
  VALUES (N'conexos:indices-reajuste:v1-2', N'02', N'IGP-M', N'ATIVO', NULL);

/* 38 itens em 8 tabelas. */
