# Instalação em Produção — Sistema de Gestão de Conexos

> Versão do sistema: **1.4.27**. Público: equipe de TI do cliente, com acesso de Administrador ao servidor.

## Resumo

A instalação é feita pelo instalador `setup.exe`: você o executa, informa os dados do banco e ele faz o restante. Ele cria as tabelas, registra o serviço do Windows, libera a porta no firewall, agenda o backup diário e, se houver nginx no mesmo servidor, confere a configuração dele.

Com os pré-requisitos da seção 1 prontos, são três passos:

| Passo | O que fazer | Seção | Tempo |
|---|---|---|---|
| 1 | Executar o instalador e responder às telas | 2 | 10 min |
| 2 | Entrar com o `admin` e trocar a senha | 3 | 5 min |
| 3 | Cadastrar os usuários e fazer a conferência final | 4 e 5 | 20 min |

Os **anexos** só são necessários quando algo da seção 1 ainda não existe no ambiente: banco a preparar pelo DBA (Anexo A), HTTPS a publicar pelo IIS (Anexo B) ou pelo nginx (Anexo C), e login com a conta Microsoft (Anexo D). O Anexo E traz o roteiro de restauração de backup.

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
| Instalador | `sgconexos-setup-1.4.27.exe` | ☐ |
| Servidor do SQL Server | `SRVSQL01` ou `SRVSQL01\SQLEXPRESS` | ☐ |
| Porta do SQL Server | `1433` | ☐ |
| Login e senha do SQL | `sgconexos_app` / (senha) | ☐ |
| Nome do banco | `sgconexos` | ☐ |
| Endereço do sistema | `https://sgconexos.empresa.com.br` | ☐ |
| Servidor de e-mail (opcional) | `smtp.empresa.com.br`, 587, usuário e senha | ☐ |

---

## 2. Instalar

### 2.1 Conferir o instalador

Copie o **`sgconexos-setup-1.4.27.exe`** para o servidor e confira que ele chegou íntegro. No PowerShell:

```powershell
Get-FileHash .\sgconexos-setup-1.4.27.exe -Algorithm SHA256
```

O resultado precisa ser exatamente:

```
261A76FCCDCB10B9F9B12122A1408C8BE21D9C47D1A581476B21BD73BC51A1C2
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
| Banco de dados — Login de instalação | O login de instalação e a senha (seção 1.2). O campo começa vazio |
| Banco de dados — Nome do banco | `sgconexos`. **Ainda não existe — criar agora**, ou **Já existe — apenas configurar** se o DBA o criou |
| Banco de dados — Teste de conexão | Clique em **Testar conexão** e só avance quando der certo. A tela diz se o sistema vai criar o login `sgconexos_app`; se o login de instalação não puder criar logins, ela avisa que o sistema vai usar o próprio login digitado, que **não pode** ser `sysadmin` |
| Aplicação | Porta `3000` e deixe marcado o **backup diário**. Com **nginx neste mesmo servidor**, escolha **Atrás de proxy reverso já configurado**. Nos outros casos (IIS pelo Anexo B, ou nginx em outro servidor), escolha **Acesso direto pela rede, nesta porta** |
| E-mail (SMTP) | Opcional. Pode deixar em branco |
| Pronto para instalar | Confira o resumo e clique em **Instalar** |
| Concluído | Deixe marcado **Abrir o SGConexos no navegador** e clique em **Concluir** |

Se houver **nginx no mesmo servidor**, ao final o instalador confere a configuração dele e, se faltar algum ajuste, pergunta se deve aplicar. Responda **Sim**.

---

## 3. Primeiro acesso

1. No próprio servidor, abra `http://localhost:3000`. Deve aparecer a tela de login, com a versão **1.4.27** no rodapé.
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
- [ ] O backup funciona: no Agendador de Tarefas, clique com o botão direito em **SGConexos › Backup diario › Executar** e confira `C:\Program Files\SGConexos\logs\backup-AAAA-MM.log`.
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
| Backup | Diário às **02:00**, guarda os **14 últimos dias**, na pasta de backup do SQL Server. Para mudar os dias, altere `SG_BACKUP_DIAS` no `.env`. Para restaurar, veja o Anexo E |

- **Não pare o serviço durante uma importação.** Se uma importação for interrompida, use o **Desfazer** da carga na tela de Auditoria, em vez de importar de novo.
- Faça um backup manual antes de importações muito grandes.
- Guarde uma cópia do `.env` do servidor junto dos backups do banco: a linha `SG_CHAVE_SEGREDOS` é a chave que abre o segredo do login Microsoft e a senha do e-mail gravados no banco.
- Acompanhe o espaço em disco do SQL Server (banco + 14 dias de backup + os backups de antes das atualizações).
- Renove o certificado e, se usar o login Microsoft, o segredo do Entra ID antes do vencimento.

