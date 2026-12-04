# Procedimento de Instalação Manual — Sistema de Gestão de Conexos

**Servidor Windows + nginx (ou IIS) como proxy reverso**

Este documento descreve a instalação **manual** do sistema, sem o assistente
`setup.exe`. Todos os comandos estão explícitos e podem ser executados um a um.
Cada passo tem também um script equivalente (na pasta `scripts\`), que faz
exatamente o que está descrito — use o que a política da casa preferir.

> **Público:** equipe de infraestrutura / TI. Requer acesso administrativo ao
> servidor Windows e os dados de conexão do SQL Server.

---

## 1. O que vai ser instalado

O sistema é uma aplicação **Node.js** que atende em uma porta local, com os
dados em **SQL Server**. O **nginx** fica na frente, como proxy reverso: é ele
quem atende as estações, termina o HTTPS e repassa para a aplicação.

```
                     porta 80 / 443                 porta 3000
   Estações  ───────────────────────►  nginx  ────────────────────►  Node
  (navegador)          rede interna              somente localhost   (aplicação)
                                                                          │
                                                                          ▼
                                                                    SQL Server
```

Pontos que decorrem desse desenho e valem entender antes de começar:

- **O nginx não substitui a aplicação.** Toda a regra de negócio (cálculos,
  importação, permissões) roda no processo Node. O nginx só encaminha.
- **A porta 3000 não fica exposta na rede.** A aplicação escuta apenas em
  `127.0.0.1`. Isso é deliberado: se a porta ficasse aberta, qualquer estação
  poderia acessar o sistema em HTTP puro, contornando o HTTPS, as regras de
  acesso e os logs do nginx.
- **Dois serviços do Windows** serão criados: `SGConexos` (a aplicação) e
  `nginx` (o proxy). Ambos com início automático.
- **Se a casa já publica sistemas pelo IIS**, ele pode ocupar o lugar do nginx:
  siga a seção 4 normalmente e, no lugar da seção 5.1 a 5.5, a **seção 5.7**.

### Conteúdo do kit

| Pasta / arquivo | O que é |
|---|---|
| `app\` | A aplicação pronta: código compilado, dependências, `node.exe` e `nssm.exe` embutidos, e os scripts de banco (`db\`) |
| `env.modelo` | Modelo do arquivo de configuração `.env` |
| `nginx\` | Configurações do proxy reverso (HTTP e HTTPS) |
| `nginx-bin\` | O nginx para Windows (zip oficial), para instalar sem internet |
| `iis\` | `web.config` para publicar pelo **IIS** em vez do nginx (seção 5.7) |
| `scripts\` | Scripts PowerShell de instalação, verificação, atualização e remoção |

> **Nada aqui precisa de internet no servidor.** O Node.js e o nginx vêm
> embutidos no kit; não é necessário instalar Node.js separadamente.

---

## 2. Pré-requisitos

Antes de começar, confirme:

- [ ] **Windows Server** (ou Windows 10/11) com acesso de **Administrador**.
- [ ] **SQL Server 2016 ou superior** acessível, com:
  - [ ] **Autenticação SQL Server** habilitada (modo misto);
  - [ ] protocolo **TCP/IP** habilitado e porta conhecida (padrão `1433`);
  - [ ] um **login SQL dedicado** ao sistema (`sgconexos_app`), com
        `db_owner` **só no banco do sistema** — **nunca o `sa`** nem outro
        login sysadmin. O DBA cria banco e login com o script do kit
        (seção 3.1).
- [ ] **Dados de conexão em mãos:** host, porta, nome do banco, usuário e senha.
- [ ] **Portas livres** no servidor: `80` e/ou `443` (nginx) e `3000` (uso
      interno da aplicação; não precisa ser liberada no firewall).
- [ ] **Se for usar HTTPS:** o certificado do servidor e o nome DNS já definido
      (ex.: `conexos.empresa.com.br`) apontando para este servidor.
- [ ] *(Opcional)* dados do servidor **SMTP**, se for usar notificações por
      e-mail — pode ser configurado depois, pela tela de Administração.

**Espaço em disco:** cerca de 500 MB para a aplicação, mais o que o banco vier a
ocupar. **Memória:** a aplicação é configurada para até 8 GB de heap; uma
importação de 200 mil linhas tem pico próximo de 460 MB.

---

## 3. Preparar a configuração (`.env`)

Toda a configuração do sistema vive num único arquivo. **Nada fica chumbado no
código.**

1. Copie o kit inteiro para o servidor, por exemplo em `C:\temp\sgconexos-manual-1.4.11\`.
2. Copie `env.modelo` para `app\.env` (com o ponto na frente, **sem extensão**).
3. Edite `app\.env` e preencha os dados do SQL Server.

Os valores que precisam de atenção:

| Variável | O que colocar |
|---|---|
| `SQLSERVER_HOST` | Endereço do SQL Server (`localhost` se for o mesmo servidor) |
| `SQLSERVER_PORT` | Porta do SQL Server (padrão `1433`) |
| `SQLSERVER_DATABASE` | Nome do banco (ex.: `sgconexos`) — **criado automaticamente** se não existir |
| `SQLSERVER_USER` / `SQLSERVER_PASSWORD` | O login dedicado da seção 3.1 (`sgconexos_app`), **não o `sa`** |
| `SQLSERVER_CRIAR_BANCO` | `false` quando o DBA já criou o banco (seção 3.1) |
| `SQLSERVER_TRUST_CERT` | `true` se o banco está no mesmo servidor. **`false`** se o banco está em **outro servidor** — nesse caso o SQL precisa de certificado válido, senão a conexão aceitaria qualquer certificado em silêncio. Sem a linha, o certificado é **validado** |
| `PORT` | Porta interna da aplicação (padrão `3000`) |
| `HOST` | **Deixe `127.0.0.1`.** É o que impede o acesso à aplicação por fora do nginx |

> ⚠️ O `.env` contém a **senha do banco**. O passo 4 copia o arquivo para a
> pasta do sistema já restrito a Administradores, SYSTEM e à conta do serviço
> (só leitura) e **apaga a cópia preenchida do kit**. Não o envie por e-mail
> nem o deixe em pasta compartilhada.

O serviço **recusa subir** se faltar `SQLSERVER_DATABASE`, `SQLSERVER_USER` ou
`SQLSERVER_PASSWORD` — e diz qual falta, em `logs\servico-err.log`.

### 3.1 Login dedicado do banco (DBA)

O sistema **não deve** rodar com o `sa` nem com outro login sysadmin: uma falha
nele daria controle do SQL Server inteiro, inclusive dos outros bancos. Ele
precisa de um login próprio com `db_owner` **só no banco dele** — `db_owner`, e
não apenas leitura e gravação, porque a carga de planilhas usa o *bulk insert*
do SQL Server (pede `ALTER` na tabela), "zerar a carga" e o backup diário fazem
`BACKUP DATABASE`, e a atualização de versão cria e altera tabelas.

O kit traz o script pronto: `scripts\criar-login-sgconexos.sql`. O DBA, com um
login sysadmin (SSMS ou `sqlcmd`):

1. troca `<senha forte>` por uma senha longa e aleatória (20 caracteres ou
   mais; evite aspas, `;` e `#`, porque ela vai para o `.env`) e, se o banco não
   se chamar `sgconexos`, o nome dele nos três pontos marcados;
2. executa o script — ele cria o banco (se não existir), o login
   `sgconexos_app` e o usuário com `db_owner`, e mostra `db_owner = 1` e
   `sysadmin = 0` no fim;
3. **não salva** o script com a senha preenchida.

No `.env`: `SQLSERVER_USER=sgconexos_app`, a senha escolhida em
`SQLSERVER_PASSWORD` e `SQLSERVER_CRIAR_BANCO=false`.

Se o `.env` estiver com o `sa`, os scripts de instalação e de verificação
avisam, e o `db-setup.mjs` avisa sempre que o login for sysadmin.

---

## 4. Instalar a aplicação

### 4.1 Passo a passo manual

Abra o **PowerShell como Administrador** e execute, ajustando os caminhos:

```powershell
# 1. Criar a pasta e RESTRINGIR as permissões antes de copiar (seção 4.3)
$kit = "C:\temp\sgconexos-manual-1.4.28"
$app = "C:\SGConexos"
New-Item -ItemType Directory -Path $app, "$app\logs", "$app\tmp" -Force
icacls $app /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)F" /grant:r "*S-1-5-18:(OI)(CI)F" `
  /grant:r "*S-1-5-19:(OI)(CI)RX" /grant:r "*S-1-5-32-545:(OI)(CI)RX"
foreach ($p in "$app\logs", "$app\tmp") {
  icacls $p /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)F" /grant:r "*S-1-5-18:(OI)(CI)F" `
    /grant:r "*S-1-5-19:(OI)(CI)M"
}

