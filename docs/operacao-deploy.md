# Roteiro de deploy e operação — SGConexos

Roteiro **interno** (time de desenvolvimento): instalar a partir do código,
atualizar, monitorar e diagnosticar. O documento entregue a quem instala no
cliente é o `docs/guia-instalacao.md` (PDF anexado a cada release).

> Versão do sistema: campo `version` do `package.json` e `src/lib/version.ts`
> (exibida no login e no rodapé da barra lateral). Mantenha os dois iguais a cada
> release.

---

## 1. Requisitos no servidor

- **Windows** com **Node.js 20 LTS** (o `package.json` exige `>=20`).
- **SQL Server 2016+** acessível (local ou em rede), com um login SQL dedicado
  (recomendado `db_owner` apenas no banco do sistema — evite `sa`).
- Porta HTTP livre (padrão **3000**, configurável por `PORT`).

## 2. Configuração (`.env`)

Copie `.env.example` para `.env` e preencha. Variáveis obrigatórias
(o servidor **recusa subir** sem elas, com mensagem clara):

- `SQLSERVER_DATABASE`, `SQLSERVER_USER`, `SQLSERVER_PASSWORD`

Demais (host, porta, encrypt, timeout, SMTP, heap) estão documentadas com
default no próprio `.env.example`. Em app e banco **em servidores separados**,
use `SQLSERVER_TRUST_CERT=false` com certificado válido.

## 3. Instalação nova

```powershell
npm ci                      # instala exatamente o lockfile (reprodutível)
npm run build               # gera dist/
npm run db:init             # cria o schema completo (init.sql)
npm run db:migrate          # migrations + cadastros básicos (seed-config.sql)
npm start                   # sobe em http://localhost:3000
```

O `db:migrate` termina aplicando os **cadastros básicos** — Funções, Situações
de pagamento, Índices, Moedas, Países, Tipos de obra, Tipos de solicitação e
Origem de despesa. É o mesmo `seed-config.sql` que o `db-setup.mjs` da
instalação aplica, para os dois caminhos produzirem a mesma base. Sem ele o
sistema sobe com as listas vazias, e uma Função sem a marca `considerar` faz o
RF007 calcular errado **sem dar erro**.

> Não confunda com `npm run db:seed`, que é dado de **demonstração** (pessoas,
> contratos, produtos, conexos) e não deve rodar em produção.

Primeiro acesso: **admin / admin123\*** — o sistema **exige troca de senha** no
primeiro login. Troque imediatamente.

## 4. Atualização de versão (deploy incremental)

> ⚠️ **Faça backup do banco ANTES de migrar** (passo 4.1). Não há rollback de
> migration — a recuperação é restaurar o backup.

### 4.1 Backup obrigatório

```sql
BACKUP DATABASE [sgconexos]
  TO DISK = 'C:\Backups\sgconexos_pre_deploy.bak'
  WITH INIT, CHECKSUM, COMPRESSION;
```

### 4.2 Aplicar

```powershell
git pull                    # ou copiar a nova versão dos arquivos
npm ci
npm run build
npm run db:migrate          # só aplica o que faltar; idempotente
# Se 005/006 entraram agora e já há dados, recalcular as colunas materializadas:
npx tsx --env-file=.env scripts/recalcular-conexos.ts
```

Reinicie o serviço (seção 5).

### 4.3 Conferência pós-deploy

```powershell
npm run check:rf007                                   # paridade do cálculo TS × T-SQL
npx tsx --env-file=.env scripts/verificar-autorizacao.ts
```

- Abrir `http://localhost:3000/health` → deve responder `{"status":"ok","version":"..."}`.
- Login funciona e a **versão** aparece no rodapé da barra lateral.

## 4.4 Instalação atrás de proxy reverso (nginx ou IIS)

Quando a TI do cliente publica o sistema por **nginx** ou **IIS** (HTTPS, nome DNS,
padronização com os demais sistemas da casa), o caminho é o **kit de instalação
manual**, não o `setup.exe`:

```powershell
pwsh installer\manual\montar-kit.ps1     # gera o ZIP autocontido
```

O procedimento entregue ao cliente é `installer/manual/PROCEDIMENTO-INSTALACAO.md`.
Dois pontos que valem para qualquer proxy à frente deste sistema:

- **`HOST=127.0.0.1` no `.env`** — sem isso a porta da aplicação continua
  alcançável pela rede e dá para contornar o proxy (e com ele o HTTPS).
- **Quatro ajustes obrigatórios no proxy** — `client_max_body_size`,
  `proxy_read_timeout`, `proxy_buffering off` e `X-Forwarded-Proto`. Os três
  primeiros quebram importação/exportação; o quarto faz o cookie de sessão
  perder a marca `Secure` em silêncio. Detalhes na seção 5.6 do procedimento
  (nginx) e, para IIS, na 5.7 e em `installer/manual/iis/web.config`.

