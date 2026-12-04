# Dois servidores ativos (1.4.36) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O SGConexos funcionar corretamente com duas máquinas atendendo ao mesmo banco, sem afinidade, sem que uma desfaça, apague ou marque como erro o trabalho vivo da outra.

**Architecture:** Cada tarefa longa ganha posse no banco (`dono` + `vivo_ate`, renovado por pulso de 60 s, prazo de 35 min); estados em memória deixam de decidir "órfão". Rotinas de execução única usam `sp_getapplock`. Estado compartilhado (exportações, planilha da conferência, presença, eventos, limite de login) vai para tabelas.

**Tech Stack:** TanStack Start, Node 24, TypeScript, `mssql` (SQL Server), vitest, Playwright (Edge do sistema) nos roteiros e2e.

**Spec:** `docs/superpowers/specs/2026-12-03-dois-servidores-design.md` (aprovado em 03/12/2026). Leia antes de cada tarefa.

## Global Constraints

- Prazos sempre pelo relógio do banco (`sysdatetimeoffset()`); o relógio local só para a desistência da própria dona.
- `PULSO_MS = 60_000`; `PRAZO_MS = PACIENCIA_SEGUNDO_PLANO_MS + 5 * 60_000` (= 35 min), amarrados no código; sobrescrevível só por `SG_PRAZO_DONO_MS` (uso exclusivo dos roteiros e2e).
- Identidade: `instancia() = "<nomeInstancia>:<pid>:<6 aleatórios>"`, `nomeInstancia() = SG_NOME_INSTANCIA || os.hostname()`, até 80 caracteres. "Dono da mesma `nomeInstancia` com outro pid" = processo morto, recupera-se na hora. Dono do roteiro de linha de comando: `script:<hostname>:<pid>`.
- Máquina única sem nenhuma variável nova = comportamento de hoje.
- Migrações novas a partir de `055-…sql`, idempotentes (`IF COL_LENGTH(...) IS NULL`), no estilo das existentes (comentário de cabeçalho explicando o porquê).
- Comentários e textos em português, explicando o porquê, com a versão `(1.4.36)`.
- Status visíveis não mudam (a carga em desfazer automático continua ERRO_APLICACAO).
- Arquivos (exportações, planilha da conferência) no banco, apagados por faxina: exportação 2 h, no máximo 2 prontas por pessoa.
- Variáveis novas (`SG_NOME_INSTANCIA`, `SG_PROXIES_CONFIAVEIS`, `SG_PRAZO_DONO_MS`) registradas em `src/config/variaveis-ambiente.ts` e regeneradas com `npm run gen:env`; `npm run check:env` passa.
- Ao fim de cada tarefa: `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run check:pacote` verdes.

## Review Focus

1. **Banco fora por 10–30 min no meio de uma aplicação** — a dona espera e continua; a outra máquina não toma a carga (prazo 35 min). Teste em Task 2.
2. **Serviço reinicia na mesma máquina no meio de uma aplicação** — o novo processo reconhece o dono antigo (mesmo `nomeInstancia`, outro pid) e recupera na hora, como hoje. Teste em Task 2.
3. **Duas máquinas recebem o clique "Desfazer" e a varredura ao mesmo tempo** — só uma desfaz; a outra recebe recusa/ignora. Teste em Task 3.
4. **Download de exportação grande (≈50 MB) servido pela outra máquina** — chega inteiro, sem carregar tudo na memória. Teste em Task 6.
5. **Pulso perde a posse (alguém liberou a trava pela Administração)** — a tarefa aborta sem gravar APLICADA/concluída. Teste em Task 1 (unidade) e Task 2 (e2e).

---

### Task 1: Identidade, posse com pulso e trava do banco

**Files:**
- Create: `src/lib/instancia.ts`, `src/lib/trava-com-dono.ts`, `src/db/trava-do-banco.ts`, `src/db/migrations/055-dono-das-tarefas.sql`
- Create: `src/lib/trava-com-dono.test.ts`
- Create: `scripts/verificar-dois-servidores-e2e.ts` (harness; casos entram nas tarefas seguintes)
- Modify: `src/config/variaveis-ambiente.ts` (`SG_NOME_INSTANCIA`, `SG_PRAZO_DONO_MS`)