# 2. Copiar a aplicação (sem o .env) e o .env já protegido: o arquivo nasce
#    vazio, recebe a permissão e só então o conteúdo. Depois, apagar a cópia
#    preenchida que ficou no kit.
Copy-Item "$kit\app\*" $app -Recurse -Force -Exclude ".env"
New-Item -ItemType File "$app\.env" -Force | Out-Null
icacls "$app\.env" /inheritance:r /grant:r "*S-1-5-32-544:F" /grant:r "*S-1-5-18:F" /grant:r "*S-1-5-19:R"
[IO.File]::WriteAllBytes("$app\.env", [IO.File]::ReadAllBytes("$kit\app\.env"))
Add-Content "$app\.env" "SG_PASTA_TEMP=$app\tmp"
Remove-Item "$kit\app\.env"

# 3. Preparar o banco: cria o banco se não existir, cria o schema numa base
#    nova, aplica as migrations pendentes e popula os cadastros básicos.
#    Pode rodar de novo sem problema.
Set-Location $app
.\node.exe db-setup.mjs

# 4. Registrar o serviço do Windows (NSSM, já incluído no kit), com a conta
#    Serviço Local (NUNCA Sistema Local; seção 4.3)
.\nssm.exe install SGConexos "$app\node.exe" "$app\start-server.mjs"
.\nssm.exe set SGConexos AppDirectory $app
.\nssm.exe set SGConexos DisplayName "Sistema de Gestao de Conexos"
.\nssm.exe set SGConexos Start SERVICE_AUTO_START
.\nssm.exe set SGConexos AppEnvironmentExtra "NODE_OPTIONS=--max-old-space-size=8192" "__SG_HEAP_RAISED=1"
.\nssm.exe set SGConexos AppExit Default Restart
.\nssm.exe set SGConexos AppRestartDelay 5000
.\nssm.exe set SGConexos AppStdout "$app\logs\servico-out.log"
.\nssm.exe set SGConexos AppStderr "$app\logs\servico-err.log"
.\nssm.exe set SGConexos AppRotateFiles 1
.\nssm.exe set SGConexos AppRotateBytes 10485760
$svc = Get-CimInstance Win32_Service -Filter "Name='SGConexos'"
Invoke-CimMethod -InputObject $svc -MethodName Change `
  -Arguments @{ StartName = "NT AUTHORITY\LocalService"; StartPassword = "" }   # ReturnValue = 0

# 5. Iniciar
.\nssm.exe start SGConexos

# 6. Conferir (aguarde alguns segundos)
Invoke-WebRequest http://127.0.0.1:3000/health -UseBasicParsing
```

