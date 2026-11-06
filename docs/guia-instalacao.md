# Guia de Instalação — Sistema de Gestão de Conexos

Este guia leva o sistema do zero até o uso, num servidor Windows. Siga as seções na ordem. Cada passo diz o que fazer e o que você deve ver ao final. Se o que aparecer for diferente, a seção 11 (Problemas comuns) diz o que fazer.

> Válido a partir da versão 1.4.11 (seção 5.7: 1.4.12). Público: equipe de TI, com acesso de Administrador ao servidor.

| Etapa | Seção | Obrigatória? | Tempo |
|---|---|---|---|
| Juntar o que é preciso | 1 | Sim | — |
| Instalar o sistema (`setup.exe`) | 2 | Sim | 10 min |
| Conferir e fazer o primeiro acesso | 3 | Sim | 5 min |
| Liberar para os usuários | 4 | Sim | 5 min |
| Publicar com HTTPS pelo IIS | 5 | Recomendada | 15 min |
| Login com a conta Microsoft (Entra ID) | 6 | Opcional | 20 min |

As seções 7 a 10 tratam de atualização, backup, operação e desinstalação.

---

## 1. Antes de começar

### 1.1 Servidor

| Item | Mínimo | Recomendado |
|---|---|---|
| Sistema operacional | Windows Server 2016 | Windows Server 2019 ou 2022 |
| Processador | 2 vCPU | 4 vCPU |
| Memória | 8 GB | 16 GB (cargas de 200 mil linhas ou mais) |
| Disco livre | 2 GB para o sistema | o banco cresce no SQL Server, não na pasta do sistema |
| Acesso | usuário Administrador do Windows | — |

Não é preciso instalar Node.js nem nenhum outro programa: tudo vem dentro do instalador. O sistema é usado pelo navegador (Chrome, Edge ou Firefox atualizados).

### 1.2 Banco de dados (SQL Server)

O sistema usa um **SQL Server 2016 ou superior** (Express, Standard ou Enterprise), no mesmo servidor ou em outro da rede. O instalador **não** instala o SQL Server.

Peça ao responsável pelo SQL Server (DBA):

- [ ] **Autenticação SQL Server** habilitada (modo misto). O sistema entra com usuário e senha, não com a conta do Windows.
- [ ] Protocolo **TCP/IP** habilitado e a porta conhecida (padrão `1433`).
- [ ] Se o banco estiver em outro servidor: a porta liberada no firewall dele e, se for instância nomeada, o serviço **SQL Server Browser** em execução.
- [ ] Um **login próprio** para o sistema, e um banco para ele. O jeito mais simples é o DBA rodar o script abaixo, trocando a senha:

```sql
CREATE DATABASE sgconexos;
ALTER DATABASE sgconexos SET RECOVERY SIMPLE;
CREATE LOGIN sgconexos_app WITH PASSWORD = 'TroqueEstaSenha!2026';
USE sgconexos;
CREATE USER sgconexos_app FOR LOGIN sgconexos_app;
ALTER ROLE db_owner ADD MEMBER sgconexos_app;
```

> O modo de recuperação SIMPLE é o recomendado: o sistema faz backup completo diário (seção 8). Se a empresa exigir o modo FULL, o DBA precisa agendar também o backup do log, senão o log enche e o banco para de aceitar gravações.

Com o banco criado pelo DBA, no instalador você vai escolher **"Já existe — apenas configurar"**. Se preferir que o instalador crie o banco, o login precisa da permissão **dbcreator**.

### 1.3 Para publicar com HTTPS (seção 5)

- [ ] Um **nome** para o sistema no DNS interno, apontando para este servidor. Exemplo: `sgconexos.empresa.com.br`. Para conferir, numa estação, `ping sgconexos.empresa.com.br` deve responder com o IP do servidor.
- [ ] Um **certificado** que sirva para esse nome. Pode ser um certificado coringa, como `*.empresa.com.br`. Tenha o arquivo **.pfx** e a senha dele, ou deixe o certificado já importado no servidor, em **Certificados (Computador local) › Pessoal**.
- [ ] **Internet** no servidor durante a configuração, para baixar dois complementos gratuitos do IIS. Sem internet, veja a seção 5.5.