**Interfaces:**
- Produces:
  - `instancia(): string`, `nomeInstancia(): string` (singleton em `globalThis` via `Symbol.for("sgconexos.instancia")`).
  - `PULSO_MS: number`, `prazoMs(): number`.
  - `sqlDonoVivo(pEu: string, pNome: string): string` → fragmento SQL `(dono is not null and vivo_ate > sysdatetimeoffset() and (dono = <pEu> or dono not like <pNome> + N':%'))` (os parâmetros são nomes como `"@p5"`).
  - `sqlTomarPosse(pEu: string): string` → `dono = <pEu>, vivo_ate = dateadd(millisecond, <prazo>, sysdatetimeoffset())` para usar dentro de um `update ... set`.
  - `type TabelaComDono = "conexos_import" | "conferencias" | "conferencias_cargas" | "tarefas_avulsas" | "exportacoes"`.
  - `interface Posse { readonly sinal: AbortSignal; perdida(): boolean; soltar(): Promise<void> }`.
  - `iniciarPulso(tabela: TabelaComDono, colunaId: "id" | "chave", id: string): Posse` — a cada `PULSO_MS` faz `update <tabela> set vivo_ate = dateadd(...) where <colunaId> = @p0 and dono = @p1`; 0 linhas → aborta `sinal`; erro de banco → só registra e tenta no próximo ciclo; se `Date.now() - ultimoOk > prazoMs()` → aborta. `soltar()` para o intervalo e faz `update ... set dono = null, vivo_ate = null where <colunaId> = @p0 and dono = @p1`.
  - `comTravaDoBanco<R>(nome: string, fn: () => Promise<R>, opcoes?: { esperaMs?: number }): Promise<R | undefined>` — abre `sql.Transaction` no pool, `sp_getapplock @Resource=nome, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=esperaMs ?? 0`; resultado < 0 → `undefined` sem executar; senão executa `fn` e faz commit (rollback se `fn` lançar, relançando).

- [ ] **Step 1: Escrever a migração 055** — adiciona `dono NVARCHAR(80) NULL` e `vivo_ate DATETIMEOFFSET NULL` em `conexos_import`, `conferencias`, `conferencias_cargas`, `tarefas_avulsas`. Rodar `npm run db:migrate` no banco local: aplica sem erro, e rodar de novo não faz nada.
- [ ] **Step 2: Escrever os testes de unidade (falhando)** em `src/lib/trava-com-dono.test.ts`, com `vi.mock("@/db/client")` e `vi.useFakeTimers()`:
  - `instancia()` casa com `/^[^:]+:\d+:[A-Za-z0-9_-]{6}$/` e é estável entre chamadas; com `SG_NOME_INSTANCIA="no-a"` começa com `"no-a:"`.
  - `prazoMs()` é `35 * 60_000` sem variável e respeita `SG_PRAZO_DONO_MS="5000"`.
  - `iniciarPulso`: depois de `PULSO_MS`, `execute` foi chamado com `["id-1", instancia()]`; quando `execute` devolve `0`, `posse.sinal.aborted === true` e `posse.perdida() === true`.
  - `iniciarPulso`: com `execute` rejeitando sempre, o sinal só aborta depois de avançar `prazoMs()`, não antes.
  - `soltar()` limpa o intervalo (nenhuma chamada nova após avançar o relógio) e chama o `update ... dono = null`.
  - `sqlDonoVivo("@p0", "@p1")` contém `vivo_ate > sysdatetimeoffset()` e `not like @p1 + N':%'`.
