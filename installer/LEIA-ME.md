# Instalador do SGConexos (Windows / Inno Setup)

Gera um `setup.exe` que instala o sistema no servidor do cliente como um
**Serviço do Windows** — sem janela de console, com auto-start no boot e
reinício automático em caso de falha. O Node.js vai **embutido**; o cliente não
precisa instalar nada além do SQL Server.

## Pré-requisitos no PC que MONTA o instalador (não é o servidor do cliente)

- Node.js + npm (para o build e o `npm ci`).
- **Inno Setup 6** — https://jrsoftware.org/isdl.php (grátis). É ele que compila o `.iss`.
- Internet (baixa o Node 24 e o NSSM uma vez, guardados em `installer\bin\`).

## Subir a versão antes de gerar

```bash
npm run versao 1.0.3     # package.json + src/lib/version.ts + sgconexos.iss
npm run check:versao     # confere que os três ficaram iguais
```

O `package.json` é a fonte; os outros dois são derivados. Eles já divergiram uma
vez neste projeto (`1.0.01` contra `1.0.1`), e desde a 1.0.2 isso ficou mais
caro: o instalador usa a versão do `.iss` para impedir que uma versão antiga
entre por cima de uma nova, então um número errado ali deixa passar exatamente
o caso que a guarda existe para barrar.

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
   pré-preenchem as telas seguintes — menos o login e a senha (ver o item 5).
   Na atualização, se o `.env` usa o `sa` ou outro login sysadmin, uma tela
   oferece (marcado por padrão) **criar o login dedicado e passar o sistema
   para ele** (1.4.28).
2. **Pasta de instalação** — qualquer disco local, com o espaço livre de cada
   unidade à vista. Recusa unidade de rede, mapeada ou removível: o serviço roda
   como Serviço Local e não enxerga mapeamento de usuário, então a instalação
   terminaria e o sistema não subiria.
3. **Onde fica o banco** — nesta máquina ou em outro servidor da rede.
4. **Servidor** — nome/IP, instância padrão (porta) ou nomeada, e se aceita
   certificado autoassinado (`SQLSERVER_TRUST_CERT`; marcado por padrão, porque
   a maioria dos SQL Server usa o certificado autoassinado — o texto da tela
   explica quando desmarcar).
5. **Login de instalação** — usuário e senha de um login SQL que possa criar o
   banco e logins (sysadmin, ou dbcreator + securityadmin). O campo vem vazio
   (até a 1.4.27 vinha `sa`). Esse login **não é gravado no `.env`**: o
   `db-setup` cria o login dedicado `<banco>_app` (`sgconexos_app` no banco
   padrão), com senha aleatória de 40 caracteres e `db_owner` só no banco do
   sistema, e grava ESSE no `.env`. Sem permissão de criar logins, o sistema
   roda com o login digitado, e o assistente avisa que ele não pode ser sysadmin.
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
copia os arquivos → **restringe as permissões** da pasta (Administradores e
SYSTEM: controle total; Serviço Local e Usuários: só leitura; herança do disco
removida), de `logs\` e `tmp\` (só Administradores, SYSTEM e o Serviço Local) e
do `.env` (criado vazio, restringido e só então preenchido; leitura só para o
Serviço Local), conferindo o código de saída de cada `icacls` → roda o
`db-setup.mjs` **verificando o resultado** (o login de instalação vai num
arquivo temporário restrito, nunca na linha de comando, e **nunca é gravado no
`.env` quando o banco falha**: rodar o instalador de novo em "Atualizar" pede o
login outra vez e termina a instalação) → recria a regra de firewall → cria o
serviço com a conta **Serviço Local** (`NT AUTHORITY\LocalService`, não mais
Sistema Local) e o inicia, confirmando que **o sistema responde** em
`http://127.0.0.1:<porta>/health` (até 90 s; o estado "em execução" do Windows
não basta, porque o NSSM reinicia o Node que cai). As permissões e a conta do
serviço são reaplicadas em toda **atualização**.