### 1.4 Para o login com a conta Microsoft (seção 6)

- [ ] A seção 5 concluída: a Microsoft só aceita o login com endereço **https**.
- [ ] Alguém com permissão para **registrar aplicativos** no Microsoft Entra ID da empresa (por exemplo, o papel **Administrador de Aplicativos**).

### 1.5 Resumo do que ter em mãos

| Informação | Exemplo |
|---|---|
| Servidor do SQL Server | `localhost`, `SRVSQL01` ou `SRVSQL01\SQLEXPRESS` |
| Porta do SQL Server | `1433` |
| Login e senha do SQL | `sgconexos_app` / (senha) |
| Nome do banco | `sgconexos` |
| Nome DNS do sistema (seção 5) | `sgconexos.empresa.com.br` |
| Certificado (seção 5) | `certificado.pfx` e a senha dele |
| Servidor de e-mail (opcional) | `smtp.empresa.com.br`, porta 587, usuário e senha |

---

## 2. Instalar o sistema

1. Copie o arquivo **`sgconexos-setup-1.4.15.exe`** para o servidor.
2. Clique nele com o botão direito e escolha **Executar como administrador**.
3. Se aparecer o aviso azul do **Windows SmartScreen** ("O Windows protegeu o computador"), clique em **Mais informações** e depois em **Executar assim mesmo**. O aviso aparece porque o instalador não tem assinatura digital.
4. Siga as telas do assistente:

| Tela | O que fazer |
|---|---|
| Bem-vindo | **Avançar**. |
| Instalação existente | Só aparece se o sistema já estiver instalado. Nesse caso, siga a seção 7. |
| Conta de administração | Só aparece junto com a anterior. Deixe desmarcado (seção 7, passo 4). |
| Pasta de destino | Deixe a pasta padrão, `C:\Program Files\SGConexos`. Precisa ser um disco local, não de rede. |
| Banco de dados — Onde está | **Nesta mesma máquina** ou **Em outro servidor da rede**. |
| Banco de dados — Endereço | Nome ou IP do servidor do SQL. Escolha **Instância padrão, na porta** `1433`, ou **Instância nomeada** e digite o nome (ex.: `SQLEXPRESS`). Deixe marcado **Aceitar o certificado do servidor sem validar**. |
| Banco de dados — Usuário e senha | O login SQL do sistema (ex.: `sgconexos_app`) e a senha. |
| Banco de dados — Nome do banco | `sgconexos`. Marque **Já existe — apenas configurar** se o DBA criou o banco; senão, **Ainda não existe — criar agora**. |
| Banco de dados — Teste de conexão | Clique em **Testar conexão**. Só avance quando aparecer que a conexão deu certo. Se der erro, a mensagem diz o que corrigir; volte, ajuste e teste de novo. |
| Aplicação | Porta `3000`. Marque **Acesso direto pela rede, nesta porta**, mesmo que você vá usar o IIS depois: a seção 5 cuida disso. Deixe marcado o **backup diário**. |
| E-mail (SMTP) | Opcional. Pode deixar em branco e configurar depois, na tela de Administração. |
| Pronto para instalar | Confira o resumo e clique em **Instalar**. |
| Concluído | Deixe marcado **Abrir o SGConexos no navegador** e clique em **Concluir**. |

Durante a instalação, o assistente cria as tabelas do banco, registra o serviço do Windows **SGConexos** (que inicia sozinho com o servidor), libera a porta 3000 no firewall e agenda o backup diário. Ao final, o navegador abre a tela de login.

---

## 3. Conferir e fazer o primeiro acesso

1. No próprio servidor, abra `http://localhost:3000`. Deve aparecer a **tela de login**, com a versão **1.4.15** no rodapé.
2. Entre com o usuário inicial: usuário `admin`, senha `admin123*`.
3. O sistema pede uma **senha nova**. Escolha uma senha forte e guarde-a em local seguro.

> A conta `admin` é a **conta de emergência**: mesmo com o login Microsoft ligado (seção 6), ela continua entrando com usuário e senha. Não a desative e não perca a senha.