O último comando deve responder algo como
`{"status":"ok","version":"1.4.11","uptimeSeg":12,...}`.

O passo 3 deixa o sistema **pronto para uso**, não apenas com as tabelas
criadas. Ele popula os **cadastros básicos** — Funções, Situações de pagamento,
Índices de reajuste, Moedas, Países, Tipos de obra, Tipos de solicitação e
Origem de despesa — com os valores padrão do sistema. A saída informa quantos
foram aplicados.

> As Funções vêm com a **classificação de cálculo** já definida (elenco
> artístico × direção/criação). É ela que o sistema usa para calcular os valores
> devidos. Se a equipe cadastrar funções novas depois, pela tela de Cadastros,
> **essa classificação precisa ser preenchida** — uma função sem ela produz
> valor errado sem exibir erro.
>
> A lista **Orçamento** nasce vazia de propósito: depende do plano de contas do
> cliente.
>
> Os cadastros são repostos a cada execução do `db-setup.mjs`, mas **nunca
> sobrescrevem** o que já existir — o que a equipe editar pelas telas permanece.

Notas sobre o que foi feito:

- `AppEnvironmentExtra` define o limite de memória direto no Node. O
  `__SG_HEAP_RAISED=1` impede que a aplicação relance o próprio processo para
  ajustar memória — sob serviço, esse relançamento confunde o NSSM.
- `AppExit Default Restart` faz o serviço voltar sozinho se cair.
- **Nenhuma porta é liberada no firewall neste passo.** Quem atende a rede é o
  nginx (passo 5).

### 4.2 Atalho equivalente

```powershell
powershell -ExecutionPolicy Bypass -File scripts\1-instalar-app.ps1
```

O script faz exatamente os passos acima (confere o resultado de cada `icacls`
e para no primeiro erro), valida a configuração antes de começar, avisa se o
login do `.env` é o `sa` e espera o `/health` responder. Ele **apaga o `.env`
preenchido do kit** depois de copiá-lo e diz isso na tela; rodar o script de
novo reaproveita o `.env` já instalado. Aceita `-Destino "D:\SGConexos"` para
instalar em outro caminho.

### 4.3 Permissões e conta do serviço

Fora de "Arquivos de Programas" (`C:\SGConexos`, `D:\...`), a pasta herdaria do
disco a permissão de **qualquer usuário gravar nela** — e trocar um arquivo
dela é rodar código como o serviço. Por isso a instalação e cada atualização
aplicam:

| Onde | Quem | Acesso |
|---|---|---|
| Pasta do sistema | Administradores, SYSTEM | Controle total |
| | Serviço Local (o serviço), Usuários | Ler e executar |
| `logs\` e `tmp\` | Administradores, SYSTEM | Controle total |
| | Serviço Local | Modificar |
| `.env` | Administradores, SYSTEM | Controle total |
| | Serviço Local | Ler |

A herança do disco é removida em todos. O serviço roda como **Serviço Local**
(`NT AUTHORITY\LocalService`), e não como Sistema Local, a conta mais poderosa
do Windows: ele só lê a pasta e o `.env`, grava em `logs\` e `tmp\` (arquivos
temporários de exportação e importação, `SG_PASTA_TEMP` no `.env`), escuta numa
porta acima de 1024 e fala com o SQL Server por **login SQL** — por isso não
precisa de credencial de rede. Autenticação do Windows no SQL Server não é
usada.

---

## 5. Instalar e configurar o nginx

### 5.1 Instalar o nginx

Se a casa **já tem** um nginx servindo outros sistemas, pule para 5.2 — não é
preciso instalar outro.

Para uma instalação nova, a partir do zip que veio no kit:

```powershell
Expand-Archive "$kit\nginx-bin\nginx-1.28.0.zip" -DestinationPath C:\temp\nginx-tmp
# O zip traz uma pasta raiz "nginx-1.28.0"; queremos o conteúdo dela em C:\nginx
Copy-Item "C:\temp\nginx-tmp\nginx-1.28.0\*" C:\nginx -Recurse -Force
```

### 5.2 Escolher e ajustar a configuração

O kit traz duas configurações. **Use uma ou outra, nunca as duas** (declaram o
mesmo *upstream* e o nginx recusaria subir).

| Arquivo | Quando usar |
|---|---|
| `nginx\sgconexos-https.conf` | **Recomendado.** Há certificado para o servidor |
| `nginx\sgconexos-http.conf` | Rede interna confiável, sem certificado. O cookie de sessão trafega em texto claro |

**Se for HTTPS**, edite `nginx\sgconexos-https.conf` **antes** de aplicar e
ajuste os três pontos marcados `<<< AJUSTAR >>>`:

- `server_name` — o nome DNS do sistema (nos dois blocos `server`);
- `ssl_certificate` — caminho do certificado **com a cadeia**;
- `ssl_certificate_key` — caminho da chave privada.

> **Certificado em `.pfx`:** o nginx só lê PEM. O cabeçalho do arquivo
> `sgconexos-https.conf` traz os comandos `openssl` para converter, incluindo a
> concatenação do certificado **com a cadeia** no mesmo arquivo. Sem a cadeia
> junto, o navegador acusa "certificado não confiável" mesmo com o certificado
> correto instalado — é o erro mais comum nessa etapa.
>
> **Atenção aos caminhos:** dentro do nginx use **barra normal** (`C:/nginx/...`),
> mesmo no Windows. Barra invertida não é aceita.

### 5.3 Aplicar

```powershell
# Copiar as configurações
Copy-Item "$kit\nginx\sgconexos-https.conf" C:\nginx\conf\sgconexos.conf   # ou -http
Copy-Item "$kit\nginx\sgconexos-comum.conf" C:\nginx\conf\

