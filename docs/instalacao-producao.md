# Instalação em Produção — Sistema de Gestão de Conexos

> Versão do sistema: **1.4.35**. Público: equipe de TI do cliente, com acesso de Administrador ao servidor.

## Resumo

A instalação é feita pelo instalador `setup.exe`: você o executa, informa os dados do banco e ele faz o restante. Ele cria as tabelas, registra o serviço do Windows, libera a porta no firewall, agenda o backup diário e, se houver nginx no mesmo servidor, confere a configuração dele.

Com os pré-requisitos da seção 1 prontos, são três passos:

| Passo | O que fazer | Seção | Tempo |
|---|---|---|---|
| 1 | Executar o instalador e responder às telas | 2 | 10 min |
| 2 | Entrar com o `admin` e trocar a senha | 3 | 5 min |
| 3 | Cadastrar os usuários e fazer a conferência final | 4 e 5 | 20 min |

Os **anexos** só são necessários quando algo da seção 1 ainda não existe no ambiente: banco a preparar pelo DBA (Anexo A), HTTPS a publicar pelo IIS (Anexo B) ou pelo nginx (Anexo C), e login com a conta Microsoft (Anexo D). O Anexo E traz o roteiro de restauração de backup, e o Anexo F, o que muda com **dois servidores do sistema atrás de um balanceador**, usando o mesmo banco.

---

## 1. O que precisa estar pronto antes

### 1.1 Servidor de aplicação

| Item | Mínimo | Recomendado |
|---|---|---|
| Sistema operacional | Windows Server 2016, 64 bits | Windows Server 2019 ou 2022 |
| Processador | 2 vCPU | 4 vCPU |
| Memória (SQL Server em outro servidor) | 8 GB | 16 GB |
| Memória (SQL Server nesta mesma máquina) | 16 GB | 32 GB, com cargas de 200 mil linhas ou mais |
| Disco | 2 GB livres, em disco local | — |
| Acesso | usuário Administrador do Windows | — |

Não é preciso instalar Node.js nem outro programa: tudo vem no instalador. Nas estações não se instala nada; os usuários usam Chrome, Edge ou Firefox atualizados.

### 1.2 SQL Server

- [ ] **SQL Server 2016 ou superior**, no mesmo servidor ou em outro da rede. O instalador não instala o SQL Server e recusa versões anteriores a 2016.
- [ ] **Autenticação SQL Server** habilitada (modo misto) e **TCP/IP** habilitado.
- [ ] Um **login de instalação** com usuário e senha, de preferência `sysadmin` (ou `dbcreator` + `securityadmin`). Ele só é usado durante a instalação: o instalador cria o banco e um **login próprio do sistema**, `sgconexos_app`, com senha aleatória e permissão só no banco do sistema, e é esse login que o sistema usa no dia a dia. Se o DBA preferir criar o banco e o login, veja o Anexo A.
- [ ] Banco em outro servidor: porta do SQL Server (padrão `1433`) liberada no firewall dele. Instância nomeada: serviço **SQL Server Browser** em execução.

> Para produção, prefira SQL Server **Standard** ou superior. O **Express** limita o banco a 10 GB e usa pouca memória. Se o SQL Server ficar na mesma máquina do sistema, aplique o limite de memória do Anexo A.2.

### 1.3 Endereço com HTTPS

Em produção, os usuários devem entrar por um endereço `https://`, como `sgconexos.empresa.com.br`. Para isso é preciso:

- [ ] Um **nome no DNS** interno apontando para o servidor (ou para o proxy da TI).
- [ ] Um **certificado** válido para esse nome (pode ser coringa, como `*.empresa.com.br`).
- [ ] Quem publica: o **nginx** que a TI já usa, ou o **IIS** do próprio servidor.

Se a TI já publica sistemas assim (como no ambiente de QA), basta pedir a ela o mesmo para este servidor, com os ajustes do Anexo C. Se ainda não existe nada, o Anexo B faz a publicação pelo IIS com um script.

### 1.4 Dados para ter em mãos

| Informação | Exemplo | ✓ |
|---|---|---|
| Instalador | `sgconexos-setup-1.4.35.exe` | ☐ |
| Servidor do SQL Server | `SRVSQL01` ou `SRVSQL01\SQLEXPRESS` | ☐ |
| Porta do SQL Server | `1433` | ☐ |
| Login e senha do SQL | `sgconexos_app` / (senha) | ☐ |
| Nome do banco | `sgconexos` | ☐ |
| Endereço do sistema | `https://sgconexos.empresa.com.br` | ☐ |
| Servidor de e-mail (opcional) | `smtp.empresa.com.br`, 587, usuário e senha | ☐ |

---

## 2. Instalar

### 2.1 Conferir o instalador

Copie o **`sgconexos-setup-1.4.35.exe`** para o servidor e confira que ele chegou íntegro. No PowerShell:

```powershell
Get-FileHash .\sgconexos-setup-1.4.35.exe -Algorithm SHA256
```

O resultado precisa ser exatamente:

```
C1BF8ADBD21C10CE68903C4E26D9944FA418BA84B4ECA6E2686B56DC095FEE46
```

Se for diferente, não execute: baixe o arquivo de novo.

### 2.2 Executar

1. Clique no instalador com o botão direito e escolha **Executar como administrador**.
2. Se aparecer o aviso azul do **Windows SmartScreen**, clique em **Mais informações** e depois em **Executar assim mesmo**. O aviso aparece porque o instalador não tem assinatura digital.
3. Siga as telas conforme a tabela abaixo.