Para conferir sem o navegador, `http://localhost:3000/health` deve mostrar `{"status":"ok", ...}`.

---

## 4. Liberar para os usuários

1. Cadastre as pessoas em **Administração › Usuários**, cada uma com o perfil de acesso adequado.
2. Passe o endereço para elas:

| Situação | Endereço |
|---|---|
| Sem a seção 5 | `http://<nome-do-servidor>:3000` |
| Com a seção 5 | `https://sgconexos.empresa.com.br` |

Sem a seção 5 o sistema funciona, mas o navegador mostra "Não seguro" e a senha trafega sem criptografia na rede. Para uso em produção, faça a seção 5.

> Se você vai ligar o login Microsoft (seção 6), o **Login de rede** de cada usuário precisa ser a conta Microsoft completa da pessoa, como `maria.silva@empresa.com.br`. Veja a seção 6.2.

---

## 5. Publicar com HTTPS pelo IIS

Ao final desta seção, os usuários entram por `https://sgconexos.empresa.com.br`, com cadeado no navegador. O IIS recebe o acesso e o repassa ao sistema, que continua rodando como serviço. Um script faz toda a configuração.

### 5.1 Conferir o que é preciso

- [ ] O nome DNS aponta para este servidor (seção 1.3).
- [ ] O certificado está à mão: o arquivo `.pfx` e a senha, ou já importado no servidor.
- [ ] O sistema está no ar: `http://localhost:3000` abre a tela de login.

### 5.2 Rodar o script

Abra o **PowerShell como Administrador** (menu Iniciar, digite PowerShell, botão direito, **Executar como administrador**) e rode os dois comandos abaixo, trocando o nome pelo do seu sistema.

Se o certificado **já está importado** no servidor:

```powershell
cd "C:\Program Files\SGConexos\iis"
powershell -ExecutionPolicy Bypass -File .\configurar-iis.ps1 -Nome sgconexos.empresa.com.br
```

Se você tem o **arquivo .pfx** (o script pede a senha dele):

```powershell
cd "C:\Program Files\SGConexos\iis"
powershell -ExecutionPolicy Bypass -File .\configurar-iis.ps1 -Nome sgconexos.empresa.com.br -Pfx C:\temp\certificado.pfx
```

### 5.3 O que o script faz

O script mostra cada etapa na tela, com **OK** em verde quando ela dá certo. Se alguma falhar, ele para e explica o motivo em vermelho.

1. Instala o que faltar: o IIS e os complementos **URL Rewrite** e **Application Request Routing (ARR)**, baixados do site da Microsoft.
2. Ajusta o IIS para as operações longas do sistema: tempo limite de 1 hora, para importações grandes, e sem retenção de respostas.
3. Escolhe o certificado: o importado do `.pfx` ou, se nenhum `.pfx` for informado, um já instalado que sirva para o nome.
4. Cria o site **SGConexos** no IIS, com as portas 80 e 443 para o nome informado, e libera essas portas no firewall. Os outros sites do IIS não são alterados.
5. **Testa** o acesso `https://` pelo IIS. Se o teste falhar, o script para sem mexer no sistema.
6. Com o teste aprovado, **fecha a porta 3000** para a rede, para ninguém entrar sem HTTPS, reinicia o serviço e testa de novo. Se o segundo teste falhar, o script volta tudo como estava.

No final aparece **Pronto. O sistema está publicado em https://...**, com os dois endereços que a seção 6 vai pedir.

### 5.4 Conferir de uma estação

| Teste | Resultado esperado |
|---|---|
| Abrir `https://sgconexos.empresa.com.br` | Tela de login, com cadeado no navegador |
| Abrir `http://sgconexos.empresa.com.br` | Vai sozinho para o endereço `https://` |
| Abrir `http://<nome-do-servidor>:3000` | **Não abre.** É o esperado: o acesso agora é só pelo endereço seguro |

Avise os usuários do endereço novo.

### 5.5 Servidor sem internet

Baixe os dois instaladores num computador com internet e copie-os para uma pasta do servidor, por exemplo `C:\temp\iis`:

| Complemento | Página de download |
|---|---|
| URL Rewrite 2.1 (x64) | `https://www.iis.net/downloads/microsoft/url-rewrite` |
| Application Request Routing 3.0 (x64) | `https://www.iis.net/downloads/microsoft/application-request-routing` |

Depois rode o script acrescentando `-PastaInstaladores C:\temp\iis`.

### 5.6 Trocar o certificado, trocar o nome ou desfazer

- **Certificado renovado:** rode o mesmo comando da seção 5.2 de novo, com o `.pfx` novo.
- **Nome novo:** rode de novo com o `-Nome` novo. O nome antigo deixa de funcionar.
- **Desfazer:** rode com `-Remover` no lugar de `-Nome ...`. O site é removido e o sistema volta a ser acessado por `http://<servidor>:3000`.

### 5.7 Quando a publicação é pelo nginx

Se a TI já publica o sistema por um **nginx**, **não rode** o `configurar-iis.ps1`: as portas 80 e 443 já estão com o nginx. O nginx precisa dos mesmos ajustes que o script faz no IIS. Sem eles, a importação de planilha acima de 1 MB é recusada (erro 413) e operações longas são cortadas (erro 504).

- **nginx no mesmo servidor do sistema:** o instalador confere a configuração dele ao final de cada instalação ou atualização. Se faltar algum ajuste, ele mostra o que falta e pergunta se deve aplicar. Com **Sim**, ele guarda uma cópia dos arquivos, aplica os ajustes, valida com `nginx -t` e recarrega o nginx sem derrubar ninguém. Se algo falhar, os arquivos voltam como estavam.
- **nginx em outro servidor:** o instalador não tem acesso a ele. A TI confere de qualquer computador, pelo endereço:

```powershell
cd "C:\Program Files\SGConexos"
powershell -ExecutionPolicy Bypass -File .\proxy\nginx-sgconexos.ps1 -Modo Testar -Url https://sgconexos.empresa.com.br
```

Os ajustes, com um exemplo pronto, estão em `C:\Program Files\SGConexos\proxy\LEIA-ME-nginx.txt`. Para conferir ou aplicar à mão no nginx do mesmo servidor, use o mesmo script com `-Modo Verificar` ou `-Modo Aplicar`.

> Instalações sem o `setup.exe` usam o kit manual (veja o Anexo).

---

## 6. Login com a conta Microsoft (Entra ID)

Com o login Microsoft ligado, os usuários entram com a mesma conta do e-mail corporativo, sem senha própria no sistema. Requer a seção 5 concluída.

Nos exemplos abaixo, troque `sgconexos.empresa.com.br` pelo nome do seu sistema.

### 6.1 Registrar o aplicativo no Entra ID

Quem tem permissão no Entra ID da empresa faz estes passos em `https://portal.azure.com`:

Abra **Microsoft Entra ID › Registros de aplicativo › Novo registro** e preencha:

| Campo | Valor |
|---|---|
| Nome | `SGConexos` |
| Tipos de conta com suporte | Somente contas deste diretório organizacional |
| URI de Redirecionamento — plataforma | **Web** |
| URI de Redirecionamento — endereço | `https://sgconexos.empresa.com.br/auth/sso/callback` |

Depois:

1. Clique em **Registrar**. Na página que abre, anote o **ID do aplicativo (cliente)** e o **ID do diretório (locatário)**.
2. Abra **Certificados e segredos › Novo segredo do cliente**, escolha a validade (por exemplo, 24 meses) e clique em **Adicionar**. Copie a coluna **Valor**, não a coluna "ID do segredo". O valor só aparece agora.
3. Anote a **data de vencimento** do segredo. Quando ele vencer, ninguém entra pela conta Microsoft (só a conta `admin`) até um segredo novo ser gerado e colado no sistema (seção 6.3).
4. **Opcional, para definir o perfil pelo grupo da pessoa:** abra **Configuração de token › Adicionar declaração de grupos**, marque **Grupos de segurança** e clique em **Adicionar**. Para cada grupo que vai usar, anote o **ID do objeto** dele, que fica em **Microsoft Entra ID › Grupos**.

