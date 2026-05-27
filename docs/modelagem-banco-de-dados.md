# Modelagem de Banco de Dados — Sistema de Gestão de Conexos

> Documento de referência da modelagem relacional (PostgreSQL / Lovable Cloud)
> derivada de todos os módulos já implementados em `localStorage`:
> Cadastros auxiliares, Pessoas, Contratos, Produtos (com Elenco, Licenciamento
> e Reexibições), Conexos (geração, manutenção, cálculos, bloqueio,
> complementos, importação histórica e atualização em massa) e RBAC.
>
> **Compatibilidade:** os nomes de tabelas, colunas e enums refletem as
> estruturas TypeScript já existentes (`src/lib/**/types.ts`). Nenhuma
> funcionalidade é removida — apenas formalizada para persistência real.

---

## 1. Convenções gerais

### 1.1 Tipos padrão
- **PK:** `uuid` (default `gen_random_uuid()`).
- **FK:** `uuid` referenciando a PK correspondente.
- **Texto curto:** `text` (sem `varchar(n)` — validação via aplicação/`CHECK`).
- **Dinheiro / percentual:** `numeric(18,4)` (4 casas para evitar erro de arredondamento em cálculos encadeados).
- **Datas:** `date` para datas de negócio, `timestamptz` para auditoria.
- **Enums:** `CREATE TYPE` dedicados (listados abaixo).
- **JSONB:** somente para payloads brutos de importação/exportação (não para campos consultáveis).

### 1.2 Colunas de auditoria (em TODAS as tabelas de domínio)
```sql
created_at  timestamptz NOT NULL DEFAULT now(),
updated_at  timestamptz NOT NULL DEFAULT now(),
deleted_at  timestamptz,                            -- soft delete
created_by  uuid REFERENCES auth.users(id),
updated_by  uuid REFERENCES auth.users(id),
deleted_by  uuid REFERENCES auth.users(id)
```

Trigger genérica:
```sql
CREATE OR REPLACE FUNCTION public.tg_set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  NEW.updated_by = COALESCE(NEW.updated_by, auth.uid());
  RETURN NEW;
END $$;
```

### 1.3 Soft delete
- Nunca usar `DELETE` físico em tabelas de domínio. Setar `deleted_at = now()` e `deleted_by = auth.uid()`.
- Todas as views/queries da aplicação filtram `WHERE deleted_at IS NULL`.
- Índice parcial: `CREATE INDEX ... WHERE deleted_at IS NULL` para acelerar o caminho quente.
- Auditoria, histórico e logs **não** sofrem soft delete (são append-only).

### 1.4 Enums
```sql
CREATE TYPE app_role           AS ENUM ('ADMINISTRADOR','FLUXO_CONTAS','DVD','CONSULTA');
CREATE TYPE origem_conexo      AS ENUM ('VENDA','REEXIBICAO','IMPORTACAO');
CREATE TYPE tipo_contrato      AS ENUM ('VENDA','SERVICOS_ARTISTICOS','OUTRO');
CREATE TYPE papel_parte        AS ENUM ('CLIENTE','FORNECEDOR','ARTISTA','PRODUTORA','OUTRO');
CREATE TYPE base_calculo_tipo  AS ENUM ('PERC_SOBRE_REEXIBICAO','MEDIA_ULTIMAS_12','RETRIBUICAO_MENSAL');
CREATE TYPE tipo_audit_conexo  AS ENUM ('GERACAO','IMPORTACAO','COMPLEMENTO','ATUALIZACAO','EDICAO','BLOQUEIO');
CREATE TYPE tipo_pessoa        AS ENUM ('PF','PJ');
```

---

## 2. Autenticação e RBAC

Mantém o modelo recomendado de Lovable Cloud (roles em tabela separada).

### `user_roles`
| Coluna     | Tipo       | Notas                                |
|------------|------------|--------------------------------------|
| id (PK)    | uuid       |                                      |
| user_id    | uuid FK    | `auth.users(id) ON DELETE CASCADE`   |
| role       | app_role   | UNIQUE (user_id, role)               |
| created_at | timestamptz|                                      |

