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
3. Roda `db-setup.mjs`: cria o banco se não existir, aplica o schema (`init.sql`)
   e as migrations, registrando em `schema_migrations`. Idempotente.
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

## Estrutura

| Arquivo | Papel |
|---|---|
| `sgconexos.iss` | Script Inno Setup (assistente, serviço, firewall) |
| `montar-payload.ps1` | Monta `payload\` (app + node_modules prod + Node 20 + NSSM + db) |
| `db-setup.mjs` | Setup do banco em Node puro (schema + migrations), testado |
| `bin\`, `payload\`, `Output\` | Artefatos de build (não versionados) |

## Pendências (versões futuras)

- Opção de o instalador **instalar o SQL Server Express** (hoje assume que já existe).
- **HTTPS/TLS** (proxy reverso IIS ou certificado) — hoje HTTP interno.
- Coletar o **admin inicial** no assistente (hoje usa o `admin` padrão com troca forçada).