| Tela | O que fazer |
|---|---|
| Bem-vindo | **Avançar** |
| Pasta de destino | Deixe a padrão, `C:\Program Files\SGConexos` |
| Banco de dados — Onde está | **Nesta mesma máquina** ou **Em outro servidor da rede** |
| Banco de dados — Endereço | Nome ou IP do SQL Server. **Instância padrão, na porta** `1433`, ou **Instância nomeada** com o nome dela. Deixe marcado **Aceitar o certificado do servidor sem validar** se o SQL Server usa certificado autoassinado (o caso comum); desmarque se ele tem certificado válido |
| Banco de dados — Login de instalação | O login de instalação e a senha (seção 1.2). O campo começa vazio. Tem de ser um login SQL (não uma conta do Windows, `DOMÍNIO\usuário`); a senha pode ter qualquer caractere |
| Banco de dados — Nome do banco | `sgconexos`. **Ainda não existe — criar agora**, ou **Já existe — apenas configurar** se o DBA o criou. Use letras, números, `_` e `-`: o instalador recusa aspas, `%`, `;` e os caracteres `[ ] = & \| < > ^ \ / : * ? , ! ( )` |
| Banco de dados — Teste de conexão | Clique em **Testar conexão** e só avance quando der certo. A tela diz se o sistema vai criar o login `sgconexos_app`; se o login de instalação não puder criar logins, ela avisa que o sistema vai usar o próprio login digitado (que então fica gravado no `.env`), e ele **não pode** ser `sysadmin`. Se o login `sgconexos_app` **já existir** no SQL Server, a tela avisa e, durante a instalação, o instalador **pergunta antes de trocar a senha dele** (veja a nota abaixo da tabela) |
| Aplicação | Porta `3000` e deixe marcado o **backup diário**. Com **nginx neste mesmo servidor**, escolha **Atrás de proxy reverso já configurado**. Nos outros casos (IIS pelo Anexo B, ou nginx em outro servidor), escolha **Acesso direto pela rede, nesta porta** |
| E-mail (SMTP) | Opcional. Pode deixar em branco |
| Chave de segredos | Só no **segundo servidor** com o mesmo banco (Anexo F): cole o valor de `SG_CHAVE_SEGREDOS` do `.env` do primeiro. Numa instalação única, deixe em branco: a chave é gerada |
| Pronto para instalar | Confira o resumo e clique em **Instalar** |
| Concluído | Deixe marcado **Abrir o SGConexos no navegador** e clique em **Concluir** |

Se houver **nginx no mesmo servidor**, ao final o instalador confere a configuração dele e, se faltar algum ajuste, pergunta se deve aplicar. Responda **Sim**.

**O instalador só dá a instalação por concluída quando o sistema responde** no endereço de verificação (`http://127.0.0.1:<porta>/health`), e não apenas quando o serviço do Windows consta como iniciado. Ele espera até 90 segundos por essa resposta.

**Login `sgconexos_app` que já existe.** Para o sistema usar um login que já existe, o instalador precisa trocar a senha dele, e **outro servidor de aplicação que use o mesmo login perde a conexão com o banco** (um segundo servidor do sistema, ou outro ambiente no mesmo SQL Server com o mesmo nome de banco). Por isso ele pergunta antes. Para manter a senha atual, responda **Não**, execute o instalador de novo em **Atualizar a instalação existente** e informe o próprio `sgconexos_app` e a senha dele na tela do login de instalação.

**Se a configuração do banco falhar na instalação nova**, o serviço não é iniciado e o login de instalação **não fica gravado** em lugar nenhum. Resolva a causa (a mensagem mostra o motivo, e o registro fica em `logs\instalacao-banco.log`), execute o instalador de novo e escolha **Atualizar a instalação existente**: ele mostra só a tela do login de instalação e termina a instalação.

---

## 3. Primeiro acesso

1. No próprio servidor, abra `http://localhost:3000`. Deve aparecer a tela de login, com a versão **1.4.35** no rodapé.
2. Entre com o usuário `admin` e a senha inicial, informada pelo fornecedor na entrega.
3. O sistema pede uma **senha nova**. Escolha uma senha forte e guarde-a no cofre de senhas da empresa.

> A conta `admin` é a conta de emergência: ela sempre entra com usuário e senha, mesmo com o login Microsoft ligado. Não a desative e não perca a senha.

---

## 4. Cadastrar os usuários

O sistema não cria usuários sozinho: só entra quem estiver cadastrado. Em **Administração › Usuários**, cadastre cada pessoa com o perfil de acesso adequado e passe a ela o endereço `https://` do sistema.

Se for usar o login com a conta Microsoft (Anexo D), o **Login de rede** de cada pessoa precisa ser a conta completa, como `maria.silva@empresa.com.br`. O login não pode ser alterado depois do cadastro.

---

## 5. Conferência antes de liberar

Libere o sistema para os usuários só com todos os itens marcados.

- [ ] De uma **estação**, `https://sgconexos.empresa.com.br` abre a tela de login com cadeado, e o endereço sem o "s" vai sozinho para `https://`.
- [ ] De uma estação, `http://<nome-do-servidor>:3000` **não abre**: o acesso é só pelo endereço seguro.
- [ ] A senha do `admin` foi trocada e está guardada.
- [ ] Uma cópia do arquivo `C:\Program Files\SGConexos\.env` está guardada em local seguro e restrito (ele tem a senha do banco).
- [ ] A tela **Conexos** abre, e uma nova aba de trabalho (Ctrl+clique num item do menu) **não** abre em branco.
- [ ] Uma importação de planilha de teste conclui sem erro 413 ou 504.
- [ ] O backup funciona: rode o comando de backup manual da seção 6.1, que **sempre** faz um backup novo, e confira em `C:\Program Files\SGConexos\logs\backup-AAAA-MM.log` a linha `backup.ok` com o arquivo gravado. Não use o **Executar** da tarefa **SGConexos › Backup diario** para este teste: se o backup agendado do dia já foi feito (por esta máquina ou, com dois servidores, pela outra), a tarefa só registra `backup.ja_feito_hoje` e não grava arquivo novo. Isso é o comportamento certo da tarefa, mas não prova que o backup funciona.
- [ ] O DBA **restaurou um backup** num banco separado e conseguiu abri-lo (Anexo E.2). Backup que nunca foi restaurado não é garantia.