Função `has_role(_uid, _role)` `SECURITY DEFINER` (já documentada nas diretrizes).

### `user_profiles` (auxiliar — nome exibido para auditoria)
| Coluna       | Tipo   |
|--------------|--------|
| user_id (PK) | uuid FK auth.users |
| nome         | text   |
| login_ad     | text UNIQUE |
| ativo        | bool DEFAULT true |
| + auditoria  |        |

---

## 3. Cadastros auxiliares (Lookups)

Cada um dos cadastros abaixo segue o **mesmo schema**. Mantém compatibilidade
com `src/lib/lookups/types.ts` (`LookupItem { id, nome, ativo }`).

Tabelas:
`funcoes`, `moedas`, `paises`, `orcamentos`, `indices_reajuste`,
`origens_despesa`, `tipos_solicitacao`, `situacoes_pagamento`, `tipos_obra`.

```sql
CREATE TABLE public.<lookup> (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome       text NOT NULL,
  codigo     text,                       -- opcional (ISO moeda, ISO país)
  ativo      boolean NOT NULL DEFAULT true,
  metadata   jsonb,                      -- extensões específicas (ex.: símbolo moeda)
  -- auditoria
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  deleted_by uuid REFERENCES auth.users(id),
  UNIQUE (nome) WHERE deleted_at IS NULL
);
CREATE INDEX ix_<lookup>_ativo ON public.<lookup>(ativo) WHERE deleted_at IS NULL;
```

**Marcador especial `situacoes_pagamento`:** coluna adicional
`considera_pago boolean NOT NULL DEFAULT false` — usada pela regra de
bloqueio (substitui o `string match` "Pago" atual).

---

## 4. Pessoas (PF/PJ)

### `pessoas`
| Coluna             | Tipo            | Notas                          |
|--------------------|-----------------|--------------------------------|
| id (PK)            | uuid            |                                |
| tipo               | tipo_pessoa     | PF/PJ                          |
| nome               | text NOT NULL   | razão social ou nome civil     |
| nome_artistico     | text            |                                |
| documento          | text            | CPF/CNPJ — UNIQUE por tipo     |
| email              | text            |                                |
| telefone           | text            |                                |
| pais_id            | uuid FK paises  |                                |
| observacoes        | text            |                                |
| ativo              | bool DEFAULT true |                              |
| + auditoria/soft delete |            |                                |

```sql
CREATE UNIQUE INDEX ux_pessoas_documento ON public.pessoas(documento)
  WHERE deleted_at IS NULL AND documento IS NOT NULL;
CREATE INDEX ix_pessoas_nome_trgm ON public.pessoas USING gin (nome gin_trgm_ops);
```

### `pessoas_enderecos`, `pessoas_dados_bancarios`
Tabelas filhas 1:N — `pessoa_id` FK, `ON DELETE CASCADE` lógico via soft delete.

---

## 5. Contratos

### `contratos`
| Coluna                 | Tipo                  | Notas                                  |
|------------------------|-----------------------|----------------------------------------|
| id (PK)                | uuid                  |                                        |
| numero_contrato        | text                  | UNIQUE por empresa (parcial)           |
| numero_contrato_suse   | text                  |                                        |
| tipo                   | tipo_contrato         | VENDA / SERVICOS_ARTISTICOS / OUTRO    |
| data_assinatura        | date                  |                                        |
| data_inicio_vigencia   | date                  |                                        |
| data_fim_vigencia      | date                  |                                        |
| pais_origem_id         | uuid FK paises        |                                        |
| moeda_id               | uuid FK moedas        |                                        |
| indice_reajuste_id     | uuid FK indices_reajuste |                                     |
| objeto                 | text                  |                                        |
| observacoes            | text                  |                                        |
| + auditoria/soft delete |                      |                                        |