- [ ] **Step 3: Rodar** `npx vitest run src/lib/trava-com-dono.test.ts` → FAIL (módulos não existem).
- [ ] **Step 4: Implementar** `instancia.ts`, `trava-com-dono.ts`, `trava-do-banco.ts` com as interfaces acima; registrar as duas variáveis em `variaveis-ambiente.ts` e `npm run gen:env`.
- [ ] **Step 5: Rodar** `npx vitest run src/lib/trava-com-dono.test.ts` → PASS; `npm run check:env` → OK.
- [ ] **Step 6: Criar o harness e2e** `scripts/verificar-dois-servidores-e2e.ts`: exige build pronto (`npm run build`); sobe dois `node start-server.mjs` com `PORT=3101`/`3102`, `SG_NOME_INSTANCIA=no-a`/`no-b`, `SG_PRAZO_DONO_MS=20000`; espera os dois responderem; exporta helpers `entrar(base)` (login admin criado pelo próprio roteiro, como `verificar-login-e2e.ts`), `chamar(base, ...)`, `matar("a"|"b")`, `subir("a"|"b")`; primeiro caso: `comTravaDoBanco("e2e-teste", ...)` chamado em paralelo pelos dois lados só executa um. Rodar: `npx tsx --env-file=.env scripts/verificar-dois-servidores-e2e.ts` → `✓` em tudo.
- [ ] **Step 7: Commit** — `Versao 1.4.36: posse com pulso e trava do banco`.

### Task 2: Aplicar importação com dono

**Files:**
- Modify: `src/lib/conexos/import-servidor.ts` (`tomarAplicacao`, `soltarAplicacao`, `reconhecerInterrompida`, fim de `executarAplicacao` ~linhas 741-746, `lerTrava`)
- Modify: `src/lib/conexos/import-actions.ts:320` (passar o `sinal` da posse para a aplicação)
- Modify: `src/lib/conexos/aplicacoes-em-curso.ts` (vira atalho local; comentário dizendo que a decisão é o banco)
- Modify: `scripts/importar-planilha.ts` (grava `dono = script:<host>:<pid>` e o pulso confere `dono`)
- Test: `scripts/verificar-dois-servidores-e2e.ts`, `scripts/verificar-importacao-segundo-plano-e2e.ts` (regressão)

**Interfaces:**
- Consumes: `instancia`, `nomeInstancia`, `sqlTomarPosse`, `sqlDonoVivo`, `iniciarPulso` (Task 1).
- Produces: `tomarAplicacao(importId: string): Promise<Posse | null>` (antes `boolean`); `reconhecerInterrompida` inalterada na assinatura, mas só marca ERRO_APLICACAO quando `not <sqlDonoVivo>` além das condições atuais de `trava_ate`.

- [ ] **Step 1: Escrever os casos e2e (falhando)** no roteiro de dois servidores:
  - "importação aplicada em A, andamento lido em B a cada 3 s até o fim → status final APLICADA e nada desfeito" (compara contagem de conexos antes/depois).
  - "matar A no meio da aplicação → B só marca ERRO_APLICACAO depois do prazo (20 s no teste) e o desfazer automático deixa a base como antes".
  - "reiniciar A (mesmo `SG_NOME_INSTANCIA`) no meio → o novo A recupera em < 70 s sem esperar o prazo".
  - "liberar a trava pela Administração (dono = null) durante a aplicação → A aborta e o status não vira APLICADA".
  - "banco indisponível 30 s no meio (derrubar o container `sgconexos-sql` com `docker pause/unpause`) com `SG_PRAZO_DONO_MS=120000` → a aplicação termina APLICADA e B não interfere".
- [ ] **Step 2: Rodar** o roteiro → os casos novos falham (B marca a carga como órfã).
- [ ] **Step 3: Implementar** — `tomarAplicacao` grava `status='APLICANDO', trava_ate=TRAVA_SEM_FIM, ${sqlTomarPosse('@p2')}` e devolve `iniciarPulso("conexos_import","id",id)`; `reconhecerInterrompida` acrescenta `and not ${sqlDonoVivo('@p3','@p4')}` ao `where`; o `update` final para APLICADA passa a exigir `status='APLICANDO' and dono=@eu`; `executarAplicacao` checa `posse.sinal.aborted` entre lotes e, abortada, termina sem gravar status final; `posse.soltar()` no `finally`. `lerTrava` não muda de saída.
- [ ] **Step 4: Rodar** o roteiro de dois servidores e `verificar-importacao-segundo-plano-e2e.ts` (um servidor) → PASS.
- [ ] **Step 5: Commit** — `Versao 1.4.36: aplicacao de importacao com dono`.

### Task 3: Desfazer, desfazer automático, cancelamento e varredura

