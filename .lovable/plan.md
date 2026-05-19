
# Tela principal de Conexos — Consulta e Manutenção

Evolução da rota `/conexos` para uma tela administrativa de alto volume, preservando o que já existe (listagem básica + auditoria, gerações por Venda/Reexibição).

## 1. Modelo de dados (compatível)

Estender `src/lib/conexos/types.ts` adicionando campos operacionais/financeiros ao `Conexo` (todos opcionais para não quebrar registros já gerados):

```text
financeiro:
  baseCalculo, mediaCriacaoDirecao,
  percSobreReexibicao, percSobreReexibicaoParcial, percSobreVenda, percCalculado,
  mediaUltimas12, valorRetribuicaoMensal, indiceReajusteId,
  totalPagoAplicacao, totalPagoAplicacaoElenco,
  totalPagarReexibicao, totalPagarVenda,
  valorPagarReexibicaoDirCriacao, valorPagarReexibicaoElenco,
  valorPagarVendaDirCriacao, valorPagarVendaElenco,
  valorPago, valorAtualizadoReexibicao, valorAtualizadoReexibicaoMesCorrente,
  valorAtualizadoVenda, valorVariacaoReexibicao, valorVariacaoVenda, variacao,
  dcBruto, dcAbertoAte, dcPagos

operacional:
  dataBaseAtualizacao, dataSolicitacao, numeroAP,
  tipoSolicitacaoId, situacaoPagamentoId, origemDespesaId, orcamentoId,
  empresaContratadaId, cnpjCpf, observacoes, formaParticipacao
```

Os campos já existentes (`produtoId`, `contratoId`, `pessoaId`, `funcaoId`, `papel`, `origem`, `reexibicaoId`, `licenciamentoId`, `criadoEm`) permanecem inalterados. A geração atual continua válida — campos novos ficam `undefined` até serem complementados.

Adicionar helper `enriquecerConexo(c, { produto, contrato, pessoa, reexibicao, licenciamento, moeda, pais, orcamento })` em `src/lib/conexos/derive.ts` que devolve um "row" achatado com todas as 60+ colunas resolvidas (joins em memória), usado tanto pela tabela quanto por export futuro.

## 2. Componente de tabela administrativa

Novo `src/components/conexos/conexos-table.tsx` construído sobre o `<Table>` shadcn já existente (sem novas dependências), com:

- **Colunas configuráveis** — definição declarativa `{ id, header, accessor, type: 'text'|'number'|'money'|'date'|'enum', width, sticky?, totalizer? }`. Permite ordenar, ocultar, fixar e reordenar.
- **Header de filtros estilo Excel** — popover por coluna:
  - texto: contém / igual / começa com / vazio
  - número/dinheiro: =, ≠, >, <, entre, vazio
  - data: =, antes, depois, entre, vazio
  - enum (origem, situação, moeda, país, tipo solicitação): multi-checkbox
- **Combinação AND** entre filtros de colunas + busca global (top bar).
- **Ordenação** clique no header (asc/desc/none).
- **Paginação** local: 25/50/100/200 por página, navegação e contagem "X–Y de N".
- **Totalizadores** no rodapé fixo para colunas numéricas marcadas (somas e contagem). Mostram total filtrado + total geral.
- **Scroll horizontal** com primeiras colunas (`ID`, `Origem`, `Produto`, `Participante`) sticky à esquerda; header sticky no topo.
- **Densidade compacta** (`text-xs`, `tabular-nums`, zebra rows) — visual corporativo.
- **Seleção de colunas visíveis** via dropdown "Colunas" (persistido em `localStorage` `conexos:cols:v1`).
- **Exportar CSV** da view filtrada (utilitário puro JS).

## 3. Rota `/conexos` (reescrita preservando o que existe)

`src/routes/_app.conexos.tsx` passa a usar três abas (`Tabs`):