Desde a 1.4.33 as permissões valem para a **árvore inteira**: o dono de tudo
passa a ser Administradores, a raiz, `logs\`, `tmp\` e os `.env` perdem
qualquer permissão de conta fora das previstas, e o resto volta a só herdar da
raiz. Nenhum arquivo é apagado. Atalhos de pasta (junções) dentro da instalação
não são seguidos. O `.env` e o arquivo do login de instalação saem em **UTF-8
sem BOM**, que é como o Node os lê.

O `db-setup.mjs` cria o banco (se permitido), aplica o schema (`init.sql`), as
migrations (registrando em `schema_migrations`) e os **cadastros básicos**
(`seed-config.sql` — funções, situações de pagamento, índices, moedas…).
Idempotente: reaplicar repõe o que faltar sem tocar no que o cliente editou.

> **Nada mais falha em silêncio.** Antes, `db-setup` e `nssm install` rodavam
> como itens de `[Run]` com `runhidden` e sem verificação de código de saída: numa
> máquina que já tinha o serviço `SGConexos` (instalação manual, por exemplo), o
> `nssm install` falhava, o instalador dizia "concluído" e o serviço continuava
> rodando a instalação **antiga**. Por isso essas etapas vivem no `[Code]`.

Primeiro acesso: usuário **admin**, senha inicial (informada pelo fornecedor) —
o sistema **exige a troca** no primeiro login.

Desinstalar (Painel de Controle → Programas): para e remove o serviço, apaga a
regra de firewall e os arquivos, e **pergunta se deve manter o `.env`** (mantido,
uma reinstalação futura já vem preenchida). **O banco de dados NÃO é apagado.**

## Requisitos no servidor do cliente

- Windows Server 2016+ (ou Windows 10/11 Pro), 64-bit, acesso administrativo.
- **SQL Server 2016+** já instalado e acessível (ver `docs/instalacao-producao.md`, seção 1).
  Instalar o SQL Express pelo próprio instalador é um item futuro.

## Atualização de versão

**Rode o `setup.exe` da versão nova. Só isso.** Ele detecta a instalação, e a
atualização vira: *tela de boas-vindas → confirmar → instalar*. Nenhuma pergunta
sobre banco é refeita — nem a senha, que o instalador não teria como
pré-preencher.

Funciona também sobre uma **instalação manual** (`C:\SGConexos`), que não aparece
em "Adicionar ou remover programas" e é detectada pelo serviço.

O que ele faz, em ordem:

1. **Confere a versão.** Igual pede confirmação (é o caso de reparar arquivos);
   mais antiga avisa em vermelho e exige confirmação explícita — ver o porquê
   abaixo.
2. **Para o serviço** e espera ele parar, senão o `node.exe` fica em uso.
3. **Guarda a versão atual** em `.versao-anterior\`: `dist`, `db`, `iis`,
   `proxy`, os `.mjs` e o `package.json` (cerca de 50 MB) e, **só quando forem
   diferentes dos que vêm no pacote** (comparação por SHA-256), também o
   `node.exe`, o `nssm.exe` e o `node_modules` (mais uns 250 MB). Se a cópia
   falhar (disco cheio), pergunta se segue sem ela. Uma cópia completa que
   ficou de uma atualização que não terminou **não é refeita por cima**.
4. **Troca os arquivos.** O `.env` e a pasta `logs\` não são tocados: não estão
   no pacote copiado.
5. **Faz backup do banco** — só se houver migration pendente, com
   `BACKUP DATABASE ... WITH CHECKSUM, COMPRESSION` (sem `COMPRESSION` no SQL
   Server Express, que não comprime).
6. **Aplica as migrations pendentes** e repõe cadastros que faltarem.
7. **Complementa o `.env`** com as chaves que a versão nova passou a exigir. As
   que já existem nunca são alteradas (a não ser a codificação: o arquivo em
   ANSI é regravado em UTF-8, e um `SG_PASTA_TEMP` com acento corrompido é
   corrigido).
8. **Sobe o serviço** e espera o sistema responder em `/health`. O serviço que
   já é desta pasta **não é removido e recriado**: só reconfigurado
   (`nssm set`). Se o **banco falhar**, se o serviço não puder ser criado ou se
   o sistema não responder, oferece **voltar para a versão anterior** e mostra
   o caminho do backup do banco.
9. Deu certo, apaga o `.versao-anterior\`. Não deu, a cópia **fica** até uma
   atualização terminar bem.

### Onde fica o backup do banco

No **servidor do SQL Server**, não na máquina do instalador — importante quando o
banco é remoto: é lá que o espaço em disco precisa existir e é lá que o arquivo
deve ser procurado. Nome:
`<banco>_antes_de_<versão>_<AAAAMMDDHHMMSS>.bak`.

Se o backup falhar (falta a permissão `BACKUP DATABASE`, ou espaço), o instalador
**para antes de tocar no banco** e pergunta se você quer seguir sem cópia de
segurança. O recomendado é responder Não, resolver, e rodar de novo.

### Por que instalar uma versão mais antiga é perigoso

Os **arquivos** voltam, mas as **migrations já aplicadas não** — `schema_migrations`
só registra o que foi aplicado, não como desfazer. O resultado é o programa antigo
lendo um banco novo, que falha longe da causa. Se precisar mesmo voltar, restaure
o `.bak` junto.

O mesmo vale para o rollback automático do passo 8: ele devolve os **arquivos**,
não o banco.

### Atualização silenciosa (script, GPO)

```
sgconexos-setup-<versão>.exe /VERYSILENT /SUPPRESSMSGBOXES /LOG="C:\temp\sg.log"
```

Só serve para **atualizar** — instalação nova precisa de servidor, banco, usuário
e senha, que não existem em lugar nenhum ainda. Aborta com código de saída ≠ 0,
sem instalar nada, quando:

- não há instalação anterior na máquina;
- o `.env` não foi encontrado, ou não tem `SQLSERVER_DATABASE` ou o login do banco;
- a versão instalada é igual ou mais nova que a do pacote (a mesma versão é
  aceita quando a atualização anterior não terminou e a cópia
  `.versao-anterior\` ainda está lá).

Nenhuma mensagem do instalador trava o modo silencioso: o texto vai para o log
e vale a resposta padrão (não segue sem backup do banco; não muda o modo de
recuperação; **não** troca a senha de um login `<banco>_app` que já exista (o
sistema continua com o login do `.env`, e o log diz como trocar depois); **volta à
versão anterior** se a atualização falhar). Use `/SUPPRESSMSGBOXES` para as
mensagens do próprio Inno Setup. Quando o setup chega ao fim mas o sistema não
ficou no ar, o código de saída é **20** (o banco falhou) ou **21** (o serviço
não pôde ser criado ou o sistema não respondeu). Nos dois casos, havendo a cópia
em `.versao-anterior\`, os arquivos da versão anterior já foram devolvidos e o
log diz como o sistema ficou.

O `/LOG` registra o motivo de cada parada e o texto de cada mensagem.

> Para trocar a pasta ou o disco, use **"Remover a instalação anterior e instalar
> do zero"** — atualizar mantém a pasta de propósito, para não deixar duas cópias
> na máquina com o serviço apontando para a errada.

### Criar uma variável de ambiente nova

Declare em **`src/config/variaveis-ambiente.ts`** e rode:

```bash
npm run gen:env      # regenera .env.example, env.modelo e env-complementar.iss
npm run check:env    # confere que os 6 lugares continuam de acordo
```

`desdeVersao` é o campo que faz a variável chegar em **quem atualiza**: o
instalador acrescenta ao `.env` existente o que ainda não está lá. Sem ele, a
variável só existiria em instalação nova.

Antes dessa fonte única, uma variável nova precisava ser lembrada em seis
lugares — e nenhum reclamava se você esquecesse. Hoje três são gerados e três
são conferidos pelo `check:env`, que falha apontando qual falta onde.

## Assinatura de código (evita o aviso do SmartScreen)

Sem assinar, o Windows mostra "editor desconhecido". Com um **certificado de
assinatura de código** instalado no Windows (token, ou `.pfx` importado em
"Certificados - Usuário atual > Pessoal"), compile pela impressão digital:

```powershell
pwsh installer\compilar-assinado.ps1 -Impressao <impressão digital>
```

Só com o arquivo `.pfx`: `-Pfx C:\caminho\certificado.pfx`. A senha é pedida na
hora (SecureString), o certificado é importado temporariamente, sem chave
exportável, e removido no fim. Em nenhum caminho a senha vai na linha de comando
do `signtool` (até a 1.4.27 ia, em `/p`).

no lugar do `ISCC.exe` (depois do `montar-payload.ps1`, como sempre). O script:

- confere que o certificado está instalado com a chave privada, é de
  assinatura de código e não venceu;
- acha o `signtool.exe` (Windows SDK) e o `ISCC.exe`;
- assina o setup **e** o desinstalador (bloco `#ifdef SIGN` do `.iss`), com
  carimbo de tempo, para a assinatura continuar válida depois que o certificado
  vencer;