**Files:**
- Modify: `src/lib/conexos/import-desfazer.ts` (`tomarDesfazer`, `estaSendoDesfeita`, `seNinguemDesfaz`)
- Modify: `src/lib/conexos/import-recuperacao.ts` (`desfazerCargaInterrompida`, `retomarDesfazer`, `varrer` dentro de `comTravaDoBanco("sgconexos-varredura-importacao")`)
- Modify: `src/lib/conexos/import-cancelar.ts` (`terminarCancelamento`, `terminarCancelamentosPendentes`)
- Modify: `src/lib/conexos/import-actions.ts:437,463` (usar a posse em vez de `estaSendoDesfeita`)
- Test: roteiro de dois servidores; `verificar-desfazer-pela-tela-e2e.ts` (regressão)

**Interfaces:**
- Consumes: Task 1.
- Produces: `seNinguemDesfaz<R>(importId: string, fn: (posse: Posse) => Promise<R>): Promise<R | undefined>` — toma posse com `update conexos_import set ${sqlTomarPosse} where id=@p0 and not ${sqlDonoVivo}`; 0 linhas → `undefined`; senão roda `fn` com pulso e solta no fim. `estaSendoDesfeita(importId): Promise<boolean>` (vira assíncrona: consulta `sqlDonoVivo`). `tomarDesfazer` continua com a mesma assinatura, mas recusa DESFAZENDO com dono vivo de outro.
- Os contadores `retomadas`/`recusadas` continuam por processo (chamada do plano: com 2 máquinas o teto vira 5 por máquina, aceitável; a mensagem gravada na carga já evita repetir o aviso).

- [ ] **Step 1: Casos e2e (falhando):** "Desfazer clicado em A e em B ao mesmo tempo → um desfaz, o outro recebe a recusa de 'já está sendo desfeita'"; "carga DESFAZENDO viva em A → varredura de B não retoma"; "matar A no meio do desfazer → B retoma depois do prazo e termina"; "cancelamento em A + varredura de B → nada é apagado duas vezes (sem erro de deadlock em Erros)".
- [ ] **Step 2: Rodar** → falham.
- [ ] **Step 3: Implementar** conforme Interfaces; `terminarCancelamentosPendentes` só pega `status='CANCELANDO' and not ${sqlDonoVivo}` e toma posse antes de apagar.
- [ ] **Step 4: Rodar** roteiro de dois servidores + `verificar-desfazer-pela-tela-e2e.ts` → PASS.
- [ ] **Step 5: Commit** — `Versao 1.4.36: desfazer, cancelar e varredura com dono`.

### Task 4: Conferência e carga corrigida

**Files:**
- Create: `src/db/migrations/056-conferencia-arquivo.sql` (tabela `conferencias_arquivo (conferencia_id PK/FK on delete cascade, conteudo VARBINARY(MAX), nome NVARCHAR(260))`; `arquivo_tmp` deixa de ser usado, a coluna fica)
- Modify: `src/lib/conexos/conferencia/em-execucao.ts` (`estaRodando` e `estadoReal` passam a receber `dono`/`vivo` da linha lida), `recuperacao.ts` (prazo + `comTravaDoBanco("sgconexos-recuperar-conferencias")`), `rota.ts:51-111`, `execucao.ts:180-222`, `acoes.ts:81-199`, `carga-corrigida.ts:367-408`
- Test: roteiro de dois servidores; `verificar-conferencia-e2e.ts` (regressão)

**Interfaces:**
- Consumes: Task 1.
- Produces: `estadoReal<S>(linha: { status: S; mensagem: string | null; vivo: boolean }, emAndamento: readonly S[])` — "parada" = em andamento e `!vivo`; `vivo` vem de `case when ${sqlDonoVivo} then 1 else 0 end as vivo` nas consultas. "Uma por vez" = `exists(... where status in (<andamento>) and ${sqlDonoVivo})` no banco.