As permissões de API que já vêm no registro (`User.Read`) bastam. Se a política da empresa pedir, clique em **Permissões de API › Conceder consentimento do administrador**.

### 6.2 Cadastrar os usuários no sistema

O sistema **não cria usuários sozinho**: só entra quem estiver cadastrado. Em **Administração › Usuários**, para cada pessoa:

- **Login de rede:** a conta Microsoft completa, igual à do e-mail corporativo. Exemplo: `maria.silva@empresa.com.br`.
- **Perfil:** o perfil de acesso. Se houver mapeamento de grupos (seção 6.3), ele é substituído pelo perfil do grupo a cada entrada.

> Se o login for cadastrado só como `maria.silva`, a pessoa autentica na Microsoft, mas o sistema recusa com a mensagem "não está cadastrada neste sistema". O login não pode ser alterado depois do cadastro: nesse caso, inative o usuário antigo e cadastre de novo com a conta completa.

### 6.3 Ligar no sistema

Entre com a conta `admin` e abra **Administração › Configurações**, quadro **Login pela conta da empresa (SSO)**:

| Campo | O que colocar |
|---|---|
| Tipo | **Entra ID (Azure AD)** |
| Directory (tenant) ID | O **ID do diretório (locatário)** anotado no passo 6.1 |
| Client ID (ID do aplicativo) | O **ID do aplicativo (cliente)** |
| Client Secret | O **Valor** do segredo |
| Endereço público | `https://sgconexos.empresa.com.br`, sem barra no fim |
| Mapeamento de grupos | Opcional. Cada linha liga o **ID do objeto** de um grupo a um perfil. Vale o primeiro grupo da lista que casar |
| Nome do claim de grupos | Deixe `groups` |
| Texto do botão de entrada | Opcional. Padrão: "Entrar com a conta da empresa" |

1. Confira o **endereço de retorno** que a tela mostra. Ele precisa ser idêntico ao registrado no Entra ID: `https://sgconexos.empresa.com.br/auth/sso/callback`.
2. Clique em **Testar provedor**. Deve aparecer **"Provedor respondeu e as credenciais foram aceitas."**
3. Ligue a chave **Usar o login da empresa** e clique em **Salvar configuração de login**.

### 6.4 Testar

1. Abra uma **janela anônima** do navegador e acesse `https://sgconexos.empresa.com.br`.
2. A tela de login mostra o botão **Entrar com a conta da empresa**. Clique nele e entre com uma conta cadastrada na seção 6.2.
3. Você volta ao sistema já conectado.

A conta `admin` entra pelo link **Entrar com a conta de administração do sistema**, abaixo do botão.

---

## 7. Atualizar para uma nova versão

1. Confirme que **ninguém está importando planilha** no momento.
2. Copie o `setup.exe` da versão nova para o servidor e execute-o **como administrador**.
3. Na tela **Instalação existente**, deixe marcado **Atualizar a instalação existente** e avance.
4. Na tela **Conta de administração**, deixe **desmarcado**, a menos que ninguém saiba mais a senha do `admin`. Marcando, a senha volta a `admin123*`: a conta é reativada, o bloqueio por tentativas é levantado e o sistema exige a troca no próximo acesso. Como essa senha é conhecida, entre logo com o `admin` depois da instalação e defina a nova.
5. Avance até **Instalar**.

O instalador não pergunta nada sobre o banco: ele reaproveita a configuração atual. Antes de alterar o banco, ele faz um **backup automático**, aplica as atualizações e reinicia o serviço. Se o serviço não subir na versão nova, ele oferece voltar à versão anterior.

A publicação pelo IIS ou pelo nginx (seção 5) e o login Microsoft (seção 6) **continuam como estavam**: não é preciso refazer. Em particular:

- **Porta 3000:** se a TI a fechou no firewall, a atualização a mantém fechada.
- **nginx no mesmo servidor:** ao final, o instalador confere a configuração dele e, se faltar algum ajuste, pergunta se deve aplicar (seção 5.7).

Depois de atualizar, peça aos usuários que recarreguem a página com **Ctrl+F5**.