### `contratos_partes` (N partes por contrato)
| Coluna       | Tipo                  |
|--------------|-----------------------|
| id (PK)      | uuid                  |
| contrato_id  | uuid FK contratos ON DELETE CASCADE |
| pessoa_id    | uuid FK pessoas       |
| papel        | papel_parte           |
| percentual   | numeric(7,4)          |
| observacoes  | text                  |
| + auditoria  |                       |
UNIQUE (contrato_id, pessoa_id, papel).

### `contratos_financeiro_venda` (1:1 com contratos do tipo VENDA)
| Coluna                          | Tipo          |
|---------------------------------|---------------|
| contrato_id (PK/FK)             | uuid          |
| valor_bruto_contrato            | numeric(18,4) |
| deducoes                        | numeric(18,4) |
| valor_liquido_repasse           | numeric(18,4) |
| taxa_conversao                  | numeric(18,8) |
| percentual_sobre_venda          | numeric(7,4)  |

### `contratos_financeiro_servicos` (1:1 com contratos SERVICOS_ARTISTICOS)
| Coluna                                  | Tipo          |
|-----------------------------------------|---------------|
| contrato_id (PK/FK)                     | uuid          |
| percentual_sobre_venda                  | numeric(7,4)  |
| percentual_sobre_reexibicao             | numeric(7,4)  |
| percentual_sobre_reexibicao_parcial     | numeric(7,4)  |
| media_ultimas_12_default                | numeric(18,4) |
| valor_retribuicao_mensal_default        | numeric(18,4) |

Índices:
```sql
CREATE INDEX ix_contratos_tipo       ON public.contratos(tipo)            WHERE deleted_at IS NULL;
CREATE INDEX ix_contratos_partes_p   ON public.contratos_partes(pessoa_id);
CREATE INDEX ix_contratos_partes_c   ON public.contratos_partes(contrato_id);
CREATE UNIQUE INDEX ux_contratos_num ON public.contratos(numero_contrato)
  WHERE deleted_at IS NULL AND numero_contrato IS NOT NULL;
```

---

## 6. Produtos

### `produtos`
| Coluna                | Tipo          | Notas                              |
|-----------------------|---------------|------------------------------------|
| id (PK)               | uuid          |                                    |
| titulo                | text NOT NULL |                                    |
| titulo_original       | text          |                                    |
| tipo_obra_id          | uuid FK tipos_obra |                               |
| numero_capitulos      | integer       | usado nos cálculos proporcionais   |
| data_inicio_gravacao  | date          |                                    |
| data_fim_gravacao     | date          | "Data base" para reexibições       |
| total_pago_elenco     | numeric(18,4) | base p/ % calculado                |
| sinopse               | text          |                                    |
| + auditoria/soft delete |             |                                    |

### `produtos_elenco`
| Coluna       | Tipo                              |
|--------------|-----------------------------------|
| id (PK)      | uuid                              |
| produto_id   | uuid FK produtos ON DELETE CASCADE|
| pessoa_id    | uuid FK pessoas                   |
| funcao_id    | uuid FK funcoes                   |
| papel        | text                              |
| contrato_id  | uuid FK contratos                 | -- serviços artísticos
| ordem        | integer                           |
| + auditoria  |                                   |
UNIQUE (produto_id, pessoa_id, funcao_id, papel) WHERE deleted_at IS NULL.

### `produtos_licenciamentos` (seção Licenciamento — só contratos de VENDA)
| Coluna         | Tipo                  |
|----------------|-----------------------|
| id (PK)        | uuid                  |
| produto_id     | uuid FK produtos      |
| contrato_id    | uuid FK contratos     | CHECK tipo='VENDA'   |
| orcamento_id   | uuid FK orcamentos    |
| ordem          | text                  | (até 10 chars)       |
| data_base      | date NOT NULL         |
| pais_id        | uuid FK paises        |
| observacoes    | text                  |
| + auditoria    |                       |
UNIQUE (produto_id, contrato_id) WHERE deleted_at IS NULL.