- [ ] **Step 1: Casos e2e (falhando):** "conferência rodando em A, lista/detalhe lidos em B → em andamento, nunca ERRO"; "segunda conferência pedida em B enquanto A roda → recusada pela regra uma por vez"; "B sobe durante conferência de A → `conferencias_sp` intacta e resultado igual ao de uma máquina"; "conferência para em COLUNAS em A, colunas respondidas em B → conclui".
- [ ] **Step 2: Rodar** → falham.
- [ ] **Step 3: Implementar** — envio grava a planilha em `conferencias_arquivo`; `responderColunas` lê de lá; conclusão/cancelamento/recuperação apagam a linha; posse + pulso na execução da conferência e da carga corrigida.
- [ ] **Step 4: Rodar** roteiro + `verificar-conferencia-e2e.ts` → PASS.
- [ ] **Step 5: Commit** — `Versao 1.4.36: conferencia com dono e planilha no banco`.

### Task 5: Zerar carga e recálculo pendente

**Files:**
- Modify: `src/lib/admin/zerar-carga.ts` (`PROCESSO` → `instancia()`; `iniciarZeragem` grava `dono`/`vivo_ate` e mantém pulso; `recuperarZeragem` só marca FALHOU com `not ${sqlDonoVivo}`)
- Modify: `src/lib/conexos/recalculo-pendente.ts` (dentro de `comTravaDoBanco("sgconexos-recalculo-pendente")`)
- Test: roteiro de dois servidores

**Interfaces:** Consumes Task 1. A coluna `processo` continua sendo gravada (compatibilidade de leitura), mas a decisão usa `dono`.

- [ ] **Step 1: Casos e2e (falhando):** "zeragem rodando em A, B sobe → status continua EXECUTANDO e a importação segue travada"; "matar A no meio → B marca FALHOU depois do prazo"; "recálculo pendente com as duas subindo juntas → `recalculos_pendentes` atendido uma vez (log `recalculo_pendente.inicio` em uma só)".
- [ ] **Step 2: Rodar** → falham.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** → PASS.
- [ ] **Step 5: Commit** — `Versao 1.4.36: zeragem com dono e recalculo unico`.

### Task 6: Exportações no banco

**Files:**
- Create: `src/db/migrations/057-exportacoes.sql` (`exportacoes`: id, user_id, login, situacao, linhas, total, bytes, erro, baixada, pedida_em, terminada_em, consulta NVARCHAR(MAX), colunas NVARCHAR(MAX), dono, vivo_ate; `exportacoes_arquivo`: exportacao_id FK cascade, parte INT, conteudo VARBINARY(MAX), PK (exportacao_id, parte))
- Modify: `src/lib/conexos/exportacao-tarefas.ts` (reescrita sobre o banco), `src/lib/conexos/rota-exportacao.ts:45` (download em streaming parte a parte)
- Test: `scripts/verificar-exportacao-servidor-e2e.ts` (regressão), roteiro de dois servidores

**Interfaces:**
- Consumes: Task 1.
- Produces (assinaturas mantidas, agora assíncronas): `iniciarExportacao(...)` (igual), `listarExportacoes(userId): Promise<ExportacaoDeConexos[]>`, `cancelarExportacao(userId, id): Promise<void>` (grava `situacao='CANCELANDO'`; o pulso da dona vê e aborta), `arquivoDaExportacao(userId, id): Promise<{ nome: string; bytes: number; partes: AsyncIterable<Buffer> } | null>`. Parte = 4 MB. Fila global: só gera se `not exists(... situacao='GERANDO' and ${sqlDonoVivo})`; senão fica `NA_FILA` e é pega pelo próximo pulso de quem estiver livre. Faxina em `comTravaDoBanco("sgconexos-faxina-exportacoes")` a cada 5 min.

- [ ] **Step 1: Casos e2e (falhando):** "exportação de 50 mil linhas pedida em A, listada e baixada em B → arquivo abre e tem as 50 mil linhas"; "cancelar em B a exportação gerando em A → situação CANCELADA em ≤ 70 s"; "duas exportações (pessoas diferentes) pedidas em A e B → geram uma depois da outra"; "exportação de 168 mil linhas baixada → memória do processo não passa de +100 MB durante o download (medir `process.memoryUsage().rss` via log)".
- [ ] **Step 2: Rodar** → falham.
- [ ] **Step 3: Implementar**; remover o `rm(PASTA, recursive)` da primeira exportação.
- [ ] **Step 4: Rodar** roteiro + `verificar-exportacao-servidor-e2e.ts` → PASS.
- [ ] **Step 5: Commit** — `Versao 1.4.36: exportacoes guardadas no banco`.