> Se o banco estiver no modo FULL sem backup do log, o instalador pergunta se pode passar para o modo SIMPLE. Responda **Sim**, a menos que o DBA faça backup do log.

---

## 8. Backup

- O backup diário roda às **02:00**, pela tarefa agendada **SGConexos › Backup diario**, e guarda os **14 últimos dias**. Ele fica na pasta de backup do SQL Server.
- Falhas aparecem em **Administração › Erros** e em `C:\Program Files\SGConexos\logs\backup-AAAA-MM.log`.
- Para mudar a quantidade de dias, altere `SG_BACKUP_DIAS` no arquivo `C:\Program Files\SGConexos\.env`. Vale a partir do backup seguinte.
- Faça um **backup manual** antes de importações muito grandes.
- **Teste a restauração** de tempos em tempos. Backup que nunca foi restaurado não é garantia.
- Guarde uma cópia do arquivo `C:\Program Files\SGConexos\.env` em local seguro. Ele tem os dados de conexão com o banco, e é a única parte da instalação que não se recria a partir do instalador.

> Se o banco estiver no modo FULL sem backup do log, o log cresce até encher e o sistema mostra "O banco de dados está sem espaço para gravar". A solução é a mesma da seção 1.2: `ALTER DATABASE sgconexos SET RECOVERY SIMPLE;` e reiniciar o serviço.

---

## 9. Operação do dia a dia