### `produtos_reexibicoes`
| Coluna                | Tipo                  |
|-----------------------|-----------------------|
| id (PK)               | uuid                  |
| produto_id            | uuid FK produtos      |
| data                  | date NOT NULL         |
| orcamento_id          | uuid FK orcamentos    |
| ordem                 | text                  |
| data_base             | date NOT NULL         |
| capitulos_reexibidos  | integer NOT NULL CHECK (>0) |
| observacoes           | text                  |
| + auditoria           |                       |

Índices:
```sql
CREATE INDEX ix_elenco_produto      ON public.produtos_elenco(produto_id);
CREATE INDEX ix_elenco_pessoa       ON public.produtos_elenco(pessoa_id);
CREATE INDEX ix_lic_produto         ON public.produtos_licenciamentos(produto_id);
CREATE INDEX ix_reex_produto_data   ON public.produtos_reexibicoes(produto_id, data DESC);
```

---

## 7. Conexos (núcleo do sistema)

### `conexos`
PK e FKs principais; espelha integralmente `Conexo` em
`src/lib/conexos/types.ts`. Todos os valores monetários são
`numeric(18,4)`; percentuais `numeric(7,4)`.

| Coluna                                  | Tipo                          | Notas |
|-----------------------------------------|-------------------------------|-------|
| id (PK)                                 | uuid                          |       |
| produto_id                              | uuid FK produtos              | NOT NULL exceto IMPORTACAO |
| contrato_id                             | uuid FK contratos             |       |
| elenco_item_id                          | uuid FK produtos_elenco       |       |
| pessoa_id                               | uuid FK pessoas               |       |
| funcao_id                               | uuid FK funcoes               |       |
| papel                                   | text                          |       |
| origem                                  | origem_conexo NOT NULL        |       |
| licenciamento_id                        | uuid FK produtos_licenciamentos |     |
| reexibicao_id                           | uuid FK produtos_reexibicoes  |       |
| **bloqueado**                           | boolean NOT NULL DEFAULT false| trava recálculo |
| **complemento_de_id**                   | uuid FK conexos(id)           | autorreferência |
| motivo_complemento                      | text                          |       |
| orcamento_id                            | uuid FK orcamentos            |       |
| origem_despesa_id                       | uuid FK origens_despesa       |       |
| tipo_solicitacao_id                     | uuid FK tipos_solicitacao     |       |
| situacao_pagamento_id                   | uuid FK situacoes_pagamento   |       |
| indice_reajuste_id                      | uuid FK indices_reajuste      |       |
| empresa_contratada_id                   | uuid FK pessoas               |       |
| cnpj_cpf                                | text                          |       |
| numero_ap                               | text                          |       |
| data_solicitacao                        | date                          |       |
| data_base_atualizacao                   | date                          |       |
| forma_participacao                      | text                          |       |
| ordem                                   | text                          |       |
| base_calculo_tipo                       | base_calculo_tipo             |       |
| base_calculo                            | numeric(18,4)                 |       |
| media_criacao_direcao                   | numeric(18,4)                 |       |
| perc_sobre_venda                        | numeric(7,4)                  |       |
| perc_sobre_reexibicao                   | numeric(7,4)                  |       |
| perc_sobre_reexibicao_parcial           | numeric(7,4)                  |       |
| perc_calculado                          | numeric(7,4)                  |       |
| media_ultimas_12                        | numeric(18,4)                 |       |
| valor_retribuicao_mensal                | numeric(18,4)                 |       |
| total_pago_aplicacao                    | numeric(18,4)                 |       |
| total_pago_aplicacao_elenco             | numeric(18,4)                 |       |
| total_pagar_reexibicao                  | numeric(18,4)                 |       |
| total_pagar_venda                       | numeric(18,4)                 |       |
| valor_pagar_reexibicao_dir_criacao      | numeric(18,4)                 |       |
| valor_pagar_reexibicao_elenco           | numeric(18,4)                 |       |
| valor_pagar_venda_dir_criacao           | numeric(18,4)                 |       |
| valor_pagar_venda_elenco                | numeric(18,4)                 |       |
| valor_pago                              | numeric(18,4)                 |       |
| valor_atualizado_reexibicao             | numeric(18,4)                 |       |
| valor_atualizado_reexibicao_mes_corrente| numeric(18,4)                 |       |
| valor_atualizado_venda                  | numeric(18,4)                 |       |
| valor_variacao_reexibicao               | numeric(18,4)                 |       |
| valor_variacao_venda                    | numeric(18,4)                 |       |
| variacao                                | numeric(18,4)                 |       |
| dc_bruto                                | numeric(18,4)                 |       |
| dc_aberto_ate                           | date                          |       |
| dc_aberto                               | numeric(18,4)                 |       |
| dc_pagos                                | numeric(18,4)                 |       |
| observacoes                             | text                          |       |
| import_batch_id                         | uuid FK conexos_import_batches|       |
| + auditoria/soft delete                 |                               |       |