# Instalação NOVA do nginx: usar o nginx.conf do kit
Copy-Item "$kit\nginx\nginx.conf.exemplo" C:\nginx\conf\nginx.conf

# nginx JÁ EXISTENTE: NÃO substitua o nginx.conf dos outros sites.
# Apenas acrescente esta linha dentro do bloco http { } do nginx.conf atual:
#     include sgconexos.conf;

# Validar ANTES de subir — aponta erro de sintaxe e certificado ilegível
C:\nginx\nginx.exe -t -p "C:\nginx"
```

O `nginx -t` deve terminar com `syntax is ok` e `test is successful`. **Não
prossiga se não terminar** — subir com configuração inválida deixa o sistema
fora do ar sem aviso claro.

### 5.4 Registrar o nginx como serviço e liberar o firewall

O nginx para Windows não se registra como serviço sozinho: sem isso, ele não
sobe no boot e morre quando o administrador faz logoff. Usamos o mesmo NSSM.

```powershell
$nssm = "C:\SGConexos\nssm.exe"
& $nssm install nginx "C:\nginx\nginx.exe"
& $nssm set nginx AppDirectory "C:\nginx"
& $nssm set nginx AppParameters '-p "C:\nginx"'
& $nssm set nginx DisplayName "nginx (SGConexos)"
& $nssm set nginx Start SERVICE_AUTO_START
& $nssm set nginx AppExit Default Restart
& $nssm set nginx AppRestartDelay 5000
# O nginx sobe um processo mestre e um worker. Sem derrubar a árvore inteira, o
# worker fica órfão segurando a porta e o próximo start falha.
& $nssm set nginx AppKillProcessTree 1
& $nssm set nginx AppStdout "C:\nginx\logs\servico-out.log"
& $nssm set nginx AppStderr "C:\nginx\logs\servico-err.log"
& $nssm start nginx

# Firewall: liberar SOMENTE as portas do nginx
New-NetFirewallRule -DisplayName "SGConexos (nginx TCP 80)"  -Direction Inbound -Action Allow -Protocol TCP -LocalPort 80
New-NetFirewallRule -DisplayName "SGConexos (nginx TCP 443)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 443
```

### 5.5 Atalho equivalente

```powershell
powershell -ExecutionPolicy Bypass -File scripts\2-configurar-nginx.ps1 -Modo https
```

Instala o nginx se não houver, aplica as configurações (preservando o
`nginx.conf` de um nginx que já exista), valida com `nginx -t`, registra o
serviço e libera o firewall. Aceita `-Modo http`, `-NginxDir` e `-AppDir`.

### 5.6 Por que a configuração do kit não é a padrão do nginx

Quatro ajustes na configuração fornecida existem por motivos concretos deste
sistema. **Se a equipe optar por escrever a própria configuração, estes quatro
precisam ir junto** — os três primeiros quebram funcionalidades de forma
silenciosa, e o quarto é uma falha de segurança que não aparece na tela.

| Ajuste | Padrão do nginx | O que acontece sem o ajuste |
|---|---|---|
| `client_max_body_size 1024m` | 1 MB | A importação sobe a planilha inteira num único POST. Uma carga de 200 mil linhas passa muito de 1 MB: o nginx corta com **413** e a tela mostra um erro sem causa aparente |
| `proxy_read_timeout 3600s` | 60 s | Importação, exportação e a consulta "Todos" levam **minutos** (uma carga grande leva ~28 min). Com 60 s a tela recebe erro no meio de uma operação que estava indo bem — e o usuário reexecuta, o que é pior |
| `proxy_buffering off` | ligado | O nginx acumula respostas grandes em disco antes de repassar: latência e I/O sem nenhum ganho num sistema interno com poucos usuários simultâneos |
| `proxy_set_header X-Forwarded-Proto $scheme` | não enviado | **O mais perigoso.** O cookie de sessão só recebe a marca `Secure` quando a aplicação enxerga que a origem é HTTPS. Atrás do proxy o Node recebe HTTP puro; sem esse cabeçalho o cookie de sessão trafega **sem `Secure`** mesmo o usuário estando em HTTPS, e nada na tela denuncia |

A configuração do kit também liga `gzip` para os arquivos estáticos (JS/CSS),
que a aplicação serve sem compressão. Não há risco de compressão dupla: as
respostas dinâmicas já vêm comprimidas da aplicação, com `Content-Encoding`
declarado, e o nginx não recomprime essas.

### 5.7 Alternativa: publicar pelo IIS em vez do nginx

Para quando a casa já padroniza a publicação de sistemas no **IIS**. O papel é o
mesmo do nginx: atender as estações em 80/443, terminar o HTTPS e repassar para
a aplicação em `127.0.0.1:3000`. **Use um ou outro, nunca os dois** na mesma
porta. A seção 4 (aplicação e serviço) não muda.

**Atalho equivalente (recomendado):** o script `iis\configurar-iis.ps1` faz
os passos 1 a 4 abaixo, testa o acesso pelo IIS e só então confirma
`HOST=127.0.0.1` e a porta 3000 fechada. PowerShell como Administrador:

```powershell
powershell -ExecutionPolicy Bypass -File iis\configurar-iis.ps1 -Nome conexos.empresa.com.br
```

Com o certificado em arquivo, acrescente `-Pfx C:\temp\certificado.pfx` (o
script pede a senha). `-Remover` desfaz. Os detalhes estão no *Guia de
Instalação*, seção 5. Os passos manuais seguem abaixo para quem prefere
fazer à mão.

**1. Módulos do IIS** (uma vez por servidor, se ainda não houver):

- **URL Rewrite 2.1**
- **Application Request Routing (ARR) 3.0**

Os dois são instaladores oficiais da Microsoft e não vêm no kit.

**2. Configuração de nível de servidor** (prompt de Administrador). Estes
ajustes não podem ficar no `web.config` do site:

```bat
REM Liga o proxy do ARR; timeout de 1 h; sem buffer de resposta; preserva o Host
%windir%\system32\inetsrv\appcmd.exe set config -section:system.webServer/proxy /enabled:"True" /timeout:"01:00:00" /responseBufferLimit:"0" /preserveHostHeader:"True" /commit:apphost