- confere a assinatura **no arquivo gerado** e mostra o SHA-256.

Sem certificado, `ISCC.exe installer\sgconexos.iss` compila normal, sem assinar.

**Qual certificado comprar.** "Code signing" de uma autoridade reconhecida
(DigiCert, Sectigo, GlobalSign…), em nome da empresa que publica o sistema.
Desde 2023 a chave privada vem num token USB ou num serviço de nuvem, não mais
num `.pfx` solto; com token, o `signtool` usa o certificado instalado no
Windows — é o `-Impressao` do script. O de validação estendida (EV) tira o aviso do SmartScreen desde o primeiro
download; o comum passa a não avisar depois que o arquivo ganha reputação.

## Testar antes do cliente

Ver **`TESTE.md`** (roteiro ponta a ponta numa VM) e **`verificar-instalacao.ps1`**
(confere serviço, health, firewall e logs automaticamente após instalar).

## Estrutura

| Arquivo | Papel |
|---|---|
| `sgconexos.iss` | Script Inno Setup (assistente, serviço, firewall, assinatura opcional). **UTF-8 com BOM** — sem o BOM o Inno lê como ANSI e todo texto acentuado das telas sai embaralhado |
| `montar-payload.ps1` | Monta `payload\` (app + node_modules prod **podado** + Node 24 + NSSM + db) |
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
