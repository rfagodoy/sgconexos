# Manual de Instalação — Sistema de Gestão de Conexos

Guia para o time de TI instalar o sistema no servidor. A instalação é feita por
um único assistente (`setup.exe`) e leva poucos minutos. O sistema roda como um
**Serviço do Windows** (inicia sozinho com o servidor, sem janelas abertas) e é
acessado pelo navegador nas estações.

---

## 1. Antes de começar

Tenha em mãos / verifique:

- [ ] **Acesso de administrador** ao servidor Windows.
- [ ] **SQL Server 2016 ou superior** instalado e acessível (Express, Standard ou
      Enterprise). Com:
  - **Autenticação SQL Server** habilitada (modo misto) e um usuário com permissão
    para **criar banco e tabelas** (ou um banco vazio já criado);
  - protocolo **TCP/IP** habilitado e a **porta** conhecida (padrão 1433);
- [ ] **Dados de conexão do SQL:** endereço/host, porta, nome do banco, usuário e senha.
- [ ] **Porta HTTP** livre para o sistema (padrão **3000**).
- [ ] *(Opcional)* dados do **servidor de e-mail (SMTP)**, se for usar notificações.

> Requisitos completos de hardware, software e rede: ver o *Guia de Pré-Instalação
> e Requisitos*.

---

## 2. Instalação (passo a passo)

1. Copie o arquivo **`sgconexos-setup-<versão>.exe`** para o servidor.
2. Clique com o botão direito → **Executar como administrador**.
3. Se aparecer um aviso do **Windows SmartScreen** ("editor desconhecido"),
   clique em **Mais informações → Executar assim mesmo**.
4. Avance pelo assistente, informando:

   **Banco de Dados (SQL Server)**
   | Campo | O que informar |
   |---|---|
   | Servidor (host) | Endereço do SQL Server (ex.: `localhost` se for o mesmo servidor) |
   | Porta | Porta do SQL Server (padrão `1433`) |
   | Nome do banco | Nome do banco a usar (ex.: `sgconexos`) — criado automaticamente se não existir |
   | Usuário / Senha | Login SQL com permissão para criar banco e tabelas |

   **Aplicação**
   | Campo | O que informar |
   |---|---|
   | Porta HTTP | Porta de acesso ao sistema (padrão `3000`) |

   **E-mail (SMTP)** — opcional, pode deixar em branco e configurar depois na tela
   de Administração.

5. Conclua. O instalador cria o banco e as tabelas, registra o serviço, abre a
   porta no firewall e inicia o sistema. Ao final, o navegador abre o sistema.

---

## 3. Primeiro acesso

1. Abra no navegador: **`http://localhost:<porta>/`** (no próprio servidor) ou
   **`http://<endereço-do-servidor>:<porta>/`** (de uma estação).
2. Entre com o usuário inicial:
   - **Usuário:** `admin`
   - **Senha:** `admin123*`
3. O sistema **exige a troca da senha** no primeiro acesso. Defina uma senha forte
   e guarde-a com segurança.

---

## 4. Acesso pelas estações

As estações acessam o sistema pelo navegador (Chrome, Edge ou Firefox) no endereço
**`http://<endereço-do-servidor>:<porta>/`**. Confirme que:

- a **porta** (padrão 3000) está liberada no firewall do servidor (o instalador já
  cria a regra) e em eventuais firewalls de rede;
- as estações **alcançam o servidor** pela rede interna.

---

## 5. Operação do dia a dia

- O sistema roda como o serviço **"Sistema de Gestao de Conexos"** (veja em
  `services.msc`). Sobe sozinho com o servidor e reinicia em caso de falha.
- **Iniciar/parar** manualmente: pelo `services.msc` ou
  `net start SGConexos` / `net stop SGConexos` (como administrador).
- **Logs:** ficam em `C:\Program Files\SGConexos\logs\`. É o primeiro lugar a
  olhar se algo não funcionar.
- **Saúde:** `http://localhost:<porta>/health` responde `{"status":"ok",...}` quando
  o sistema está no ar (útil para monitoramento).

---

## 6. Backup

O sistema guarda tudo no **banco de dados SQL Server**. Estabeleça uma rotina de
**backup do banco** (ex.: job diário do SQL Server Agent ou tarefa agendada com
`sqlcmd BACKUP DATABASE`), e **teste a restauração** periodicamente. Faça também um
backup **antes de cada atualização de versão** e antes de importações em massa.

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

---

## 7. Atualização de versão

1. Faça **backup do banco**.
2. Execute o `setup.exe` da **nova versão** por cima da instalação existente.
3. Ele atualiza os arquivos, aplica as mudanças necessárias no banco e reinicia o
   serviço. Os dados são preservados.

---

## 8. Desinstalação

Painel de Controle → Programas → **Sistema de Gestao de Conexos** → Desinstalar.
Isso remove o serviço, a regra de firewall e os arquivos. **O banco de dados NÃO é
apagado** — os dados permanecem no SQL Server.

---

## 9. Problemas comuns

| Sintoma | O que verificar |
|---|---|
| O serviço não inicia após instalar | Dados de conexão do SQL no assistente; ver `logs\servico-err.log` |
| "Falha ao conectar ao SQL Server" | TCP/IP habilitado no SQL, porta correta, autenticação SQL habilitada, firewall do SQL |
| Estações não abrem o sistema | Porta (3000) liberada no firewall; endereço/porta corretos; servidor acessível na rede |
| Esqueceram a senha do administrador | Contatar o suporte para redefinição |
| "O banco de dados está sem espaço para gravar" | Log de transações cheio ou disco do SQL Server cheio: ver "Backup do log de transações" (seção 6) |
| Aviso do SmartScreen ao instalar | Instalador ainda não assinado — "Mais informações → Executar assim mesmo" |

---

*Em caso de dúvida na instalação, entre em contato com o suporte técnico do sistema.*