### Task 7: Presença e avisos em tempo real pelo banco

**Files:**
- Create: `src/db/migrations/058-presenca-eventos.sql` (`presenca`: sessao_id PK, user_id, onde NVARCHAR(400), celula NVARCHAR(400) NULL, visto_em; `eventos`: id BIGINT IDENTITY PK, origem NVARCHAR(80), alvo NVARCHAR(20) ('todos'|'usuarios'|'perfil'), alvos NVARCHAR(MAX) NULL, evento NVARCHAR(100), dados NVARCHAR(MAX) NULL, criado_em)
- Create: `src/lib/eventos/ponte-banco.ts`
- Modify: `src/lib/conexos/presenca-registro.ts` (`sincronizar`, `sair`, `donoDaCelula` sobre a tabela, vivos = `visto_em > dateadd(second,-30,...)`), `src/lib/eventos/hub.ts` (`publicarParaUsuarios/Todos/Perfil` também gravam em `eventos`)
- Test: roteiro de dois servidores; `verificar-presenca-e2e.ts`, `verificar-permissoes-online-e2e.ts` (regressão)

**Interfaces:**
- Produces: `iniciarPonte(): void` (uma vez por processo; `setInterval` de 2 s consultando `select ... from eventos where id > @ultimo and origem <> @eu order by id`, entrega local pelas funções internas do hub sem regravar; `@ultimo` começa no `max(id)` da subida; faxina de >1 h dentro de `comTravaDoBanco`). Chamada a partir de `src/server.ts` junto das outras rotinas de subida.

- [ ] **Step 1: Casos e2e (falhando):** "usuário 1 em A ocupa célula, usuário 2 em B vê a célula ocupada (`donoDaCelula`) em ≤ 12 s"; "coluna criada em A → cliente SSE conectado em B recebe o evento em ≤ 5 s"; "permissão alterada em A → sessão em B é avisada em ≤ 5 s".
- [ ] **Step 2: Rodar** → falham.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** roteiro + regressões → PASS.
- [ ] **Step 5: Commit** — `Versao 1.4.36: presenca e eventos entre servidores`.

### Task 8: Login, sessão e diagnóstico

**Files:**
- Create: `src/db/migrations/059-login-ip-servidor.sql` (`tentativas_login_ip`: ip NVARCHAR(64) PK, falhas INT, desde DATETIMEOFFSET; `erros_sistema.servidor NVARCHAR(80) NULL`)
- Modify: `src/lib/auth/limite-por-ip.ts` (contador no banco, mesma regra 20/15 min; `ipDoCliente` confia em `X-Forwarded-For` também quando o IP direto está em `SG_PROXIES_CONFIAVEIS`, lista de IPs/CIDRs separada por vírgula)
- Modify: `src/lib/auth/sessao.ts:96` (`expira_em = dateadd(millisecond, DURACAO_MS, sysdatetimeoffset())` no SQL)
- Modify: `src/lib/log.ts:160`, `src/lib/segredos.ts:113`, `src/db/versao-do-banco.ts:82`, `installer/backup-rotina.mjs:240` (gravar `servidor = nomeInstancia()` quando a coluna existir) e a tela de Erros (coluna "Servidor")
- Modify: `src/config/variaveis-ambiente.ts` (`SG_PROXIES_CONFIAVEIS`)
- Test: `src/lib/auth/limite-por-ip.test.ts` (novo), `verificar-login-e2e.ts` (regressão), roteiro de dois servidores

**Interfaces:** `esperaDoIp(ip): Promise<number | null>`, `registrarFalhaDoIp(ip): Promise<void>` (viram assíncronas; ajustar quem chama). `ipConfiavel(direto: string, lista: string): boolean` exportada para teste.