| Ação | Como |
|---|---|
| Ver se está no ar | `services.msc` › **Sistema de Gestao de Conexos**, ou abrir `/health` no endereço do sistema |
| Parar / iniciar | `net stop SGConexos` / `net start SGConexos` (PowerShell como Administrador) |
| Logs | `C:\Program Files\SGConexos\logs\`: o `sgconexos-AAAA-MM-DD.log` é o primeiro lugar a olhar |
| Erros vistos pelo sistema | **Administração › Erros** |

> **Não pare o serviço durante uma importação.** Se uma importação for interrompida no meio, use o **Desfazer** da carga na tela de Auditoria, em vez de importar de novo.

---

## 10. Desinstalar

1. Se você fez a seção 5, rode antes o script com `-Remover` (seção 5.6).
2. Abra **Painel de Controle › Programas › Sistema de Gestao de Conexos › Desinstalar**.

O serviço, a regra de firewall, a tarefa de backup e os arquivos são removidos. O instalador pergunta se deve manter o arquivo de configuração (`.env`). **O banco de dados não é apagado**: os dados continuam no SQL Server.

---

## 11. Problemas comuns

### Na instalação

| O que aparece | O que fazer |
|---|---|
| Teste de conexão: não encontra o servidor | Confira o nome do servidor e a porta. No SQL Server Configuration Manager, **TCP/IP** precisa estar habilitado. Com o banco em outro servidor, a porta precisa estar liberada no firewall dele |
| Teste de conexão: instância nomeada não encontrada | O serviço **SQL Server Browser** precisa estar em execução no servidor do banco, e a porta UDP 1434 liberada |
| Teste de conexão: login falhou | Usuário ou senha errados, ou o SQL Server sem **autenticação SQL** (modo misto) |
| Teste de conexão: sem permissão para criar o banco | Peça ao DBA que crie o banco (seção 1.2) e escolha **Já existe — apenas configurar** |
| O serviço não inicia ao final | Veja `C:\Program Files\SGConexos\logs\servico-err.log`: ele diz a causa |

### No IIS (seção 5)

| O que aparece | O que fazer |
|---|---|
| "Nenhum certificado válido para ..." | O script lista os certificados do servidor. Rode de novo com `-Pfx <arquivo>` ou com `-Certificado <impressão digital>` de um da lista |
| "Não consegui baixar o URL Rewrite / ARR" | Servidor sem internet: siga a seção 5.5 |
| "O site ... do IIS já responde por ..." | Outro site do IIS usa esse nome. Remova o nome das ligações (bindings) daquele site e rode de novo |
| "O IIS não entregou a aplicação" | Rode `iisreset` e o script de novo. Persistindo, envie ao suporte o que apareceu na tela |
| Na estação, o nome não abre, mas no servidor o script deu OK | O DNS: `ping <nome>` na estação precisa responder com o IP do servidor |
| Navegador acusa "certificado não confiável" | O certificado não serve para o nome, está vencido ou é autoassinado. Use um certificado da empresa para o nome |
| Página azul "IIS Windows Server" | O acesso caiu no site padrão do IIS. Confira o nome digitado; rode o script de novo |
| **404.13** ao importar planilha, ou **502.3** no meio de uma importação | Configuração do IIS alterada depois do script. Rode o script de novo |

### No nginx (seção 5.7)

| O que aparece | O que fazer |
|---|---|
| **413 Request Entity Too Large** ao importar planilha | Falta `client_max_body_size 1024m` no nginx. Rode `proxy\nginx-sgconexos.ps1 -Modo Aplicar` no servidor do nginx, ou peça à TI os ajustes de `proxy\LEIA-ME-nginx.txt` |
| **504 Gateway Time-out** no meio de importação ou exportação | Falta o tempo limite de 1 hora (`proxy_read_timeout 3600s`). Mesma solução da linha acima |
| Página "Welcome to nginx!" ao abrir o endereço sem o "s" | Falta o redirecionamento de http para https. Mesma solução |
| "Não foi possível ajustar o nginx automaticamente" | O instalador não alterou nada. A mensagem diz o motivo: em geral, um bloco escrito numa linha só. A TI aplica à mão os ajustes de `proxy\LEIA-ME-nginx.txt` |

### No login Microsoft (seção 6)

| O que aparece | O que fazer |
|---|---|
| **AADSTS900971** (No reply address provided) | O registro do aplicativo no Entra ID está sem endereço de retorno. Em **Autenticação › Adicionar uma plataforma › Web**, cadastre `https://<nome>/auth/sso/callback` (seção 6.1). O botão Testar provedor não acusa este caso |
| **AADSTS50011** (endereço de resposta não corresponde) | O URI de redirecionamento do registro no Entra ID precisa ser exatamente `https://<nome>/auth/sso/callback` |
| **AADSTS7000215** (segredo inválido) | Foi colada a coluna "ID do segredo" no lugar de **Valor**, ou o segredo venceu. Gere outro (seção 6.1, passo 2) e cole em Configurações |
| "A conta ... não está cadastrada neste sistema" | Cadastre a pessoa com o **Login de rede** igual à conta Microsoft completa (seção 6.2) |
| "A conta ... está inativa neste sistema" | Reative o usuário em **Administração › Usuários** |
| O perfil não é o do grupo | O claim de grupos não foi adicionado (seção 6.1, passo 4), ou o mapeamento usa o nome do grupo em vez do **ID do objeto** |
| O provedor está fora ou ninguém consegue entrar | Entre com a conta `admin`, pelo link **Entrar com a conta de administração do sistema**, e corrija ou desligue o login da empresa em Configurações |

### No uso

| O que aparece | O que fazer |
|---|---|
| Página em branco ou "Failed to fetch dynamically imported module" depois de atualizar | Recarregue com **Ctrl+F5** |
| "Muitas tentativas de acesso" | 5 senhas erradas seguidas: aguarde 15 minutos |
| "O banco de dados está sem espaço para gravar" | Seção 8, último parágrafo |
| Esqueceram a senha do `admin` | Rode o instalador da versão instalada (ou de uma mais nova) e, na tela **Conta de administração**, marque **Redefinir a senha do admin**. A senha volta a `admin123*` e a troca é exigida no próximo acesso. Veja a seção 7 |

---

## Anexo — Instalação sem o `setup.exe` (kit manual com nginx)

Para equipes que preferem instalar arquivo por arquivo, ou publicar pelo **nginx** em vez do IIS, existe o **kit de instalação manual** (`sgconexos-manual-<versão>.zip`). O procedimento completo está no `PROCEDIMENTO-INSTALACAO.pdf`, dentro do kit. O resultado é o mesmo sistema, com o mesmo banco.

---

*Dúvidas na instalação: contate o suporte técnico do sistema.*