**Constraints e regras:**
```sql
ALTER TABLE conexos
  ADD CONSTRAINT ck_conexos_origem_refs CHECK (
    (origem='VENDA'      AND licenciamento_id IS NOT NULL) OR
    (origem='REEXIBICAO' AND reexibicao_id    IS NOT NULL) OR
    (origem='IMPORTACAO')
  ),
  ADD CONSTRAINT ck_conexos_complemento_self CHECK (complemento_de_id IS DISTINCT FROM id);
```

**Índices essenciais para a tela administrativa (60+ colunas, filtros tipo Excel):**
```sql
CREATE INDEX ix_conexos_produto       ON conexos(produto_id)         WHERE deleted_at IS NULL;
CREATE INDEX ix_conexos_pessoa        ON conexos(pessoa_id)          WHERE deleted_at IS NULL;
CREATE INDEX ix_conexos_contrato      ON conexos(contrato_id)        WHERE deleted_at IS NULL;
CREATE INDEX ix_conexos_origem        ON conexos(origem)             WHERE deleted_at IS NULL;
CREATE INDEX ix_conexos_situacao      ON conexos(situacao_pagamento_id);
CREATE INDEX ix_conexos_bloqueado     ON conexos(bloqueado)          WHERE deleted_at IS NULL;
CREATE INDEX ix_conexos_complemento   ON conexos(complemento_de_id)  WHERE complemento_de_id IS NOT NULL;
CREATE INDEX ix_conexos_dc_aberto_ate ON conexos(dc_aberto_ate);
CREATE INDEX ix_conexos_data_base_atu ON conexos(data_base_atualizacao);
CREATE INDEX ix_conexos_reex          ON conexos(reexibicao_id);
CREATE INDEX ix_conexos_lic           ON conexos(licenciamento_id);
CREATE INDEX ix_conexos_busca_trgm    ON conexos USING gin (observacoes gin_trgm_ops);
```

### Estratégia para registros pagos / complementos

1. **Trigger `tg_conexos_lock`**: ao `UPDATE`, se o registro está bloqueado
   (situação considera_pago = true ou `bloqueado=true`), só permite alterar
   colunas operacionais marcadas como "pós-pagamento" (`numero_ap`,
   `data_solicitacao`, `observacoes`). Demais alterações → `RAISE EXCEPTION`.
2. **Função `gerar_complemento_conexo(p_origem uuid, p_motivo text)`**:
   cria um novo registro com `complemento_de_id = p_origem`, copia os campos
   chave, zera situação/valor_pago e grava na `conexos_audit` com
   `tipo = 'COMPLEMENTO'`.
3. **View `vw_conexos_consolidado`**: soma original + complementos por
   `COALESCE(complemento_de_id, id)` para relatórios financeiros.

---

## 8. Auditoria e histórico