1. **Consulta** (default) — `<ConexosTable />` com todas as colunas. Substitui a tabela simples atual mantendo os mesmos dados.
2. **Resumo** — cards com totalizadores chave (qtd. por origem, total a pagar Reexibição, total a pagar Venda, valor pago, em aberto).
3. **Auditoria** — preserva integralmente a tabela atual `useConexosAudit()`.

A barra superior conserva os filtros rápidos atuais (busca, origem, produto) e adiciona "Colunas", "Limpar filtros" e "Exportar CSV".

## 4. Manutenção (edição inline / drawer)

Cada linha ganha ação "Abrir" → `Sheet` lateral `src/components/conexos/conexo-detail-sheet.tsx` para complementar os campos operacionais/financeiros (situação, nº AP, datas, observações, CNPJ, etc.) usando os lookups já existentes (`situacoesPagamentoStore`, `tiposSolicitacaoStore`, `origemDespesaStore`, `orcamentoStore`, `indicesStore`). Persistência via novo `updateConexo(id, patch)` em `src/lib/conexos/store.ts`.

Cálculos derivados (ex.: `valorLiquidoRepasse`, `percCalculado`, totais por origem) ficam em `derive.ts` como funções puras — não sobrescrevem valores informados manualmente.

## 5. Regras de negócio aplicadas na view

- Conexos de origem `VENDA` exibem colunas de Venda preenchidas a partir do contrato + licenciamento; colunas de Reexibição ficam `—`.
- Conexos `REEXIBICAO` exibem dados da reexibição (data, capítulos, data base); colunas de Venda ficam `—`.
- `Moeda`, `País`, `Cliente`, `Nº contrato`, `Nº contrato sUse`, `Data assinatura`, `Valor bruto`, `Deduções`, `Valor líquido`, `Taxa conversão`, `% sobre venda`, `% sobre reexibição` derivam do contrato vinculado.
- `Forma de participação` = `Função + Papel` do item de elenco.
- Totalizadores somente sobre linhas atualmente filtradas.

## 6. Estados de tela

- **Vazio sem geração**: mensagem orientando uso de "Gerar conexos" no Produto.
- **Vazio após filtros**: "Nenhum conexo corresponde aos filtros" + botão Limpar.
- **Carregando** (não há fetch async hoje — pula).
- **Drawer com erros de validação**: zod por campo, salvar desabilitado.
- **Confirmação** ao limpar filtros se houver mais de 3 ativos.

## 7. Arquivos

Criar:
- `src/lib/conexos/derive.ts` — joins + cálculos + tipo `ConexoRow`.
- `src/components/conexos/conexos-table.tsx` — tabela genérica orientada a colunas.
- `src/components/conexos/column-filter-popover.tsx` — filtros estilo Excel.
- `src/components/conexos/conexo-detail-sheet.tsx` — manutenção.
- `src/lib/conexos/export-csv.ts` — exportação.

Editar:
- `src/lib/conexos/types.ts` — novos campos opcionais.
- `src/lib/conexos/store.ts` — `updateConexo`.
- `src/routes/_app.conexos.tsx` — passar a usar Tabs + nova tabela (preservando auditoria e filtros atuais).

Nada removido. Geração por Venda/Reexibição e auditoria continuam intactas.

## 8. Entregas finais (o que será comunicado ao usuário)

- **Implementado**: tabela com 60+ colunas, filtros por coluna estilo Excel + busca global, ordenação, paginação, seleção/ordem/fixação de colunas, totalizadores, exportação CSV, drawer de manutenção, aba Resumo e Auditoria preservada.
- **Depende de outros módulos**: cálculos financeiros definitivos (percentuais × índice × taxa de conversão); integração com Importação histórica (rota `/importacoes`) para origem "IMPORTACAO"; vínculo com AP/financeiro externo para `valorPago` automatizado.
- **Próximos passos recomendados**: (1) origem `IMPORTACAO` no enum + tela de importação CSV/XLSX; (2) engine de cálculo financeiro centralizada; (3) workflow de aprovação (situação → AP → pago) com histórico; (4) export XLSX nativo com formatação.