### 6.2 Atualizar para uma nova versão

1. Combine um horário em que ninguém esteja importando planilha.
2. Confira o SHA-256 do instalador novo, como na seção 2.1, com o código das notas da versão.
3. Execute o `setup.exe` novo **como administrador** e deixe marcado **Atualizar a instalação existente**.
4. Na tela **Conta de administração**, deixe desmarcado, a menos que ninguém saiba a senha do `admin` (marcando, ela volta à senha inicial).
5. Avance até **Instalar**.

O instalador reaproveita a configuração, faz backup do banco antes de alterá-lo, aplica as atualizações e reinicia o serviço. Se o `.env` usar o login `sa` (ou outro `sysadmin`), aparece a tela **Login do banco de dados**, marcada, que troca para o login próprio do sistema, `sgconexos_app`. A cada instalação e atualização, a pasta do sistema é restrita a Administradores (os demais usuários só leem; `logs\`, `tmp\` e o `.env` nem isso) e o serviço roda com a conta **Serviço Local** (`NT AUTHORITY\LocalService`). Se o serviço não subir, ele oferece voltar à versão anterior. A publicação HTTPS e o login Microsoft continuam como estavam. Depois, peça aos usuários que recarreguem a página com **Ctrl+F5**.

---

## 7. Problemas comuns

| O que aparece | O que fazer |
|---|---|
| Teste de conexão: não encontra o servidor | Confira nome e porta. **TCP/IP** precisa estar habilitado no SQL Server Configuration Manager, e a porta liberada no firewall do servidor do banco |
| Teste de conexão: instância nomeada não encontrada | O **SQL Server Browser** precisa estar em execução, e a porta UDP 1434 liberada |
| Teste de conexão: login falhou | Usuário ou senha errados, ou o SQL Server sem autenticação SQL (modo misto) |
| Teste de conexão: sem permissão para criar o banco | Peça ao DBA que crie o banco (Anexo A) e escolha **Já existe — apenas configurar** |
| "O sistema exige SQL Server 2016 ou superior" | Atualize o SQL Server |
| O serviço não inicia ao final | Veja `C:\Program Files\SGConexos\logs\servico-err.log` |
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

1. Confira se o **endereço de retorno** mostrado na tela é idêntico ao registrado no Entra ID.
2. Clique em **Testar provedor**. Deve aparecer "Provedor respondeu e as credenciais foram aceitas."
3. Ligue **Usar o login da empresa** e clique em **Salvar configuração de login**.
4. Numa janela anônima, clique em **Entrar com a conta da empresa** e entre com uma conta já cadastrada.

| O que aparece | O que fazer |
|---|---|
| **AADSTS900971** ou **AADSTS50011** | O URI de redirecionamento precisa ser exatamente `https://<nome>/auth/sso/callback`, na plataforma **Web** |
| **AADSTS7000215** | Foi colado o "ID do segredo" no lugar do **Valor**, ou o segredo venceu |
| "A conta ... não está cadastrada neste sistema" | Cadastre a pessoa com o Login de rede igual à conta Microsoft completa |
| Ninguém consegue entrar pela conta Microsoft | Entre com o `admin`, pelo link **Entrar com a conta de administração do sistema**, e corrija ou desligue o login da empresa |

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
| `<banco>_diario_AAAAMMDD_HHMM.bak` | Backup diário das 02:00 | 14 dias (`SG_BACKUP_DIAS`) |
| `<banco>_antes_de_<versão>_<data>.bak` | Feito pelo instalador antes de uma atualização que altera o banco | Os 3 mais recentes ficam sempre; os demais saem com mais de 90 dias |

A limpeza só acontece quando a pasta de backup é visível do servidor do sistema. Com o SQL Server em outra máquina, os arquivos antigos precisam ser apagados por lá.

### E.2 Teste: restaurar num banco separado

Não mexe no banco em uso. Primeiro veja os nomes lógicos dos arquivos dentro do backup:

```sql
RESTORE FILELISTONLY FROM DISK = N'D:\Backup\sgconexos_diario_20261117_0200.bak';
```

A coluna `LogicalName` traz dois nomes, o dos dados e o do log (em geral `sgconexos` e `sgconexos_log`). Use-os no comando seguinte, com caminhos novos para os arquivos:

```sql
RESTORE DATABASE sgconexos_teste
   FROM DISK = N'D:\Backup\sgconexos_diario_20261117_0200.bak'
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
   FROM DISK = N'D:\Backup\sgconexos_diario_20261117_0200.bak'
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

*Dúvidas na instalação: contate o suporte técnico do sistema.*
