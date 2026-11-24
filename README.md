# Sistema de Gestão de Conexos

Gestão de direitos conexos de TV: contratos, produtos, elenco, licenciamentos,
reexibições e o cálculo do RF007 sobre centenas de milhares de conexos.

## Como subir

Requisitos: Node 22.12 ou mais novo (o instalador leva o 24 para o cliente) e Microsoft SQL Server 2016+.

```bash
cp .env.example .env          # preencha a conexão com o SQL Server
npm install
npm run db:init               # cria o banco e aplica src/db/init.sql
npm run dev                   # desenvolvimento
```

Produção:

```bash
npm run build                 # NITRO_PRESET=node-server
node start-server.mjs         # sobe na porta 3000
```

No primeiro acesso o sistema cria o usuário `admin` com a senha inicial (informada pelo fornecedor na entrega) e
**exige a troca no primeiro login**.

## ⚠️ Migrations — a ordem importa

`src/db/init.sql` cria o schema COMPLETO, então instalação nova não precisa de
nada além do `db:init`. Bancos que já existem precisam das migrations, **nesta
ordem**:

```bash
npx tsx --env-file=.env scripts/aplicar-migration.ts 003-import-alteracoes.sql
#                                                    004-conexos-ordem.sql
#                                                    005-conexos-calc-persistido.sql
#                                                    006-conexos-busca.sql
#                                                    007-auditoria-duracao.sql
#                                                    008-auditoria-desfazer.sql
#                                                    009-indices-fk.sql
#                                                    010-sessoes.sql
#                                                    011-colunas-usuario.sql
npx tsx --env-file=.env scripts/recalcular-conexos.ts   # carga inicial dos calc_*
```

Todas são idempotentes. Sem a 003 a importação quebra ao gravar o rastro; sem a
005 + o recálculo, as colunas do RF007 ficam vazias.

## O que é delicado neste sistema

**O RF007 é materializado.** As 19 colunas calculadas ficam gravadas em
`conexos.calc_*` porque calculá-las a cada leitura custava 6,68 s por soma sobre
200 mil linhas. Só `src/lib/conexos/recalculo.ts` escreve ali, e **quem altera um
insumo tem de chamá-lo** — os insumos não estão só no conexo (ver o cabeçalho do
módulo). A rede de segurança é:

```bash
npm run check:rf007           # compara o T-SQL com o TypeScript, linha a linha
```

Valor velho reprova igual a erro de fórmula.

**A importação não é atômica.** As fases commitam uma a uma, de propósito — uma
transação única seguraria lock por dezenas de minutos. Um erro no meio deixa o
que já entrou gravado; o desfazer da tela de Auditoria é o caminho de volta.

**Autorização mora no servidor.** Todo `createServerFn` declara o que exige
(`exigirPermissao` / `exigirSessao` / `exigirAutenticado` / `rotaPublica`).
`scripts/verificar-autorizacao.ts` reprova se algum nascer sem guarda.

## Verificações

```bash
npm run check:rf007                                    # paridade do cálculo
npx tsx scripts/verificar-autorizacao.ts               # nenhuma rota aberta
npx tsx --env-file=.env scripts/verificar-paginacao.ts # equivalência da grade
npx tsx --env-file=.env scripts/verificar-campos-sem-volta.ts
npx tsx --env-file=.env scripts/verificar-colunas-usuario.ts
```

Há mais de vinte scripts `verificar-*` em `scripts/`, um por assunto delicado.
Cada um explica no cabeçalho o que garante e por quê.

## Documentação

`docs/` traz o documento de instalação em produção
(`docs/instalacao-producao.md`) e as notas de cada versão. Os PDFs dos dois
saem de `scripts/gerar-pdf-manual.mjs` e ficam anexados à release de cada versão.