- [ ] **Step 1: Testes de unidade (falhando):** `ipConfiavel("10.1.2.3","10.1.0.0/16")===true`; `ipConfiavel("10.2.0.1","10.1.0.0/16")===false`; `ipConfiavel("127.0.0.1","")===true`; `ipConfiavel("::ffff:10.1.2.3","10.1.2.3")===true`; `ipDoCliente` com direto `10.1.2.3`, lista `10.1.2.3` e `X-Forwarded-For: 200.1.1.1, 10.9.9.9` devolve `10.9.9.9` (último, como hoje).
- [ ] **Step 2: Caso e2e (falhando):** "20 senhas erradas alternando A e B com o mesmo IP → a 21ª é recusada nas duas".
- [ ] **Step 3: Rodar** → falham.
- [ ] **Step 4: Implementar.**
- [ ] **Step 5: Rodar** unidade + roteiro + `verificar-login-e2e.ts` → PASS.
- [ ] **Step 6: Commit** — `Versao 1.4.36: limite de login, sessao e servidor nos erros`.

### Task 9: Backup, migrações e instalador

**Files:**
- Modify: `installer/backup-rotina.mjs` (`main`: dentro de `sp_getapplock 'sgconexos-backup'` com timeout 0; antes de fazer, lê/grava `tarefas_avulsas` chave `backup-diario` com a data de hoje no relógio do banco; já feito hoje → sai com código 0 e só log `backup.ja_feito_hoje`, sem `erros_sistema`)
- Modify: `installer/db-setup.mjs:371-520` (backup antes de migrar + lote de migrações dentro de `sp_getapplock 'sgconexos-migracoes'` com `@LockTimeout = 600000`, numa transação de sessão dedicada; reler `schema_migrations` depois de obter a trava)
- Modify: `installer/sgconexos.iss` (instalação nova: campo opcional "Chave de segredos de outra instalação (deixe em branco para gerar)", validado como 64 hex; se preenchido, grava no `.env` em vez de gerar)
- Modify: `docs/instalacao-producao.md` (seção "Dois servidores atrás de um balanceador": copiar `SG_CHAVE_SEGREDOS` da máquina 1; informar de novo o segredo do SSO e a senha do e-mail; `SG_NOME_INSTANCIA` diferente em cada máquina se tiverem o mesmo nome; `SG_PROXIES_CONFIAVEIS` com o IP do NetScaler quando não houver nginx/IIS local; procedimento de atualização: parar as duas → atualizar 1 → atualizar 2 → subir as duas)
- Test: `scripts/verificar-backup-e2e.ts` (acrescentar caso), roteiro de dois servidores

- [ ] **Step 1: Casos (falhando):** "backup-rotina executada duas vezes em paralelo → um arquivo novo, zero linhas novas em `erros_sistema` de origem Backup com nível erro"; "db-setup (só a etapa de migrações, função exportada) chamado em paralelo com uma migração pendente de teste → aplicada uma vez, as duas chamadas terminam sem erro".
- [ ] **Step 2: Rodar** → falham.
- [ ] **Step 3: Implementar** (scripts + `.iss` + guia).
- [ ] **Step 4: Rodar** casos → PASS; compilar o instalador (`ISCC installer/sgconexos.iss`) sem erro.
- [ ] **Step 5: Commit** — `Versao 1.4.36: backup e migracoes unicos, chave no instalador, guia`.

### Task 10: Fechamento da versão

**Files:**
- Create: `docs/versao-1-4-36.md` (no formato de `docs/versao-1-4-35.md`; Migração de banco: Sim (055–059); seção "Dois servidores"; o que o administrador precisa fazer no PRD)
- Modify: versão via `npm run versao` (processo de versão do projeto)

- [ ] **Step 1:** Rodar a suíte completa: `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run check:pacote`, `npm run check:env`, `npm run check:versao`, e os roteiros `verificar-dois-servidores-e2e.ts`, `verificar-importacao-segundo-plano-e2e.ts`, `verificar-desfazer-pela-tela-e2e.ts`, `verificar-conferencia-e2e.ts`, `verificar-exportacao-servidor-e2e.ts`, `verificar-presenca-e2e.ts`, `verificar-login-e2e.ts`, `verificar-backup-e2e.ts` → tudo verde.
- [ ] **Step 2:** Escrever `docs/versao-1-4-36.md` e rodar `npm run versao`.
- [ ] **Step 3: Commit** — `Versao 1.4.36: versao e notas`. PR, CI, instalador, SHA no guia e release seguem o processo de versão do projeto **depois** da instalação no QAS com dois processos, combinada com o Rafael.