---

## 6. Operação e atualização

### 6.1 No dia a dia

| Ação | Como |
|---|---|
| Ver se está no ar | `services.msc` › **Sistema de Gestao de Conexos**, ou abrir `/health` no endereço do sistema |
| Conferir a instalação | No PowerShell aberto com **Executar como administrador**: `powershell -ExecutionPolicy Bypass -File "<pasta do sistema>\verificar-instalacao.ps1"`. Todas as linhas precisam sair **[OK]** |
| Parar / iniciar | `net stop SGConexos` / `net start SGConexos` (PowerShell como Administrador) |
| Logs | `C:\Program Files\SGConexos\logs\`: comece pelo `sgconexos-AAAA-MM-DD.log`. Os diários ficam **90 dias** (`SG_LOG_DIAS` no `.env`) |
| Erros vistos pelo sistema | **Administração › Erros** |
| Backup | Diário às **02:00**, guarda os **14 últimos dias**, na pasta de backup do SQL Server. Para mudar os dias, altere `SG_BACKUP_DIAS` no `.env`. Para restaurar, veja o Anexo E. Com dois servidores, só um faz o backup de cada dia (Anexo F) |

- **Não pare o serviço durante uma importação.** Se uma importação for interrompida, use o **Desfazer** da carga na tela de Auditoria, em vez de importar de novo.
- Faça um backup manual antes de importações muito grandes. No PowerShell aberto com **Executar como administrador**:

  ```powershell
  & "C:\Program Files\SGConexos\node.exe" "C:\Program Files\SGConexos\backup-rotina.mjs"
  ```

  Esse comando **sempre** faz um backup novo, na mesma pasta dos diários. Não use o **Executar** da tarefa **SGConexos\Backup diario** no Agendador de Tarefas para isso: a tarefa é a das 02:00 e não faz um segundo backup no dia em que já fez um (Anexo F, F.5).
- Guarde uma cópia do `.env` do servidor junto dos backups do banco: a linha `SG_CHAVE_SEGREDOS` é a chave que abre o segredo do login Microsoft e a senha do e-mail gravados no banco.
- Acompanhe o espaço em disco do SQL Server (banco + 14 dias de backup + os backups de antes das atualizações).
- Renove o certificado e, se usar o login Microsoft, o segredo do Entra ID antes do vencimento.

### 6.2 Atualizar para uma nova versão

Com **dois servidores** no mesmo banco, siga a ordem do Anexo F, F.4.

1. Combine um horário em que ninguém esteja importando planilha.
2. Confira o SHA-256 do instalador novo, como na seção 2.1, com o código das notas da versão.
3. Execute o `setup.exe` novo **como administrador** e deixe marcado **Atualizar a instalação existente**.
4. Na tela **Conta de administração**, deixe desmarcado, a menos que ninguém saiba a senha do `admin` (marcando, ela volta à senha inicial).
5. Avance até **Instalar**.

O instalador reaproveita a configuração, faz backup do banco antes de alterá-lo, aplica as atualizações e reinicia o serviço. Se o `.env` usar o login `sa` (ou outro `sysadmin`), aparece a tela **Login do banco de dados**, marcada, que troca para o login próprio do sistema, `sgconexos_app`. A cada instalação e atualização, a pasta do sistema é restrita a Administradores (os demais usuários só leem; `logs\`, `tmp\` e o `.env` nem isso) e o serviço roda com a conta **Serviço Local** (`NT AUTHORITY\LocalService`). A publicação HTTPS e o login Microsoft continuam como estavam. Depois, peça aos usuários que recarreguem a página com **Ctrl+F5**.

**Se a atualização falhar.** Antes de trocar os arquivos, o instalador guarda a versão que está funcionando em `.versao-anterior\`, dentro da pasta do sistema. Se a atualização do banco falhar, se o serviço não puder ser recriado ou se o sistema não responder em `/health` depois de iniciado, ele **oferece voltar à versão anterior** e mostra onde está o backup do banco feito antes da atualização.

- **Sim:** os arquivos da versão anterior voltam e o serviço é iniciado. **O banco não volta:** as alterações que a atualização chegou a fazer continuam. Se a versão anterior falhar por causa disso, restaure o backup indicado na mensagem (Anexo E).
- **Não:** os arquivos novos ficam e o serviço fica parado. Corrija a causa e execute o mesmo instalador de novo; ele continua de onde parou.
- A cópia em `.versao-anterior\` só é apagada quando uma atualização termina bem. Executar o instalador de novo depois de uma falha **não** a substitui pelos arquivos novos.
- O serviço do Windows não é mais removido e recriado a cada atualização. Mesmo assim, feche o console de **Serviços** (`services.msc`) antes de atualizar.

O arquivo `.env` passa a ser gravado em **UTF-8**. Na primeira atualização para a 1.4.33, o instalador o converte (ele era gravado em ANSI): as chaves e os valores continuam os mesmos, e um `SG_PASTA_TEMP` de pasta com acento, que chegava errado ao sistema, é corrigido. Se editar o `.env` à mão, salve-o em UTF-8 (o Bloco de Notas atual já faz isso).

A opção **Remover a instalação anterior e instalar do zero** mantém a linha `SG_CHAVE_SEGREDOS` (sem ela o segredo do login Microsoft e a senha do e-mail gravados no banco ficariam ilegíveis) e guarda o `.env` anterior na pasta do sistema, como `.env.anterior-<data>`, legível só por Administradores. Ele contém a senha do banco: apague-o quando não precisar mais.

---

## 7. Problemas comuns

| O que aparece | O que fazer |
|---|---|
| Teste de conexão: não encontra o servidor | Confira nome e porta. **TCP/IP** precisa estar habilitado no SQL Server Configuration Manager, e a porta liberada no firewall do servidor do banco |
| Teste de conexão: instância nomeada não encontrada | O **SQL Server Browser** precisa estar em execução, e a porta UDP 1434 liberada |
| Teste de conexão: login falhou | Usuário ou senha errados, ou o SQL Server sem autenticação SQL (modo misto) |
| Teste de conexão: sem permissão para criar o banco | Peça ao DBA que crie o banco (Anexo A) e escolha **Já existe — apenas configurar** |
| "O sistema exige SQL Server 2016 ou superior" | Atualize o SQL Server |
| O serviço não inicia, ou "o sistema não respondeu em http://127.0.0.1:.../health" | Veja `C:\Program Files\SGConexos\logs\servico-err.log`. Numa atualização, o instalador oferece voltar à versão anterior (seção 6.2) |
| "A configuração do banco de dados falhou" (instalação nova) | Resolva o motivo mostrado, execute o instalador de novo em **Atualizar a instalação existente** e informe o login de instalação outra vez (seção 2.2) |
| "O login sgconexos_app JÁ EXISTE neste SQL Server" | O instalador vai trocar a senha dele. Só responda **Sim** se nenhum outro servidor usa esse login (seção 2.2) |
| "O banco de dados está numa versão MAIS NOVA que a deste instalador" | Foi instalada uma versão mais antiga que a do banco. Instale a versão mais nova que já esteve neste servidor, ou restaure o backup do banco feito antes dela (Anexo E) |
| "Não é possível atualizar esta instalação: o arquivo de configuração (.env) não foi encontrado" | Restaure o `.env` (seção 6.1) e execute de novo. Sem ele, use **Remover a instalação anterior e instalar do zero** |
| "Não foi possível restringir por completo as permissões da pasta do sistema" | O sistema foi instalado, mas peça ao administrador do Windows que confira o dono e as permissões da pasta. `verificar-instalacao.ps1` mostra o que está fora |
| **413** ao importar planilha | Falta o limite de envio no proxy (Anexo C), ou a configuração do IIS foi alterada: rode o script do Anexo B de novo |
| **504** ou **502.3** no meio de importação ou exportação | Falta o tempo limite de 1 hora no proxy. Mesma solução |
| Abas de trabalho abrem em branco | Um proxy está acrescentando `X-Frame-Options: DENY` ou `frame-ancestors 'none'`. Retire esse cabeçalho para este sistema |
| Página em branco depois de atualizar | Recarregue com **Ctrl+F5** |
| "Muitas tentativas de acesso" | 5 senhas erradas seguidas: aguarde 15 minutos |
| "O banco de dados está sem espaço para gravar" | Banco em modo FULL sem backup do log: `ALTER DATABASE sgconexos SET RECOVERY SIMPLE;` e reinicie o serviço. Com o Express, confira se o banco chegou a 10 GB |
| Sistema lento depois de uma carga grande | Com SQL Server na mesma máquina, aplique o limite de memória (Anexo A.2) |
| Esqueceram a senha do `admin` | Rode o instalador e marque **Redefinir a senha do admin** (seção 6.2, passo 4) |

---

## Anexo A — Preparar o SQL Server (DBA)

Necessário só se o DBA preferir criar o banco e o login, ou se o SQL Server estiver na mesma máquina do sistema (A.2).

### A.1 Criar o banco e o login

No SQL Server Management Studio, rode **trocando `<senha forte>` por uma senha gerada** (o kit manual traz o mesmo roteiro em `scripts\criar-login-sgconexos.sql`):

```sql
CREATE DATABASE sgconexos;
ALTER DATABASE sgconexos SET RECOVERY SIMPLE;
CREATE LOGIN sgconexos_app WITH PASSWORD = '<senha forte>';
USE sgconexos;
CREATE USER sgconexos_app FOR LOGIN sgconexos_app;
ALTER ROLE db_owner ADD MEMBER sgconexos_app;
```

No instalador, escolha **Já existe — apenas configurar**.

Opcional: com o papel `dbcreator`, o backup diário também relê cada arquivo para confirmar que pode ser restaurado.

```sql
ALTER SERVER ROLE dbcreator ADD MEMBER sgconexos_app;
```

> O modo de recuperação SIMPLE é o recomendado, porque o sistema já faz backup completo diário. Se a empresa exigir o modo FULL, o DBA precisa agendar o backup do log; sem ele, o log enche e o sistema para de gravar.

### A.2 Limitar a memória do SQL Server na mesma máquina

Por padrão, o SQL Server ocupa toda a memória e só a devolve sob pressão; depois de uma carga grande, tudo fica lento. Deixe para o resto da máquina o maior entre 4 GB e 25% da memória:

| Memória do servidor | Limite do SQL Server |
|---|---|
| 16 GB | 12288 MB |
| 32 GB | 24576 MB |
| 64 GB | 49152 MB |

```sql
EXEC sp_configure 'show advanced options', 1;
RECONFIGURE;
EXEC sp_configure 'max server memory (MB)', 12288;
RECONFIGURE;
```

Vale na hora, sem reiniciar o SQL Server.

---

## Anexo B — Publicar com HTTPS pelo IIS

Necessário só se a TI não publica o sistema por um nginx. Um script configura tudo.

Antes: o nome DNS aponta para o servidor, o certificado está à mão (arquivo `.pfx` com a senha, ou já importado em **Certificados (Computador local) › Pessoal**), o servidor tem internet e `http://localhost:3000` abre a tela de login.