REM Autoriza o web.config a definir os cabeçalhos X-Forwarded-*
%windir%\system32\inetsrv\appcmd.exe set config -section:system.webServer/rewrite/allowedServerVariables /+"[name='HTTP_X_FORWARDED_PROTO']" /commit:apphost
%windir%\system32\inetsrv\appcmd.exe set config -section:system.webServer/rewrite/allowedServerVariables /+"[name='HTTP_X_FORWARDED_HOST']" /commit:apphost
```

> Se o ARR já é usado por outros sites, o `timeout` de 1 h e o
> `responseBufferLimit` 0 passam a valer para eles também. Em geral não há
> problema; se houver, a equipe pode restringir via `<proxy>` no
> `applicationHost.config` com `<location path="<nome do site>">`.

**3. Criar o site:**

```powershell
# Pasta própria e VAZIA para o site, só com o web.config do kit
New-Item -ItemType Directory C:\inetpub\sgconexos -Force
Copy-Item "$kit\iis\web.config" C:\inetpub\sgconexos\
```

No Gerenciador do IIS:

- **Pool de aplicativos:** novo, com **Sem Código Gerenciado** (*No Managed Code*).
- **Site:** pasta física `C:\inetpub\sgconexos`.
- **Bindings:**
  - `https`, porta `443`, host `conexos.empresa.com.br`, **Exigir SNI**
    marcado, certificado do servidor;
  - `http`, porta `80`, mesmo host (o `web.config` redireciona para HTTPS).

> **Não aponte o site para a pasta da aplicação** (`C:\SGConexos`). Lá ficam o
> `.env`, com a senha do banco, e os logs. Com a regra de proxy funcionando o
> IIS não os entregaria, mas basta um módulo desinstalado ou uma regra
> desligada para que passe a entregar.

**4. Firewall:** a regra *World Wide Web Services (HTTP/HTTPS)* do Windows já
cobre 80 e 443. A porta 3000 continua **sem** regra.

**O que o `web.config` do kit faz,** em paralelo à tabela da seção 5.6:

| Ajuste | Padrão do IIS | O que acontece sem o ajuste |
|---|---|---|
| `maxAllowedContentLength` 1 GB | ~28,6 MB | Importação grande cortada com **404.13** |
| ARR `timeout` 1 h | 2 min | **502.3** no meio de importação, exportação ou consulta "Todos" |
| ARR `responseBufferLimit` 0 e compressão dinâmica desligada | buffer de 4 MB, compressão ligada | O canal de avisos em tempo real (`text/event-stream`) fica retido no IIS e não chega ao navegador |
| `HTTP_X_FORWARDED_PROTO` = `https` | não enviado | Cookie de sessão **sem `Secure`** em HTTPS — o mesmo risco da seção 5.6 |
| `{UNENCODED_URL}` no repasse | URL decodificada | Caracteres como `%2F` e `+` chegam alterados à aplicação |
| `httpErrors existingResponse="PassThrough"` | páginas do IIS | Mensagens de erro da aplicação trocadas por páginas genéricas do IIS |

**Verificação:** o `scripts\3-verificar.ps1` foi escrito para o nginx e acusará
falha no serviço e na configuração do nginx. Com IIS, confira à mão:

```powershell
Get-Service SGConexos                                            # Running / Automatic
Invoke-WebRequest http://127.0.0.1:3000/health -UseBasicParsing  # 200 + versão
Test-NetConnection <IP-do-servidor> -Port 3000                   # deve FALHAR
Invoke-WebRequest https://conexos.empresa.com.br/health -UseBasicParsing   # 200
Invoke-WebRequest http://conexos.empresa.com.br/ -UseBasicParsing -MaximumRedirection 0  # 301
```

---

## 6. Verificação final

```powershell
powershell -ExecutionPolicy Bypass -File scripts\3-verificar.ps1 -Url https://conexos.empresa.com.br
```

O script não altera nada e confere:

- os dois serviços existem, estão **em execução** e com início automático;
- o serviço do sistema roda como **Serviço Local**, o `.env` não é legível por
  usuários comuns e o login do banco não é o `sa` (seção 4.3);
- a aplicação responde em `127.0.0.1:3000/health`;
- **a porta 3000 NÃO está acessível pelo IP de rede** (é o que garante que
  ninguém contorna o nginx);
- a configuração do nginx repassa `X-Forwarded-Proto` e tem tempo limite e
  limite de envio adequados;
- `/health` e a tela de login respondem pelo **endereço real de produção**;
- em HTTPS, que o acesso por HTTP redireciona;
- que a aplicação e o nginx estão gravando log.

> Se o certificado ainda não é confiado pelo próprio servidor (comum logo após
> instalar um certificado corporativo), acrescente `-IgnorarCertificado`. Isso
> afeta **apenas o teste**, não a configuração.

Conferência manual mínima, se preferir:

```powershell
Get-Service SGConexos, nginx                                    # Running / Automatic
Invoke-WebRequest http://127.0.0.1:3000/health -UseBasicParsing # 200 + versão
Test-NetConnection <IP-do-servidor> -Port 3000                  # deve FALHAR
Invoke-WebRequest https://conexos.empresa.com.br/health -UseBasicParsing  # 200
```

---

## 7. Primeiro acesso

1. Numa estação, abra `https://<endereço-do-sistema>/`.
2. Entre com o usuário inicial:
   - **Usuário:** `admin`
   - **Senha:** a senha inicial (informada pelo fornecedor)