### `conexos_audit` (operações em lote — gerações/importações/atualizações)
| Coluna         | Tipo                |
|----------------|---------------------|
| id (PK)        | uuid                |
| produto_id     | uuid FK produtos    |
| origem         | origem_conexo       |
| tipo           | tipo_audit_conexo   |
| quantidade     | integer             |
| detalhes       | text                |
| arquivo_nome   | text                |
| erros          | integer             |
| avisos         | integer             |
| usuario_id     | uuid FK auth.users  |
| usuario_nome   | text                |
| criado_em      | timestamptz DEFAULT now() |

### `conexos_history` (histórico campo-a-campo — append-only)
Capturada por trigger `AFTER UPDATE` em `conexos`.
| Coluna       | Tipo                |
|--------------|---------------------|
| id (PK)      | bigserial           |
| conexo_id    | uuid FK conexos     |
| field        | text                |
| old_value    | jsonb               |
| new_value    | jsonb               |
| changed_by   | uuid                |
| changed_at   | timestamptz DEFAULT now() |
| batch_id     | uuid                | -- agrupa updates em massa |

Índices: `(conexo_id, changed_at DESC)`, `(batch_id)`.

### `audit_log_global` (auditoria transversal — contratos, produtos, pessoas)
Mesmo padrão de `conexos_history`, com `entity_table text` e `entity_id uuid`.

---

## 9. Importação / Exportação

### `conexos_import_batches`
| Coluna           | Tipo                |
|------------------|---------------------|
| id (PK)          | uuid                |
| arquivo_nome     | text                |
| template_version | text                | (ex.: "1.2.0")     |
| total_linhas     | integer             |
| linhas_ok        | integer             |
| linhas_erro      | integer             |
| linhas_aviso     | integer             |
| status           | text CHECK IN ('PENDENTE','PROCESSANDO','CONCLUIDO','FALHOU') |
| iniciado_em      | timestamptz         |
| concluido_em     | timestamptz         |
| usuario_id       | uuid FK auth.users  |
| payload_raw      | jsonb               | -- arquivo bruto, para reprocessamento |

### `conexos_import_lines`
| Coluna         | Tipo                |
|----------------|---------------------|
| id (PK)        | uuid                |
| batch_id       | uuid FK             |
| linha          | integer             |
| status         | text ('OK','ERRO','AVISO','IGNORADA') |
| mensagens      | text[]              |
| conteudo       | jsonb               |
| conexo_id      | uuid FK conexos     | -- preenchido quando criado |
INDEX `(batch_id, status)`.

### `conexos_bulk_updates` (rotina periódica de atualização — 22 campos)
| Coluna           | Tipo |
|------------------|------|
| id (PK)          | uuid |
| arquivo_nome     | text |
| usuario_id       | uuid |
| total_linhas     | int  |
| aplicadas        | int  |
| bloqueadas       | int  |
| erros            | int  |
| iniciado_em      | timestamptz |
| concluido_em     | timestamptz |

### `conexos_bulk_update_patches`
| Coluna       | Tipo            |
|--------------|-----------------|
| id (PK)      | uuid            |
| bulk_id      | uuid FK         |
| conexo_id    | uuid FK conexos |
| field        | text            |
| before_value | jsonb           |
| after_value  | jsonb           |
| aplicado     | bool DEFAULT false |

### `template_versions` (catálogo de layouts de importação)
| Coluna       | Tipo |
|--------------|------|
| versao (PK)  | text |
| layout       | jsonb (colunas, ordem, validações) |
| ativo        | bool |
| changelog    | text |
| publicado_em | timestamptz |

### `exportacoes`
| Coluna       | Tipo |
|--------------|------|
| id (PK)      | uuid |
| tipo         | text ('CONEXOS_CONSULTA','ATUALIZACAO_MASSA','DC_ABERTO',...) |
| filtros      | jsonb |
| linhas       | int  |
| arquivo_url  | text |
| usuario_id   | uuid |
| gerado_em    | timestamptz |

---