Abra o **PowerShell como Administrador** e rode, trocando o nome pelo do sistema:

```powershell
cd "C:\Program Files\SGConexos\iis"
powershell -ExecutionPolicy Bypass -File .\configurar-iis.ps1 -Nome sgconexos.empresa.com.br
```

Com o arquivo do certificado, acrescente `-Pfx C:\temp\certificado.pfx` (o script pede a senha).

O script instala o IIS e os complementos URL Rewrite e ARR, cria o site nas portas 80 e 443 com o certificado, ajusta o tempo limite para 1 hora e o envio para até 1 GB, testa o acesso `https://` e, só com o teste aprovado, **fecha a porta 3000** para a rede. Se algo falhar, ele para e explica; se o teste final falhar, volta tudo como estava. No fim aparece **Pronto. O sistema está publicado em https://...**

- **Assinatura dos instaladores:** antes de executar o URL Rewrite e o ARR, baixados ou copiados por você, o script confere a assinatura digital de cada `.msi`. Se ela não for válida e da Microsoft, ele para sem instalar.
- **Servidor sem internet:** baixe num outro computador o **URL Rewrite 2.1** (`https://www.iis.net/downloads/microsoft/url-rewrite`) e o **Application Request Routing 3.0** (`https://www.iis.net/downloads/microsoft/application-request-routing`), copie para `C:\temp\iis` e acrescente `-PastaInstaladores C:\temp\iis`.
- **Certificado renovado:** rode o mesmo comando com o `.pfx` novo.
- **Desfazer:** rode com `-Remover` no lugar de `-Nome ...`.
- **"Nenhum certificado válido para ..."**: rode de novo com `-Pfx <arquivo>` ou `-Certificado <impressão digital>`.