3. O sistema **exige a troca da senha** no primeiro acesso. Defina uma senha
   forte e guarde-a com segurança.

> Navegadores homologados: Chrome, Edge ou Firefox atualizados.

---

## 8. Operação do dia a dia

| Ação | Como |
|---|---|
| Ver estado | `services.msc` → **Sistema de Gestao de Conexos** e **nginx (SGConexos)** |
| Parar / iniciar a aplicação | `net stop SGConexos` / `net start SGConexos` (como Administrador) |
| Recarregar só a configuração do nginx | `C:\nginx\nginx.exe -s reload -p "C:\nginx"` — não derruba conexões |
| Reiniciar o nginx | `net stop nginx` / `net start nginx` |
| Saúde | `https://<endereço>/health` → `{"status":"ok",...}` — útil para monitoração externa |

**Logs — sempre o primeiro lugar a olhar:**

| Arquivo | Conteúdo |
|---|---|
| `C:\SGConexos\logs\sgconexos-AAAA-MM-DD.log` | Log da aplicação, com rotação automática a cada 10 MB |
| `C:\SGConexos\logs\servico-err.log` | Erros na subida do serviço (ex.: `.env` incompleto, banco inacessível) |
| `C:\nginx\logs\sgconexos-acesso.log` | Requisições que chegaram pelo nginx |
| `C:\nginx\logs\sgconexos-erro.log` | Erros do proxy (413, 502, 504, TLS) |

> ⚠️ **Não pare o serviço durante uma importação em massa.** A aplicação da
> carga não é atômica: uma parada no meio deixa dado parcial, e a recuperação é
> o "Desfazer" da carga na tela de Auditoria — não reimportar.

---

## 9. Backup

O sistema guarda **tudo** no banco SQL Server. A pasta da aplicação não tem
dado de negócio — pode ser reinstalada a qualquer momento.

- Agende o **backup diário** com o script que vem no kit (desde a 1.2). Ele faz
  `BACKUP DATABASE` com `CHECKSUM`, confere o arquivo com `RESTORE VERIFYONLY`
  e apaga os backups diários com mais de `SG_BACKUP_DIAS` dias (padrão 14).
  Falhas aparecem em **Administração › Erros** e em `logs\backup-AAAA-MM.log`.
  A conferência exige o papel **dbcreator**. Com o login recomendado (só
  `db_owner` do banco), o backup é gravado normalmente e a falta da conferência
  aparece como **alerta**, não como erro (desde a 1.2.2).
  Num PowerShell **como Administrador**:

  ```powershell
  schtasks /Create /F /TN "SGConexos\Backup diario" /SC DAILY /ST 02:00 /RU SYSTEM /RL HIGHEST `
    /TR "\"C:\SGConexos\node.exe\" \"C:\SGConexos\backup-rotina.mjs\" --agendado"
  schtasks /Run /TN "SGConexos\Backup diario"    # roda uma vez agora, para conferir
  ```

  O argumento `--agendado` (1.4.36) faz a tarefa conferir no banco se o
  backup do dia já foi feito: com dois servidores no mesmo banco, a tarefa
  existe nos dois e só um faz o backup de cada dia. Por isso o
  `schtasks /Run` só faz backup se ainda não houver um naquele dia. Para um
  backup extra (antes de uma importação grande, por exemplo), rode à mão,
  **sem** o argumento, que sempre faz o backup:

  ```powershell
  & "C:\SGConexos\node.exe" "C:\SGConexos\backup-rotina.mjs"
  ```

  A tarefa roda como **SYSTEM**, diferente do serviço (Serviço Local), de
  propósito: quem grava o `.bak` é o próprio SQL Server, mas a rotina também
  **apaga os backups vencidos** direto na pasta de backup da instância, que só
  Administradores, SYSTEM e a conta do SQL Server enxergam. Ela só executa o
  `backup-rotina.mjs` da pasta do sistema, que apenas Administradores e SYSTEM
  podem alterar (seção 4.3).

  O arquivo fica na pasta de backup do SQL Server (ou em `SG_BACKUP_DIR`, no
  `.env`). A limpeza dos antigos só acontece quando essa pasta é acessível da
  máquina da aplicação; com o banco em outro servidor, apague os antigos por lá.
- **Teste a restauração** periodicamente. Backup que nunca foi restaurado não é
  backup.
- Faça backup **antes de cada atualização de versão** e **antes de cada
  importação em massa**.

### Backup do log de transações

A rotina acima faz só o **backup completo**. Se o banco estiver no modo de
recuperação **FULL** (o padrão em muitos servidores), o SQL Server guarda no
log de transações tudo o que foi gravado e só libera esse espaço com um
**backup do log**. Sem ele, o log cresce até encher e o banco passa a recusar
**toda gravação**: importação, conferência, edição. Foi o que aconteceu numa
base de cliente em 26/10/2026 (erro 9002, "the transaction log ... is full due
to 'LOG_BACKUP'"). Desde a 1.4.1, o sistema mostra a explicação em vez do
texto do SQL Server, e o **instalador** (`setup.exe`), quando encontra o banco
nesse modo sem backup do log, **pergunta se pode passar para o modo SIMPLE**.
Com Sim, ele muda o modo, libera o log e segue a atualização, mesmo com o log
já cheio, usando o login do SGConexos (`db_owner`). A atualização pelo kit
manual (`atualizar-versao.ps1`) não pergunta: só avisa.

Para conferir o modo e o que o log está esperando:

```sql
select name, recovery_model_desc, log_reuse_wait_desc
  from sys.databases where name = 'sgconexos';
