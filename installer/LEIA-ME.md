# Instalador do SGConexos (Windows / Inno Setup)

Gera um `setup.exe` que instala o sistema no servidor do cliente como um
**Serviço do Windows** — sem janela de console, com auto-start no boot e
reinício automático em caso de falha. O Node.js vai **embutido**; o cliente não
precisa instalar nada além do SQL Server.

## Pré-requisitos no PC que MONTA o instalador (não é o servidor do cliente)

- Node.js + npm (para o build e o `npm ci`).
- **Inno Setup 6** — https://jrsoftware.org/isdl.php (grátis). É ele que compila o `.iss`.
- Internet (baixa o Node 20 e o NSSM uma vez, guardados em `installer\bin\`).

## Como gerar o setup.exe

```powershell
# a partir da raiz do projeto
pwsh installer\montar-payload.ps1
& "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" installer\sgconexos.iss
```

O `setup.exe` sai em `installer\Output\`.

## O que o instalador faz no servidor do cliente

1. Copia o app para `C:\Program Files\SGConexos` (com `node.exe` 20 e `nssm.exe`).
2. **Assistente** coleta: conexão do SQL Server (host/porta/banco/usuário/senha),
   porta HTTP e SMTP (opcional). Grava o `.env`.
3. Roda `db-setup.mjs`: cria o banco se não existir, aplica o schema (`init.sql`),
   as migrations (registrando em `schema_migrations`) e os **cadastros básicos**
   (`seed-config.sql` — funções, situações de pagamento, índices, moedas…).
   Idempotente: reaplicar repõe o que faltar sem tocar no que o cliente editou.
4. Registra e inicia o **Serviço do Windows** `SGConexos` (auto-start, restart em
   falha, logs em `logs\`, heap de 8 GB via `NODE_OPTIONS`).
5. Abre a porta HTTP no **firewall** do Windows.

Primeiro acesso: usuário **admin**, senha **admin123\*** — o sistema **exige a
troca** no primeiro login.

Desinstalar (Painel de Controle → Programas): para e remove o serviço, apaga a
regra de firewall e os arquivos. **O banco de dados NÃO é apagado.**

## Requisitos no servidor do cliente

- Windows Server 2016+ (ou Windows 10/11 Pro), 64-bit, acesso administrativo.
- **SQL Server 2016+** já instalado e acessível (ver `docs/guia-instalacao-requisitos.md`).
  Instalar o SQL Express pelo próprio instalador é um item futuro.

## Atualização de versão

Rode o `setup.exe` novo por cima: ele atualiza os arquivos e o `db-setup.mjs`
aplica só as migrations que faltarem (o schema não é recriado). **Faça backup do
banco antes** (ver `docs/operacao-deploy.md`).

## Assinatura de código (evita o aviso do SmartScreen)

Sem assinar, o Windows mostra "editor desconhecido". Com um **certificado de
assinatura de código** (`.pfx`), gere um instalador assinado (setup **e**
desinstalador) passando `/DSIGN` e o sign tool ao compilar — ver o comentário no
topo de `sgconexos.iss`. Sem `/DSIGN`, compila normal, sem assinar.

## Testar antes do cliente

Ver **`TESTE.md`** (roteiro ponta a ponta numa VM) e **`verificar-instalacao.ps1`**
(confere serviço, health, firewall e logs automaticamente após instalar).

## Estrutura

| Arquivo | Papel |
|---|---|
| `sgconexos.iss` | Script Inno Setup (assistente, serviço, firewall, assinatura opcional) |
| `montar-payload.ps1` | Monta `payload\` (app + node_modules prod **podado** + Node 20 + NSSM + db) |
| `db-setup.mjs` | Setup do banco em Node puro (schema + migrations), testado |
| `verificar-instalacao.ps1` | Confere a instalação no servidor (serviço/health/firewall/logs) |
| `TESTE.md` | Roteiro de teste ponta a ponta numa VM |
| `bin\`, `payload\`, `Output\` | Artefatos de build (não versionados) |

> O `montar-payload.ps1` **poda** os pacotes de build que o TanStack lista como
> dependência mas o runtime compilado não usa (vite, tsx, prettier, plugins…) —
> ~70 MB a menos. Testado: o servidor sobe e renderiza igual sem eles.

## Pendências (versões futuras)

- Opção de o instalador **instalar o SQL Server Express** (hoje assume que já existe).
- Coletar o **admin inicial** no assistente (hoje usa o `admin` padrão com troca forçada).

> **HTTPS/TLS saiu desta lista.** Quem precisa publicar o sistema com
> certificado e nome DNS usa o **kit de instalação manual** (`installer/manual/`),
> que põe o nginx na frente como proxy reverso. Os dois caminhos convivem e
> compartilham `payload` e `db-setup.mjs`; o `setup.exe` segue sendo o caminho
> simples, em HTTP interno.