---

## Anexo C — Ajustes no nginx

Quando a TI publica pelo nginx, ele precisa destes ajustes. Sem eles, a importação de planilha acima de 1 MB é recusada (erro **413**) e operações longas são cortadas no meio (erro **504**).

| Ajuste | Valor | Por quê |
|---|---|---|
| `client_max_body_size` | `1024m` | A importação envia a planilha inteira de uma vez |
| `proxy_read_timeout` / `proxy_send_timeout` | `3600s` | Importações e exportações grandes levam vários minutos |
| `proxy_buffering` | `off` | O sistema envia avisos em tempo real para a tela |
| `X-Forwarded-Proto` | `$scheme` | O sistema precisa saber que o acesso é HTTPS |
| Redirecionamento | porta 80 → 443 | Ninguém entra sem HTTPS |

- **nginx no mesmo servidor:** o instalador confere e aplica esses ajustes ao final da instalação, se você responder **Sim**.
- **nginx em outro servidor:** o exemplo pronto está em `C:\Program Files\SGConexos\proxy\LEIA-ME-nginx.txt`. Para conferir de qualquer computador:

```powershell
cd "C:\Program Files\SGConexos"
powershell -ExecutionPolicy Bypass -File .\proxy\nginx-sgconexos.ps1 -Modo Testar -Url https://sgconexos.empresa.com.br
```

Com o nginx em outro servidor, libere a porta 3000 do servidor de aplicação **somente** para o IP do nginx.

---

## Anexo D — Login com a conta Microsoft (Entra ID)

Opcional. Os usuários entram com a conta do e-mail corporativo, sem senha própria no sistema. Requer o endereço `https://` funcionando.

### D.1 Registrar o aplicativo no Entra ID

Quem tem permissão no Entra ID (por exemplo, o papel Administrador de Aplicativos) faz, em `https://portal.azure.com`, **Microsoft Entra ID › Registros de aplicativo › Novo registro**:

| Campo | Valor |
|---|---|
| Nome | `SGConexos` |
| Tipos de conta com suporte | Somente contas deste diretório organizacional |
| URI de Redirecionamento — plataforma | **Web** |
| URI de Redirecionamento — endereço | `https://sgconexos.empresa.com.br/auth/sso/callback` |

1. Clique em **Registrar** e anote o **ID do aplicativo (cliente)** e o **ID do diretório (locatário)**.
2. Em **Certificados e segredos › Novo segredo do cliente**, crie um segredo e copie a coluna **Valor** (não o "ID do segredo"). O valor só aparece agora.
3. Anote a data de vencimento do segredo. Quando vencer, só o `admin` entra até um segredo novo ser colado no sistema.
4. Opcional, para definir o perfil pelo grupo: em **Configuração de token › Adicionar declaração de grupos**, marque **Grupos de segurança** e anote o **ID do objeto** de cada grupo.

### D.2 Ligar no sistema

Com o `admin`, abra **Administração › Configurações**, quadro **Login pela conta da empresa (SSO)**. Escolha o tipo **Entra ID (Azure AD)**, preencha o ID do diretório, o ID do aplicativo, o Valor do segredo e o endereço público (`https://sgconexos.empresa.com.br`, sem barra no fim). O mapeamento de grupos é opcional.

Os campos do provedor (ligar ou desligar, tipo, diretório ou servidor, ID do aplicativo, segredo, endereço público e claim de grupos) só podem ser alterados por um usuário com **todas as permissões** do sistema, como o `admin`. Para os demais administradores eles aparecem desligados; o texto do botão e o mapeamento de grupos continuam editáveis.

Com mapeamento de grupos, cada pessoa tem dois perfis: o **perfil do cadastro**, escolhido em **Administração › Usuários**, e o **perfil atual**, recalculado a cada entrada pela conta da empresa. Quem está num grupo mapeado entra com o perfil do grupo; quem sai do grupo volta para o perfil do cadastro na entrada seguinte. A tela de Usuários mostra os dois quando são diferentes.