```

O DBA escolhe uma das duas saídas:

- **Precisa voltar o banco a um ponto exato no tempo:** mantenha o modo FULL e
  agende o backup do log, por exemplo de hora em hora (job do SQL Server Agent):

  ```sql
  BACKUP LOG sgconexos TO DISK = 'D:\Backup\sgconexos-log.trn' WITH CHECKSUM;
  ```

- **O backup completo diário basta** (é como o SGConexos foi pensado): mude o
  banco para o modo SIMPLE. O log passa a se reaproveitar sozinho.

  ```sql
  ALTER DATABASE sgconexos SET RECOVERY SIMPLE;
  DBCC SHRINKFILE (2, 1024);  -- reduz o arquivo de log para ~1 GB, uma vez
  ```

Se o log **já encheu**, qualquer uma das duas libera o banco na hora. Depois,
reinicie o serviço do SGConexos. As conferências e cargas corrigidas que
estavam rodando aparecem como **interrompidas** e podem ser feitas de novo.

Guarde também uma cópia do arquivo `C:\SGConexos\.env` em local seguro — é a
única coisa da instalação que não se reconstrói a partir do kit.

---

## 10. Atualização de versão

1. **Faça o backup do banco** (seção 9). Não existe rollback de migration: a
   recuperação é restaurar o backup.
2. Confirme que **não há importação em andamento**.
3. Copie o kit da nova versão para o servidor e execute:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\atualizar-versao.ps1
```

O script para o serviço, guarda uma cópia da versão atual (numa pasta restrita
a Administradores, porque ela leva o `.env`), substitui os arquivos
**preservando o `.env` e os logs**, **reaplica as permissões e a conta do
serviço** (seção 4.3), acrescenta ao `.env` as chaves novas que faltarem
(`SG_PASTA_TEMP`, `SQLSERVER_TRUST_CERT`), aplica as migrations pendentes,
reinicia e confere o `/health`. Se o `.env` usar o `sa`, ele avisa: troque pelo
login dedicado (seção 3.1).

Manualmente, é o equivalente a:

```powershell
C:\SGConexos\nssm.exe stop SGConexos
Copy-Item "$kitNovo\app\*" C:\SGConexos -Recurse -Force   # o .env não vem no kit
# ... as permissões e a conta do serviço da seção 4.1 (passos 1 e 4) ...
Set-Location C:\SGConexos
.\node.exe db-setup.mjs
.\nssm.exe start SGConexos
```

**O nginx não precisa ser mexido** numa atualização de versão.

Depois, rode `scripts\3-verificar.ps1` para confirmar.

---

## 11. Remoção

```powershell
powershell -ExecutionPolicy Bypass -File scripts\desinstalar.ps1
```

Remove o serviço, as regras de firewall e os arquivos, preservando os logs numa
pasta datada. Por padrão **o nginx é mantido** (pode estar servindo outros
sistemas da casa); use `-RemoverNginx` para tirá-lo também.

> **O banco de dados NÃO é apagado.** Os dados permanecem no SQL Server. Para
> apagá-los, faça `DROP DATABASE` manualmente — depois de um backup.

---

## 12. Problemas comuns