## 10. Visões salvas (filtros favoritos da tela de conexos)

### `conexos_saved_views`
| Coluna         | Tipo |
|----------------|------|
| id (PK)        | uuid |
| usuario_id     | uuid FK auth.users |
| nome           | text |
| escopo         | text ('PRIVADO','EQUIPE','GLOBAL') |
| colunas        | jsonb |
| filtros        | jsonb |
| ordenacao      | jsonb |
| criado_em      | timestamptz |
UNIQUE (usuario_id, nome).

---

## 11. RLS — princípios

- `user_roles`, `audit_*`, `conexos_history`: leitura somente `ADMINISTRADOR`.
- `conexos`: `SELECT` para todos os perfis autenticados;
  `INSERT/UPDATE` apenas para `ADMINISTRADOR`, `FLUXO_CONTAS`, `DVD`
  (usando `public.has_role(auth.uid(), 'X')`).
- `produtos`, `contratos`, `pessoas`: `SELECT` para todos; mutações
  conforme matriz de permissões em `src/lib/auth/permissions.ts`.
- Cadastros (lookups): mutações apenas `ADMINISTRADOR`.

---

## 12. Diagrama (resumo textual)

```text
auth.users 1─┬─< user_roles
             └─< user_profiles

pessoas 1─< contratos_partes >─1 contratos 1─┬─1 contratos_financeiro_venda
                                             └─1 contratos_financeiro_servicos

produtos 1─< produtos_elenco        >─1 pessoas
produtos 1─< produtos_licenciamentos >─1 contratos (tipo=VENDA)
produtos 1─< produtos_reexibicoes

conexos *─1 produtos
conexos *─1 contratos
conexos *─1 pessoas
conexos *─1 produtos_elenco
conexos *─1 produtos_licenciamentos (opcional)
conexos *─1 produtos_reexibicoes    (opcional)
conexos *─1 conexos (complemento_de_id, autorreferência)

conexos 1─< conexos_history
conexos_import_batches 1─< conexos_import_lines >─1 conexos
conexos_bulk_updates   1─< conexos_bulk_update_patches >─1 conexos
```

---

## 13. Mapeamento código → tabela (compatibilidade)

| TypeScript                                     | Tabela                              |
|------------------------------------------------|-------------------------------------|
| `Conexo` (`src/lib/conexos/types.ts`)          | `conexos`                           |
| `ConexoAudit`                                  | `conexos_audit`                     |
| `Produto`                                      | `produtos`                          |
| `Produto.elenco[]`                             | `produtos_elenco`                   |
| `Produto.licenciamentos[]` (`LicenciamentoItem`)| `produtos_licenciamentos`          |
| `Produto.reexibicoes[]` (`ReexibicaoItem`)     | `produtos_reexibicoes`              |
| `Contrato`                                     | `contratos` + `_partes` + `_financeiro_*` |
| `Pessoa`                                       | `pessoas` (+ filhas)                |
| `LookupItem`                                   | `funcoes`, `moedas`, ...            |
| `ImportBatch` (`src/lib/conexos/import.ts`)    | `conexos_import_batches/_lines`     |
| `BulkUpdatePatch` (`bulk-update.ts`)           | `conexos_bulk_update_patches`       |
| `SavedView` (UI conexos)                       | `conexos_saved_views`               |
| `TEMPLATE_VERSIONS` (`template-versions.ts`)   | `template_versions`                 |
| `Permission` / `Role`                          | `user_roles` (+ função `has_role`)  |

A camada de stores (`*/store.ts`) hoje grava em `localStorage`; ao migrar,
substituir cada `persist()` por chamadas a serverFns que executam SQL —
**sem alterar as assinaturas exportadas**, preservando todas as telas.

---

## 14. Regras de negócio a preservar (resumo)