1. Confira se o **endereço de retorno** mostrado na tela é idêntico ao registrado no Entra ID.
2. Clique em **Testar provedor**. Deve aparecer "Provedor respondeu e as credenciais foram aceitas."
3. Ligue **Usar o login da empresa** e clique em **Salvar configuração de login**.
4. Numa janela anônima, clique em **Entrar com a conta da empresa** e entre com uma conta já cadastrada.

| O que aparece | O que fazer |
|---|---|
| **AADSTS900971** ou **AADSTS50011** | O URI de redirecionamento precisa ser exatamente `https://<nome>/auth/sso/callback`, na plataforma **Web** |
| **AADSTS7000215** | Foi colado o "ID do segredo" no lugar do **Valor**, ou o segredo venceu |
| "O provedor de login recusou o acesso (código: ...)" | O código é do Entra ID ou do ADFS. Veja as linhas acima; para outros códigos, procure o código na documentação da Microsoft |
| "Não foi possível completar o login pela conta da empresa ... (referência ...)" | O sistema não conseguiu falar com o provedor. O motivo está em **Administração › Erros**, na linha com a mesma referência (entre com o `admin`). Com ADFS e erro de certificado, veja D.3 |
| "A conta ... não está cadastrada neste sistema" | Cadastre a pessoa com o Login de rede igual à conta Microsoft completa |
| Ninguém consegue entrar pela conta Microsoft | Entre com o `admin`, pelo link **Entrar com a conta de administração do sistema**, e corrija ou desligue o login da empresa |

### D.3 ADFS com certificado de autoridade interna

Só para o tipo **ADFS local (2016+)**, quando o certificado HTTPS do ADFS foi emitido por uma autoridade certificadora interna da empresa. Com o Entra ID não se aplica.

O sistema roda em Node.js, que traz a própria lista de autoridades confiáveis e **não consulta o repositório de certificados do Windows**. Por isso o navegador do servidor abre o ADFS sem aviso, mas o **Testar provedor** falha com `unable to get local issuer certificate`, `unable to verify the first certificate` ou `self-signed certificate in certificate chain`.

A correção é fazer o sistema confiar na autoridade interna, por uma **variável de ambiente do sistema** (do Windows). Escolha uma das duas:

| Opção | Variável de sistema | Valor |
|---|---|---|
| A — usar as autoridades em que o Windows já confia | `NODE_USE_SYSTEM_CA` | `1` |
| B — indicar o certificado da autoridade | `NODE_EXTRA_CA_CERTS` | Caminho de um arquivo `.pem` com o certificado da autoridade raiz e das intermediárias, exportados em **X.509 codificado na Base 64** |

Use a opção A quando a autoridade interna já está em **Autoridades de Certificação Raiz Confiáveis** do computador (o comum em máquinas do domínio). Use a opção B nos outros casos; guarde o arquivo fora da pasta do sistema, num local que a conta **Serviço Local** consiga ler.

No PowerShell como Administrador (exemplo da opção A):

```powershell
[Environment]::SetEnvironmentVariable("NODE_USE_SYSTEM_CA", "1", "Machine")
net stop SGConexos
net start SGConexos
```

1. Repita o **Testar provedor**. Se o erro de certificado continuar igual, **reinicie o servidor**: em algumas versões do Windows os serviços só recebem uma variável de sistema nova depois de reiniciar.
2. A variável fica no Windows e continua valendo depois das atualizações do sistema.

- Não adianta colocar essas variáveis no arquivo `.env`: o Node.js as lê uma única vez, ao iniciar, antes de o `.env` ser carregado.
- Não use `NODE_OPTIONS` para isso: o serviço define o próprio `NODE_OPTIONS`, que substitui o do Windows.
- **Nunca** desligue a validação de certificados (`NODE_TLS_REJECT_UNAUTHORIZED=0` ou equivalente). O erro some, mas o sistema passa a aceitar qualquer servidor que se apresente como o ADFS, e quem estiver no caminho da rede pode entrar como qualquer usuário. E a variável vale para todas as conexões seguras que o sistema abre, não só para o ADFS.

---

## Anexo E — Restaurar um backup (DBA)

Use este roteiro para o teste de restauração da seção 5 e para uma restauração de verdade. Os comandos rodam no SQL Server Management Studio, com um login de administrador do SQL Server.

### E.1 Onde estão os backups

Na pasta de backup da instância do SQL Server, **no servidor do banco**:

```sql
SELECT SERVERPROPERTY('InstanceDefaultBackupPath');
```

| Arquivo | O que é | Quanto tempo fica |
|---|---|---|
| `<banco>_diario_AAAAMMDD_HHMMSS.bak` (até a 1.4.35, `_HHMM`) | Backup diário das 02:00, ou feito à mão | 14 dias (`SG_BACKUP_DIAS`) |
| `<banco>_antes_de_<versão>_<data>.bak` | Feito pelo instalador antes de uma atualização que altera o banco, com `CHECKSUM` (e sem compressão no SQL Server Express, que não comprime) | Os 3 mais recentes ficam sempre; os demais saem com mais de 90 dias |

A limpeza só acontece quando a pasta de backup é visível do servidor do sistema. Com o SQL Server em outra máquina, os arquivos antigos precisam ser apagados por lá.

### E.2 Teste: restaurar num banco separado

Não mexe no banco em uso. Primeiro veja os nomes lógicos dos arquivos dentro do backup:

```sql
RESTORE FILELISTONLY FROM DISK = N'D:\Backup\sgconexos_diario_20261117_020000.bak';
```

A coluna `LogicalName` traz dois nomes, o dos dados e o do log (em geral `sgconexos` e `sgconexos_log`). Use-os no comando seguinte, com caminhos novos para os arquivos:

```sql
RESTORE DATABASE sgconexos_teste
   FROM DISK = N'D:\Backup\sgconexos_diario_20261117_020000.bak'
   WITH MOVE N'sgconexos'     TO N'D:\Dados\sgconexos_teste.mdf',
        MOVE N'sgconexos_log' TO N'D:\Dados\sgconexos_teste_log.ldf',
        RECOVERY;

SELECT COUNT(*) AS conexos FROM sgconexos_teste.dbo.conexos;
SELECT MAX(nome) AS ultima_migracao FROM sgconexos_teste.dbo.schema_migrations;
```

Se as duas consultas respondem, o backup está bom. Apague o banco de teste:

```sql
DROP DATABASE sgconexos_teste;
```

### E.3 Restauração de verdade

Tudo o que foi gravado depois do backup escolhido se perde. Avise os usuários antes.

1. No servidor do sistema, pare o serviço: `net stop SGConexos`.
2. No SQL Server:

```sql
ALTER DATABASE sgconexos SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
RESTORE DATABASE sgconexos
   FROM DISK = N'D:\Backup\sgconexos_diario_20261117_020000.bak'
   WITH REPLACE, RECOVERY;
ALTER DATABASE sgconexos SET MULTI_USER;
```

3. Se o backup veio de **outro servidor** SQL, religue o usuário do banco ao login:

```sql
USE sgconexos;
ALTER USER sgconexos_app WITH LOGIN = sgconexos_app;
```

4. Inicie o serviço: `net start SGConexos`.
5. Abra `/health` no endereço do sistema, entre e abra a tela de Conexos.

**Restaurando em outro servidor**, copie também a linha `SG_CHAVE_SEGREDOS` do `.env` de origem para o `.env` do servidor novo, antes de iniciar o serviço. Sem ela, o login pela conta Microsoft e o envio de e-mail ficam como não configurados, e os dois segredos precisam ser informados de novo em Administração › Configurações.

**Backup de versão mais antiga que o sistema instalado** (por exemplo, o `antes_de_`): depois do passo 3, execute de novo o instalador da versão atual em **Atualizar a instalação existente**. Ele aplica as atualizações de banco que faltam. O caminho contrário, um banco mais novo que o sistema instalado, não é suportado: instale a versão correspondente do sistema.

---

## Anexo F — Dois servidores atrás de um balanceador

A partir da versão 1.4.36, o sistema pode rodar em **duas máquinas** atrás de um balanceador (por exemplo, o Citrix NetScaler), **as duas ligadas ao mesmo banco**. Cada máquina tem a própria instalação, o próprio serviço e o próprio `.env`. As tarefas longas (importação, conferência, exportação), as sessões e os avisos entre usuários ficam no banco, e por isso o balanceador não precisa mandar o mesmo usuário sempre para a mesma máquina.

Instale a máquina 1 como de costume (seção 2). Na máquina 2, siga a mesma seção, com o mesmo SQL Server e o mesmo nome de banco (**Já existe — apenas configurar**), e veja os itens abaixo.

**O login `sgconexos_app` na máquina 2.** A máquina 1 já criou o login `sgconexos_app`. Por isso, durante a instalação da máquina 2, o instalador pergunta se pode **trocar a senha** dele (seção 2.2, "Login `sgconexos_app` que já existe"). **Responda Não:** trocando a senha, a máquina 1 perde a conexão com o banco. Depois execute o instalador de novo na máquina 2, escolha **Atualizar a instalação existente** e, na tela do login de instalação, informe o `sgconexos_app` e a senha dele, que está na linha `SQLSERVER_PASSWORD` do `.env` da máquina 1 (`C:\Program Files\SGConexos\.env`).

### F.1 A mesma chave de segredos nas duas máquinas

O segredo do login Microsoft e a senha do e-mail ficam gravados **no banco**, cifrados com a chave `SG_CHAVE_SEGREDOS` do `.env`. Se cada máquina tiver uma chave, o que uma grava a outra não abre: o login Microsoft e o e-mail passam a funcionar só numa delas.

- **Instalação nova da máquina 2:** na tela **Chave de segredos**, cole o valor de `SG_CHAVE_SEGREDOS` do `.env` da máquina 1 (os 64 caracteres depois do `=`). O instalador recusa um valor que não tenha exatamente 64 caracteres de `0` a `9` e `A` a `F`.
- **As duas máquinas já instaladas, cada uma com a sua chave** (o caso de quem instalou antes da 1.4.36):
  1. Abra o `.env` da máquina 1 (`C:\Program Files\SGConexos\.env`, como Administrador) e copie a linha `SG_CHAVE_SEGREDOS=...`.
  2. No `.env` da máquina 2, substitua a linha `SG_CHAVE_SEGREDOS` por ela. As duas linhas ficam **idênticas**.
  3. Reinicie o serviço nas duas: `net stop SGConexos` e `net start SGConexos`.
  4. Em **Administração › Configurações**, informe de novo, **uma vez**, o segredo do cliente do login Microsoft (Anexo D) e a senha do e-mail, se houver. O que a máquina 2 tinha gravado com a chave dela não abre mais com a chave unificada.

Guarde uma cópia da chave junto dos backups do banco (seção 6.1): ela vale para as duas máquinas.

### F.2 Nome de cada máquina: `SG_NOME_INSTANCIA`

Cada tarefa longa grava no banco qual máquina a executa, e os erros em **Administração › Erros** mostram em qual delas aconteceram. O nome padrão é o nome do Windows, sem os caracteres fora de letras, números, ponto e hífen (cada um deles vira hífen).

Acrescente ao `.env` uma linha `SG_NOME_INSTANCIA` **diferente em cada máquina** quando:

- as duas máquinas têm o **mesmo nome** do Windows; ou
- os nomes só diferem nesses caracteres que viram hífen: `SRV_APP1` e `SRV-APP1`, por exemplo, viram os dois `SRV-APP1`.

```
SG_NOME_INSTANCIA=SRVAPP01
```

Use letras, números, ponto e hífen. Com nomes do Windows que já são diferentes, não é preciso.

**Dois serviços na mesma máquina** (duas instalações do SGConexos no mesmo Windows, ligadas ao mesmo banco): `SG_NOME_INSTANCIA` **diferente em cada `.env`**. Com o mesmo nome, cada serviço toma as tarefas do outro por tarefas de um processo antigo dele que morreu, e as retoma ou desfaz enquanto o outro ainda trabalha. Se isso acontecer, o log registra `instancia.nome_duplicado` e **Administração › Erros** mostra um alerta (um por dia) dizendo que dois processos usam o mesmo `SG_NOME_INSTANCIA`: corrija o `.env` e reinicie os serviços.

### F.3 Endereço do usuário: `SG_PROXIES_CONFIAVEIS`

Atrás do balanceador, toda conexão chega à máquina com o IP **do balanceador**. O sistema bloqueia um endereço depois de 20 senhas erradas; sem esta linha, ele contaria todos os usuários como um só endereço, e um usuário errando a senha bloquearia o acesso de todos.

Acrescente ao `.env` das **duas** máquinas o IP (ou os IPs) do NetScaler, separados por vírgula. Vale **haja ou não** um nginx ou IIS local na frente do sistema:

```
SG_PROXIES_CONFIAVEIS=10.1.0.5, 10.1.0.6
```

Peça à equipe de rede para confirmar que o NetScaler **acrescenta** o endereço do usuário ao cabeçalho `X-Forwarded-For` (não o substitui). O NetScaler também pode pôr o endereço do usuário num cabeçalho **próprio** (a opção "Client IP header insertion", com um nome escolhido pela rede), que o sistema não lê: a equipe de rede precisa configurá-lo para **acrescentar ao `X-Forwarded-For`**. Reinicie o serviço depois de alterar o `.env`.

Se o log do sistema (`logs\sgconexos-AAAA-MM-DD.log`) tiver a linha `login.ip_parece_proxy`, a configuração acima está errada: o IP do balanceador falta em `SG_PROXIES_CONFIAVEIS`, ou o `X-Forwarded-For` não chega como esperado. A linha aparece uma vez a cada início do serviço e traz o IP da conexão e o `X-Forwarded-For` recebidos: confira o IP do NetScaler na lista e reinicie o serviço.

A **ausência** dessa linha **não prova** que a configuração está certa: ela só aparece quando o sistema reconhece o erro. A confirmação da equipe de rede (o NetScaler acrescenta o endereço ao `X-Forwarded-For`) é a verificação de verdade.

### F.4 Atualizar com duas máquinas

As duas máquinas precisam rodar a **mesma versão**: uma máquina com a versão antiga, no banco já atualizado, pode gravar dados no formato velho. Atualize sempre nesta ordem:

1. **Pare o serviço nas duas máquinas**: `net stop SGConexos` (PowerShell como Administrador).
2. **Atualize a máquina 1** (seção 6.2). Ela faz o backup do banco e aplica as atualizações dele.
3. **Atualize a máquina 2.** Ela encontra o banco já atualizado: não refaz o backup nem as atualizações.
4. **Inicie o serviço nas duas** (`net start SGConexos`, se o instalador não o tiver iniciado) e abra `/health` em cada uma.

Se as duas forem atualizadas ao mesmo tempo, por engano, o banco não se estraga: a segunda espera, até 10 minutos, a primeira terminar de atualizar o banco, e então encontra tudo aplicado. Mas a ordem acima continua necessária, para nenhuma máquina rodar a versão velha no banco novo.

**Importação pela linha de comando.** O comando `scripts/importar-planilha.ts` (carga pelo caminho do servidor, para volumes que o navegador não aguenta) **não** pode ser usado com as duas máquinas no ar: ele só confere a posse da carga entre uma etapa e outra, e a outra máquina pode tomá-la no meio de uma etapa. Pare o serviço na outra máquina (`net stop SGConexos`) antes de usá-lo e inicie-o de novo quando a carga terminar. Pela tela, a importação funciona normalmente com as duas máquinas.

### F.5 Backup diário com duas máquinas

O instalador agenda a tarefa **SGConexos\Backup diario** nas **duas** máquinas, e as duas a disparam às 02:00. **Só uma faz o backup de cada dia**: a que chega primeiro pega uma trava no SQL Server, faz o backup e marca no banco o dia como feito, pela data do relógio do SQL Server. A outra termina sem fazer nada: no Agendador de Tarefas o último resultado fica `0`, e o log `logs\backup-AAAA-MM.log` dessa máquina registra `backup.em_andamento`, se encontrou a trava ocupada (a primeira ainda está fazendo o backup), ou `backup.ja_feito_hoje`, se encontrou o dia já marcado. Não é erro, e nada aparece em **Administração › Erros**.

Mantenha a tarefa nas duas máquinas: se uma estiver fora do ar às 02:00, a outra faz o backup. O dia só é marcado depois de um backup que deu certo; se ele falhar, o erro aparece em **Administração › Erros**, como sempre.

Para um **backup extra** (antes de uma importação grande, por exemplo), use o comando da seção 6.1, e não o **Executar** do Agendador de Tarefas. O **Executar** roda a própria tarefa das 02:00, que não faz um segundo backup no mesmo dia. Se a outra máquina estiver fazendo um backup naquele momento, o comando termina sem backup novo e o log registra `backup.em_andamento` ("backup em andamento em outro servidor"): espere alguns minutos e rode de novo.

---

*Dúvidas na instalação: contate o suporte técnico do sistema.*