Para o IIS há o `installer/manual/iis/configurar-iis.ps1` (também instalado pelo
`setup.exe` em `<pasta>\iis\`): faz URL Rewrite/ARR, `appcmd`, pool, site,
bindings e certificado, testa pelo IIS e só então grava `HOST=127.0.0.1` e
fecha a porta. É a seção 5 do `docs/guia-instalacao.md`.

## 5. Rodar como Serviço do Windows (NSSM)

Sem serviço, o app não sobe no boot, não reinicia em queda e morre no logoff.
Use o [NSSM](https://nssm.cc) (copie `nssm.exe` para o servidor):

```powershell
# Instala o serviço apontando para o Node e o start-server.mjs
nssm install SGConexos "C:\Program Files\nodejs\node.exe" "C:\sgconexos\start-server.mjs"
nssm set SGConexos AppDirectory "C:\sgconexos"
# Reinício automático em caso de queda
nssm set SGConexos AppExit Default Restart
nssm set SGConexos AppRestartDelay 5000
# Logs do serviço (além dos logs/ que o app já grava) com rotação por tamanho
nssm set SGConexos AppStdout "C:\sgconexos\logs\servico-out.log"
nssm set SGConexos AppStderr "C:\sgconexos\logs\servico-err.log"
nssm set SGConexos AppRotateFiles 1
nssm set SGConexos AppRotateBytes 10485760

nssm start SGConexos
```

> **Heap:** rodando sob serviço, prefira passar o heap direto ao Node em vez do
> re-exec interno. Defina no NSSM `AppParameters` incluindo
> `--max-old-space-size=8192` **antes** do caminho do script, ou a variável de
> ambiente `NODE_OPTIONS=--max-old-space-size=8192`, e
> `__SG_HEAP_RAISED=1` para o `start-server.mjs` não relançar o processo.

Parar/atualizar: `nssm stop SGConexos` (o app encerra de forma graciosa em
SIGTERM). **Não pare o serviço durante uma importação em massa.**

## 6. Logs

- O app grava tudo do console em `logs/sgconexos-AAAA-MM-DD.log`, com rotação
  automática ao passar de 10 MB. É o primeiro lugar a olhar num erro de produção.
- Se rodar sob NSSM, há também `logs/servico-out.log` / `servico-err.log`.

## 7. Health check

`GET /health` (sem autenticação) devolve `200` com versão e uptime enquanto o
processo está no ar. Use num monitor externo ou load balancer para saber que o
sistema responde.

## 8. Backup e retenção (recorrente)

- Agende `BACKUP DATABASE` diário (SQL Agent Job ou Tarefa Agendada com
  `sqlcmd`), com `CHECKSUM`, e **teste o restore** periodicamente — backup que
  nunca foi restaurado não é backup.
- Faça backup manual **antes de cada importação em massa** (a aplicação da carga
  **não é atômica**: uma queda no meio deixa dado parcial; ver a Auditoria e o
  "Desfazer" da carga).

## 9. Troubleshooting

| Sintoma | Causa provável | Ação |
|---|---|---|
| `[boot] Configuração incompleta` | falta variável no `.env` | preencher as SQLSERVER_\* (seção 2) |
| Serviço não sobe | Node errado, porta ocupada, `.env` ausente | ver `logs/servico-err.log`; conferir `node -v` (≥20) e a porta |
| Login mostra erro de conexão | SQL Server fora ou credencial errada | testar conexão; conferir host/porta/encrypt no `.env` |
| "Muitas tentativas de acesso" | 5 senhas erradas no mesmo login | aguardar 15 min ou reiniciar o serviço |
| `Failed to fetch dynamically imported module` após atualizar | página velha em cache pedindo chunk novo | recarregar com Ctrl+F5; o servidor já manda `no-cache` no HTML |
| Cálculo divergente após importar | colunas materializadas desatualizadas | `npm run check:rf007`; se acusar, `recalcular-conexos.ts` |
| Importação travada em "Aplicando" | queda no meio da aplicação | status fica `ERRO_APLICACAO`; usar o "Desfazer" da carga na Auditoria, **não** reimportar |

## 10. Limitações conhecidas (v1.0)

- **Aplicação de importação não é atômica** (fases commitam em separado). A trava
  de concorrência impede aplicar duas vezes e marca `ERRO_APLICACAO` em falha; a
  recuperação de carga parcial é o "Desfazer", não repetir.
- **Valores monetários em `FLOAT`.** O arredondamento por linha é centralizado e
  validado (`check:rf007`); somas muito grandes podem divergir em centavos.
  Migração para `DECIMAL` fica para uma versão futura, com revalidação da paridade.
- **Rate limit de login em memória** (instância única). Reiniciar o serviço zera
  a contagem.