- **Geração de conexos de VENDA:** apaga conexos `origem=VENDA` não bloqueados do produto e recria a partir do elenco.
- **Geração de conexos de REEXIBICAO:** idem, escopado por `reexibicao_id`.
- **Cálculos automáticos:** mantidos no client (`src/lib/conexos/calc.ts`) e replicados em view SQL `vw_conexos_calculado` para relatórios server-side.
- **Bloqueio:** efetivado por trigger (não confiar apenas na UI).
- **Complemento:** novo registro, vínculo via `complemento_de_id`, auditado.
- **Importação histórica:** dados não mapeados vão para `observacoes` com tag `[LEGADO]` (igual hoje).
- **Atualização em massa:** ignora registros bloqueados (filtro server-side).
- **Soft delete:** universal em domínio; auditoria/histórico nunca apagam.

---

## 15. Estados de tela / fluxos impactados

| Tela                              | Fluxo                                                      |
|-----------------------------------|------------------------------------------------------------|
| Produtos → Licenciamento          | INSERT/UPDATE `produtos_licenciamentos`                    |
| Produtos → Reexibições            | INSERT/UPDATE `produtos_reexibicoes`                       |
| Produtos → Gerar conexos          | function `gerar_conexos_venda(produto_id)` / `_reexibicao` |
| Conexos (tabela admin)            | SELECT em `vw_conexos_admin` (join completo)               |
| Conexos → Detalhe                 | UPDATE `conexos` com checagem de bloqueio                  |
| Conexos → Gerar complemento       | function `gerar_complemento_conexo()`                      |
| Importações                       | INSERT `conexos_import_batches` + `_lines` + `conexos`     |
| Atualização em massa              | INSERT `conexos_bulk_updates` + patches → UPDATE `conexos` |
| Administração                     | SELECT em `audit_log_global`, `conexos_audit`, métricas    |

---

## ✅ O que foi entregue neste documento

- Modelo relacional completo (entidades, campos, tipos, PKs/FKs).
- Enums, convenções de auditoria e soft delete padronizados.
- Estratégia detalhada para **registros pagos** (trigger de bloqueio) e
  **complementos** (autorreferência + função dedicada).
- Tabelas auxiliares (lookups), de **importação/exportação**, de
  **histórico campo-a-campo** e de **visões salvas**.
- Sugestões de **índices** (incluindo parciais para soft delete e GIN
  trigram para busca).
- Mapeamento 1:1 entre tipos TypeScript existentes e tabelas — garantindo
  zero quebra de funcionalidades já implementadas.
- Princípios de RLS por perfil, alinhados ao RBAC já consolidado.

## 🔗 Dependências de outros módulos

- **Lovable Cloud (Supabase)** habilitado — `auth.users`, `gen_random_uuid()`,
  extensões `pg_trgm` e `pgcrypto`.
- Módulo de RBAC (`src/lib/auth/permissions.ts`) — para alimentar
  `user_roles` e políticas RLS.
- Stores atuais (`src/lib/**/store.ts`) — adaptadas para chamar serverFns
  ao invés de `localStorage`, preservando assinaturas públicas.

## 🚀 Próximos passos recomendados

1. **Habilitar Lovable Cloud** e criar migrations na ordem:
   lookups → pessoas → contratos → produtos → conexos → auditoria → importação.
2. Implementar **triggers críticas** (`tg_set_updated_at`, `tg_conexos_lock`,
   `tg_conexos_history`).
3. Criar **views de leitura** (`vw_conexos_admin`, `vw_conexos_consolidado`,
   `vw_dc_aberto_por_mes`) para alimentar a tela administrativa sem joins no client.
4. **Migração de dados do `localStorage`** via tela one-shot
   ("Migrar dados locais para a nuvem") — preserva ambiente atual.
5. Substituir progressivamente cada `store.ts` por serverFns equivalentes,
   começando por `conexos` (maior valor) e terminando por lookups.
6. Plugar **RLS** usando `has_role()`, validando matriz de permissões.
7. Adicionar **jobs agendados** (pg_cron) para recálculo noturno de
   `valor_atualizado_*` com base no índice de reajuste.
