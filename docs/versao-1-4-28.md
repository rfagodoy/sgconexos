# Versão 1.4.28

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.28 |
| Data | 25 de novembro de 2026 |
| Substitui | 1.4.27 |
| Instalador | sgconexos-setup-1.4.28.exe |
| Migração de banco | Sim, uma (052): cria a permissão "Visualizar conexos" e a concede a **todos** os perfis existentes. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta é uma **versão de segurança**. Ela corrige o que foi encontrado na auditoria de 24 de novembro, feita do ponto de vista de um atacante, incluindo o que o analista do cliente apontou no ambiente de homologação. O detalhamento de cada achado está no **Relatório de Segurança da 1.4.28**, entregue em separado.

---

## O que muda para os usuários

### Nova permissão: "Visualizar conexos"

Até a 1.4.27, qualquer usuário logado conseguia consultar conexos, mesmo sem nenhuma permissão sobre eles. Agora a tela de Conexos, a tela inicial com os totais e todas as consultas de conexos exigem a permissão **Visualizar conexos**.

- **Ninguém perde acesso na atualização:** a permissão é concedida automaticamente a todos os perfis que já existem.
- **Perfis criados depois** precisam ter a opção marcada em Administração › Perfis.
- Quem não tem a permissão não vê o menu Conexos, e a tela inicial mostra só a saudação.

### CPF e CNPJ visíveis só para quem pode ver pessoas

As colunas de **CPF**, **CNPJ** e **número de identificação** de contratados e participantes só aparecem, na grade e nas planilhas exportadas, para quem tem a permissão de **visualizar** no cadastro **Pessoas / Clientes / Fornecedores**. Para os demais, essas colunas não saem do servidor: não basta escondê-las na tela.

### Outras regras novas

- **Ver muitas linhas de uma vez:** páginas com mais de 500 linhas por pedido exigem a permissão de exportar. A opção "Todos" da grade continua funcionando para todos, porque carrega aos poucos.
- **Planilha guardada da auditoria:** baixar a planilha original de uma importação exige a permissão de importar.
- **Incluir × alterar:** nos cadastros (pessoas, contratos, produtos e listas auxiliares), incluir exige a permissão de incluir e alterar exige a de alterar. Antes, uma das duas bastava para as duas operações.
- **Troca de senha:** exige a senha atual (exceto na troca obrigatória do primeiro acesso) e recusa repetir a mesma senha.
- **Tentativas de login:** além do bloqueio da conta (5 erros, 15 minutos), um mesmo endereço de rede que erre 20 vezes em 15 minutos, em contas diferentes, precisa esperar.
- **Visões compartilhadas:** só quem tem a permissão de salvar visão grava visões; os demais continuam usando as visões existentes.

---

## O que muda para a TI (instalação e operação)

### Login próprio do sistema no SQL Server

O sistema deixa de usar o login de instalação no dia a dia. O instalador cria o login **`<banco>_app`** (por exemplo, `sgconexos_app`), com senha aleatória de 40 caracteres e permissão **só no banco do sistema** (`db_owner`), e é ele que vai para o `.env`.

- **Instalação nova:** o login digitado serve só para instalar. Se o DBA preferir criar o banco e o login antes, há um roteiro pronto (manual de instalação, Anexo A, e `criar-login-sgconexos.sql` no kit manual).
- **Atualização com `sa` ou outro login `sysadmin` no `.env`:** o instalador oferece, já marcada, a troca para o login próprio.
- **Atualização com um login que não é `sysadmin`:** é mantido como está.

### Serviço com a conta de menor privilégio

O serviço **SGConexos** passa a rodar como **Serviço Local** (`NT AUTHORITY\LocalService`), e não mais como Sistema Local.

### Pastas e arquivos protegidos

Em toda instalação e atualização:

- **Pasta do sistema:** usuários comuns só leem; só administradores alteram.
- **`.env`:** legível apenas pela conta do serviço, pelo SYSTEM e pelos administradores.
- **Arquivos temporários de planilhas:** ficam numa pasta própria, `tmp\`, dentro da pasta do sistema (`SG_PASTA_TEMP`), e não mais na pasta temporária do Windows.

### Certificado do SQL Server

- **Instalação nova:** o certificado do SQL Server passa a ser **validado**, a menos que se marque "Aceitar o certificado do servidor sem validar".
- **Atualização:** recebe `SQLSERVER_TRUST_CERT=true`, para manter o comportamento de antes.

### Outros endurecimentos

- **Senha inicial do `admin`:** não aparece mais em nenhum lugar do sistema, do instalador ou dos manuais do repositório; existe só como hash. A troca no primeiro acesso continua obrigatória.
- **Planilha-bomba:** o envio de planilha descompacta o arquivo de verdade, contando os bytes, e recusa arquivos que se expandem além do limite (2 GB) ou que foram adulterados.
- **Limites de tamanho de pedido:** 1 MB sem login, 64 MB com login e 200 MB nas rotas de envio de planilha.
- **`/health`:** só informa a versão para chamadas feitas no próprio servidor.
- **Login pela conta da empresa (SSO):**
  - o diretório (tenant) do Entra ID precisa estar no formato GUID, e o sistema confere o diretório de cada usuário;
  - ao trocar o provedor, é preciso redigitar o segredo.
- **E-mail (SMTP):** ao trocar o servidor de destino, é preciso redigitar a senha.
- **Instalador:** o Node.js e o NSSM embutidos são conferidos por SHA-256 na montagem.
- **nginx do kit manual:** deixa de informar a versão nas respostas.
- **Conferência da instalação:** o script `verificar-instalacao.ps1` passa a ir junto com o sistema, na pasta de instalação. Ele avisa quando não é executado como administrador e marca **FALHA**, em vez de OK, quando não consegue ler o `.env` ou as permissões.

### Mudança conhecida de comportamento

Com o login próprio (`db_owner` só no banco), o backup diário continua sendo feito, mas a conferência de cada arquivo de backup (`RESTORE VERIFYONLY`) precisa também do papel `dbcreator`. Sem ele, aparece todo dia o aviso "backup sem conferência" em Administração › Erros. Para eliminar o aviso, o DBA executa:

```sql
ALTER SERVER ROLE dbcreator ADD MEMBER [sgconexos_app];
```

---

## O que acontece com os dados na atualização

- **Migração 052:** acrescenta "Visualizar conexos" à lista de permissões de cada perfil. Pode ser repetida sem efeito.
- **Dados:** nenhum valor gravado é alterado.
- **`.env`:** é mantido. A atualização acrescenta `SG_PASTA_TEMP` e, se faltar, `SQLSERVER_TRUST_CERT=true`. Se o login for trocado pelo próprio, `SQLSERVER_USER` e `SQLSERVER_PASSWORD` mudam.
- **Backup antes de atualizar:** como sempre, o instalador faz um backup do banco antes de aplicar a migração.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.28.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente. Se aparecer a tela do **login próprio do sistema**, deixe a troca marcada.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.28".
6. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.27, valem também as orientações das notas das versões intermediárias, em especial a da 1.4.23 (guardar uma cópia do `.env`) e a da 1.4.22 (logs com mais de 90 dias são apagados). Não é preciso instalar as versões intermediárias: esta as contém.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.28".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK** (troque o caminho se o sistema estiver em outra pasta):

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] Em Serviços do Windows, o serviço **SGConexos** aparece com "Fazer logon como: Serviço Local".
- [ ] Os perfis existentes, em Administração › Perfis, têm marcada a opção **Visualizar conexos**.
- [ ] Um usuário sem a permissão de ver pessoas abre a grade de Conexos sem as colunas de CPF e CNPJ.
- [ ] Uma importação de planilha e uma exportação grande funcionam como antes.

---

## Verificação feita antes da entrega

- **Ataques simulados contra o sistema compilado:** 27 verificações, com três tipos de usuário (sem permissão, só de consulta e administrador), cobrindo cada achado da auditoria. Todas foram barradas pelo servidor.
- **Telas com perfis restritos:** com o navegador de verdade, nenhuma das 75 colunas exibidas a um perfil sem a permissão de pessoas era de CPF ou CNPJ.
- **Planilha-bomba:** recusada. As planilhas reais de 51 MB e 70 MB passaram pela nova conferência em cerca de 1 segundo.
- **Pacote enviado ao navegador:** conferido em todo build. Não contém código de servidor, senhas, hashes nem nomes de segredos.
- **Testes automatizados:** aprovados (234), assim como as verificações de autorização, variáveis de ambiente, versão e pacote.
- **Homologação:** a versão foi instalada sobre a 1.4.21 no ambiente de homologação do cliente. Foram conferidos:
  - serviço como Serviço Local;
  - permissões da pasta e do `.env`;
  - cookie de sessão protegido;
  - importação e exportação grande.
- **Instalador:** testado pelo responsável pelo sistema.