### Na instalação

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `db-setup.mjs` falha ao conectar | TCP/IP desabilitado no SQL, autenticação SQL não habilitada, porta errada, firewall do SQL | Conferir no SQL Server Configuration Manager: **TCP/IP habilitado** e **modo misto**. Testar a conexão com `sqlcmd -S host,porta -U usuario` (a senha é pedida na hora; não a ponha na linha de comando) |
| `db-setup.mjs` falha ao criar o banco | O login dedicado não cria bancos (é o esperado) | O DBA cria o banco com `scripts\criar-login-sgconexos.sql` (seção 3.1) e o `.env` recebe `SQLSERVER_CRIAR_BANCO=false` |
| Serviço não inicia: "Acesso negado" em `logs\` ou `.env` | Permissões da seção 4.3 ausentes (pasta copiada à mão, por exemplo) | Rodar `scripts\atualizar-versao.ps1 -BackupFeito`, que reaplica as permissões, ou os comandos da seção 4.1 |
| Serviço `SGConexos` não inicia | `.env` incompleto ou banco inacessível | `C:\SGConexos\logs\servico-err.log` diz exatamente qual variável falta |
| `nginx -t` acusa erro no certificado | Caminho errado, barra invertida, ou arquivo sem a cadeia | Usar **barra normal** (`C:/nginx/conf/ssl/...`); conferir se o `.crt` traz certificado **e** cadeia (seção 5.2) |
| `nginx` não inicia — porta 80 em uso | **IIS** ou outro serviço já ocupa a 80 (comum em Windows Server) | `netstat -ano \| findstr :80` para achar o processo. Parar o IIS (`iisreset /stop` + desabilitar o *World Wide Web Publishing Service*), ou usar outra porta no `listen` |
| `nginx` não inicia depois de parar | Um `nginx.exe` órfão segurando a porta | `taskkill /F /IM nginx.exe` e iniciar o serviço de novo |
| *(IIS)* **HTTP Error 404. The requested resource is not found**, com `Server: Microsoft-HTTPAPI/2.0` | Nenhum site do IIS tem binding para esse nome e porta: a requisição chega ao Windows, mas nenhum site a reclama | Conferir os bindings do site (seção 5.7): host exatamente igual ao DNS, `https` na 443 com SNI e certificado |
| *(IIS)* Abre a página azul "IIS Windows Server" | O nome cai no *Default Web Site* | Falta o binding com host no site do SGConexos, ou o site está parado |
| *(IIS)* **500.50** / "server variable not allowed" | `HTTP_X_FORWARDED_*` não autorizados | Rodar os comandos `allowedServerVariables` da seção 5.7 |
| *(IIS)* **500.19** (seção `rewrite` desconhecida) ou **404.4** | URL Rewrite não instalado (500.19), ou ARR não instalado ou com o proxy desligado (404.4) | Instalar os módulos e rodar o `appcmd ... /proxy /enabled:"True"` da seção 5.7 |

### No uso

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| **413** ao importar planilha | `client_max_body_size` baixo no nginx | Confirmar `client_max_body_size 1024m;` no `conf\sgconexos.conf` e recarregar (`nginx -s reload`) |
| **504** no meio de importação/exportação | Tempo limite do proxy baixo | Confirmar `proxy_read_timeout 3600s;` no `conf\sgconexos-comum.conf` |
| *(IIS)* **404.13** ao importar planilha | `maxAllowedContentLength` baixo | Confirmar o `web.config` do kit na pasta do site |
| *(IIS)* **502.3** no meio de importação/exportação | Timeout do ARR baixo | Rodar de novo o `appcmd ... /timeout:"01:00:00"` da seção 5.7 |
| **502 Bad Gateway** | A aplicação está parada ou não escuta na porta esperada | `Get-Service SGConexos`; conferir `PORT` no `.env` **e** a porta do `upstream` no `sgconexos.conf` — têm de bater |
| Sistema abre, mas o login não "gruda" | Cookie de sessão sendo descartado | Verificar se o nginx envia `X-Forwarded-Proto` (seção 5.6). Acessar sempre pelo mesmo endereço — trocar de nome DNS no meio invalida o cookie |
| Navegador acusa certificado não confiável | Cadeia ausente no `.crt` | Concatenar certificado + cadeia num arquivo só (seção 5.2) |
| `Failed to fetch dynamically imported module` após atualizar | Página antiga em cache pedindo um arquivo que não existe mais | Recarregar com **Ctrl+F5**. O servidor já manda `no-cache` no HTML; é uma aba que ficou aberta durante a atualização |
| "Muitas tentativas de acesso" | 5 senhas erradas seguidas no mesmo login | Aguardar 15 minutos, ou reiniciar o serviço (a contagem é em memória) |
| Cálculo divergente depois de importar | Colunas materializadas desatualizadas | Acionar o suporte: há uma verificação (`check:rf007`) e um recálculo próprios |
| Importação travada em "Aplicando" | Queda no meio da aplicação da carga | O status fica `ERRO_APLICACAO`. Usar o **"Desfazer"** da carga na tela de Auditoria — **não** reimportar |
| Esqueceram a senha do administrador | — | Na pasta da aplicação, como Administrador: `.\node.exe redefinir-senha-admin.mjs`. A senha do `admin` volta à senha inicial (informada pelo fornecedor), com troca exigida no próximo acesso |

### Diagnóstico rápido: de quem é o problema?

```powershell
# 1. A aplicação está no ar? (não passa pelo nginx)
Invoke-WebRequest http://127.0.0.1:3000/health -UseBasicParsing

# 2. O nginx está no ar e chegando na aplicação?
Invoke-WebRequest https://<endereço>/health -UseBasicParsing
```

- **1 falha** → problema na aplicação ou no banco: ver `C:\SGConexos\logs\`.
- **1 funciona e 2 falha** → problema no nginx, na rede ou no firewall: ver
  `C:\nginx\logs\sgconexos-erro.log`.

---

## 13. Limitações conhecidas

Registradas aqui para não virarem surpresa em produção:

- **A aplicação de uma importação não é atômica.** As fases são gravadas em
  separado; uma queda no meio deixa dado parcial. Há trava contra aplicar duas
  vezes, e a recuperação é o "Desfazer" da carga — não repetir a importação.
- **Valores monetários são armazenados em ponto flutuante.** O arredondamento
  por linha é centralizado e validado automaticamente; somas de volume muito
  grande podem divergir em centavos. A migração para tipo decimal está prevista
  para uma versão futura.
- **O limite de tentativas de login é por instância e fica em memória.**
  Reiniciar o serviço zera a contagem.
- **O nginx para Windows usa um único processo de trabalho** (limitação da
  plataforma, não da configuração), com teto de 1024 conexões simultâneas —
  folgado para o uso interno previsto, mas é o teto.

---

## 14. Resumo — instalação em 6 comandos

Para quem já leu o documento e vai repetir a instalação:

```powershell
# 0. (DBA) banco + login dedicado: scripts\criar-login-sgconexos.sql (seção 3.1)

# 1. Configuração (o login é o sgconexos_app, nunca o sa)
Copy-Item .\env.modelo .\app\.env ; notepad .\app\.env

# 2. Aplicação + serviço
powershell -ExecutionPolicy Bypass -File scripts\1-instalar-app.ps1

# 3. (só em HTTPS) ajustar server_name e certificado
notepad .\nginx\sgconexos-https.conf

# 4. nginx + firewall
powershell -ExecutionPolicy Bypass -File scripts\2-configurar-nginx.ps1 -Modo https

# 5. Conferir
powershell -ExecutionPolicy Bypass -File scripts\3-verificar.ps1 -Url https://conexos.empresa.com.br

# 6. Primeiro acesso: admin / senha inicial (informada pelo fornecedor; troca obrigatória)
```

---

*Dúvidas na instalação: entrar em contato com o suporte técnico do sistema.*
