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

**Telas do assistente, na ordem:**

1. **Instalação existente** — só aparece se houver uma. O instalador procura o
   serviço `SGConexos` (e a pasta que ele aponta, via `AppDirectory` do NSSM), a
   entrada de desinstalação de um `setup.exe` anterior e as pastas conhecidas.
   Oferece **atualizar** (mesma pasta, mantém o `.env`) ou **remover e instalar
   do zero**. O banco nunca é apagado. Os dados de conexão do `.env` encontrado
   pré-preenchem as telas seguintes — menos a senha, que é sempre redigitada.
2. **Pasta de instalação** — qualquer disco local, com o espaço livre de cada
   unidade à vista. Recusa unidade de rede, mapeada ou removível: o serviço roda
   como Sistema Local e não enxerga mapeamento de usuário, então a instalação
   terminaria e o sistema não subiria.
3. **Onde fica o banco** — nesta máquina ou em outro servidor da rede.
4. **Servidor** — nome/IP, instância padrão (porta) ou nomeada, e se aceita
   certificado autoassinado (`SQLSERVER_TRUST_CERT`).
5. **Usuário e senha** do login SQL.
6. **Nome do banco** e se ele **deve ser criado** ou **já existe** (esta segunda
   opção grava `SQLSERVER_CRIAR_BANCO=false` e o `db-setup` nem acessa o
   `master` — é o caso em que o DBA entrega o banco pronto com db_owner).
7. **Teste de conexão** — obrigatório antes de avançar (há um "continuar mesmo
   assim" para quando a liberação vem depois). Confere, nesta ordem: resolução
   do nome, porta TCP, autenticação, versão mínima (2016) e a permissão exata
   que a opção escolhida exige.
8. **Aplicação** — porta HTTP e se o acesso é direto ou atrás do nginx. Atrás do
   nginx grava `HOST=127.0.0.1` e **não** abre a porta no firewall.
9. **E-mail (SMTP)** — opcional.
10. **Resumo** de tudo antes de qualquer alteração na máquina.

**Depois do "Instalar":** para o serviço e espera ele parar (senão o `node.exe`
fica em uso e a cópia falha) → remove a instalação anterior, se for o caso →
copia os arquivos → grava o `.env` e **restringe o acesso a ele** com `icacls`
(Administradores e SYSTEM; fora de "Arquivos de Programas" a pasta herdaria
permissão de leitura para qualquer usuário, e o `.env` tem a senha do banco) →
roda o `db-setup.mjs` **verificando o resultado** → recria a regra de firewall →
recria e inicia o serviço, confirmando que ele entrou em execução.

O `db-setup.mjs` cria o banco (se permitido), aplica o schema (`init.sql`), as
migrations (registrando em `schema_migrations`) e os **cadastros básicos**
(`seed-config.sql` — funções, situações de pagamento, índices, moedas…).
Idempotente: reaplicar repõe o que faltar sem tocar no que o cliente editou.

> **Nada mais falha em silêncio.** Antes, `db-setup` e `nssm install` rodavam
> como itens de `[Run]` com `runhidden` e sem verificação de código de saída: numa
> máquina que já tinha o serviço `SGConexos` (instalação manual, por exemplo), o
> `nssm install` falhava, o instalador dizia "concluído" e o serviço continuava
> rodando a instalação **antiga**. Por isso essas etapas vivem no `[Code]`.

Primeiro acesso: usuário **admin**, senha **admin123\*** — o sistema **exige a
troca** no primeiro login.

Desinstalar (Painel de Controle → Programas): para e remove o serviço, apaga a
regra de firewall e os arquivos, e **pergunta se deve manter o `.env`** (mantido,
uma reinstalação futura já vem preenchida). **O banco de dados NÃO é apagado.**

## Requisitos no servidor do cliente

- Windows Server 2016+ (ou Windows 10/11 Pro), 64-bit, acesso administrativo.
- **SQL Server 2016+** já instalado e acessível (ver `docs/guia-instalacao-requisitos.md`).
  Instalar o SQL Express pelo próprio instalador é um item futuro.

## Atualização de versão

Rode o `setup.exe` novo por cima e escolha **"Atualizar a instalação existente"**
na primeira tela: ele para o serviço, atualiza os arquivos na mesma pasta,
mantém o `.env` e o `db-setup.mjs` aplica só as migrations que faltarem (o schema
não é recriado). Funciona também sobre uma **instalação manual** (`C:\SGConexos`),
que não aparece em "Adicionar ou remover programas" e é detectada pelo serviço.
Não há backup automático da pasta anterior. **Faça backup do banco antes**
(ver `docs/operacao-deploy.md`).

> Para trocar a pasta ou o disco, use **"Remover a instalação anterior e instalar
> do zero"** — atualizar mantém a pasta de propósito, para não deixar duas cópias
> na máquina com o serviço apontando para a errada.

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
| `sgconexos.iss` | Script Inno Setup (assistente, serviço, firewall, assinatura opcional). **UTF-8 com BOM** — sem o BOM o Inno lê como ANSI e todo texto acentuado das telas sai embaralhado |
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
