# Versão 1.4.37

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.37 |
| Data | 8 de dezembro de 2026 |
| Substitui | 1.4.36 |
| Instalador | sgconexos-setup-1.4.37.exe |
| Migração de banco | Sim (060). Aplicada sozinha na primeira subida do serviço. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige a troca de senha que o sistema pedia a quem entra pela conta da empresa. Também ajusta o cadastro de usuários para o login pela conta da empresa, permite alterar o login de um usuário e permite excluir um usuário que nunca foi utilizado. A grade de Conexos, os cálculos, a importação e o instalador são os mesmos da 1.4.36.

---

## O que muda

### Quem entra pela conta da empresa não precisa mais trocar a senha

**Como era.** O usuário cadastrado em Administração › Usuários nasce com a troca de senha obrigatória. Quando ele entrava pela conta da empresa (Entra ID ou ADFS), o sistema gravava a entrada, mas mantinha a exigência. A pessoa autenticava no provedor e caía na tela "Trocar senha". Até inventar uma senha local, que não serve para nada com o login da empresa ligado, o sistema recusava todo o resto.

**Como fica.** A entrada pela conta da empresa desliga a troca obrigatória da senha local. A pessoa autenticou no provedor e entra direto no sistema.

- Quem já está nessa situação é liberado na próxima entrada pela conta da empresa. Não é preciso fazer nada no cadastro.
- A mudança entra no histórico de alterações do usuário como feita pelo sistema, origem "sso", no campo "Trocar senha no próximo acesso".
- O login com usuário e senha continua igual. Uma senha definida pelo administrador continua exigindo a troca no próximo acesso.

### Cadastro de usuário com o login pela conta da empresa ligado

**Como era.** Ao criar um usuário, o sistema gerava uma senha e enviava o e-mail de boas-vindas com ela, mesmo com o login pela conta da empresa ligado. Essa senha não servia: com o login da empresa ligado, o sistema recusa a senha local de todos, menos do `admin`. A tela também mostrava "Integração com Active Directory em planejamento", um texto de antes da integração existir.

**Como fica.** Com o login pela conta da empresa ligado (Administração › Configurações):

- O botão passa a ser **Criar usuário**, e o sistema não gera senha nem envia o e-mail de boas-vindas.
- No lugar do aviso de senha enviada, a tela avisa que a entrada é pela conta da empresa e que o login precisa ser o usuário dessa conta.
- Ao criar, a tela confirma: "Usuário criado! A entrada é pela conta da empresa. Nenhuma senha foi enviada."

Com o login pela conta da empresa desligado, a inclusão continua como antes: senha gerada e enviada por e-mail.

O texto "Integração com Active Directory em planejamento" saiu da tela nos dois casos.

### Alterar o login de um usuário

O campo **Login de rede** passa a ser editável no cadastro de um usuário existente. O servidor já aceitava a troca; só a tela a impedia.

- O login novo segue as mesmas regras da inclusão. Se já for de outro usuário, a gravação é recusada com a mensagem "Login "…" já está em uso.".
- Ao salvar com o login trocado, o sistema pede confirmação antes de gravar. A confirmação mostra o login antigo e o novo. Com o login pela conta da empresa ligado, ela também avisa que o login novo precisa ser igual ao usuário dessa conta, senão a pessoa não consegue entrar.
- A confirmação também aparece no botão **Gerar nova senha e reenviar**, que grava os dados do formulário junto com a senha.
- A pessoa passa a entrar com o login novo. Se estiver no sistema, precisa entrar de novo. Isso não vale para o administrador que troca o próprio login: a sessão dele continua.
- As preferências de tela da pessoa, como colunas, larguras e visões pessoais, acompanham o login novo.
- A Auditoria, as importações, as conferências e o histórico continuam mostrando o login antigo nos registros já feitos: eles registram quem fez na época.
- A troca entra no histórico de alterações do usuário, com o login antes e depois e quem alterou.

### Excluir um usuário que nunca foi utilizado

Desde a 1.2.2 o usuário não podia ser excluído, só inativado com motivo. Isso continua valendo para quem já usou o sistema. A exclusão volta só para o cadastro feito por engano, como um login digitado errado ou uma pessoa que não chegou a entrar.

- O botão **Excluir usuário** fica dentro do cadastro do usuário, abaixo de "Gerar nova senha e reenviar". A lista de usuários continua sem botão de excluir.
- O sistema pede confirmação antes de excluir.
- O servidor só exclui se o usuário **nunca entrou no sistema** e **nenhum registro aponta para ele**. São conferidos, entre outros: sessão, preferências de tela, alterações feitas no histórico, Auditoria, importações, exclusões e trocas de participante em conexos, conferências, exportações, regras de troca de participante, visões do sistema, colunas de usuário e inativações ou desbloqueios feitos por ele.
- Se o usuário já foi utilizado, a exclusão é recusada e a tela mostra o motivo. Por exemplo: "Este usuário já foi utilizado e não pode ser excluído: já entrou no sistema. Para tirar o acesso, inative o usuário — o cadastro e o histórico dele ficam."
- O administrador não exclui o próprio usuário, nem o `admin`, que é a entrada de emergência. As regras de sempre continuam: ninguém altera um usuário com mais permissões que as suas, e o último administrador ativo não some.
- A exclusão entra no histórico de alterações como "exclusão", com os dados do cadastro e quem excluiu.

---

## O que acontece com os dados na atualização

- A migração 060 cria em `managed_users` a coluna `ultimo_login_em`, com a data da última entrada, por senha ou pela conta da empresa. A partir desta versão, toda entrada grava essa data.
- O banco não guardava quem já tinha entrado, porque as sessões vencidas são apagadas. Para os usuários que já existem, a migração marca como **já utilizado** quem tem qualquer sinal de uso: sessão aberta, entrada pela conta da empresa, senha inicial já trocada, preferência de tela gravada ou alteração registrada no histórico. Ela grava a data da última alteração do cadastro.
- O critério é conservador de propósito. Na dúvida, o usuário fica como já utilizado, e o pior efeito é a exclusão ser recusada; nesse caso, inative-o. O contrário apagaria o cadastro de quem usa o sistema.
- Nenhum outro valor gravado é alterado. A configuração da instalação (`.env`) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.37.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. **Feche o console de Serviços do Windows** (`services.msc`), se estiver aberto.
4. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
6. Com dois servidores, atualize os dois antes de liberar o acesso, como descrito nas notas da 1.4.36.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.37".
8. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.36, leia também as notas das versões intermediárias: as mudanças e as migrações delas entram nesta atualização. Não é preciso instalar as versões intermediárias: esta contém todas.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.37".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK** (troque o caminho se o sistema estiver em outra pasta):

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] O sistema abre e o login funciona.
- [ ] Com o login pela conta da empresa ligado: um usuário cadastrado e que ainda não entrou entra pela conta da empresa e vai direto para o sistema, sem a tela "Trocar senha".
- [ ] Com o login pela conta da empresa ligado: em Administração › Usuários › Novo usuário, o botão é "Criar usuário" e nenhum e-mail com senha é enviado.
- [ ] O texto "Integração com Active Directory em planejamento" não aparece mais no cadastro.
- [ ] Alterar o login de um usuário de teste pede confirmação e grava. Um login já usado por outro usuário é recusado.
- [ ] Excluir um usuário que já entrou no sistema é recusado com o motivo. Excluir um usuário de teste recém-criado, que nunca entrou, funciona depois da confirmação.
- [ ] A grade de Conexos abre, filtra, edita, importa e exporta como antes.

---

## Limitações conhecidas

- O login de quem entra pela conta da empresa tem de ser igual ao usuário dessa conta (no Entra ID, o `preferred_username`, normalmente o e-mail). Alterar o login para outro valor impede a pessoa de entrar. A confirmação avisa, mas não confere o valor no provedor.
- Com o login pela conta da empresa ligado, o botão **Gerar nova senha e reenviar** continua disponível no cadastro de um usuário existente. A senha gerada só serve se o login pela conta da empresa for desligado depois. A exceção é o `admin`, que entra com senha sempre.
- A inclusão com o login pela conta da empresa ligado não envia e-mail nenhum. Avisar a pessoa de que ela já tem acesso fica com o administrador.
- Para usuários que existiam antes desta versão, "já utilizado" vem do critério da migração 060, descrito acima. Um usuário que entrou antes, trocou de senha pelo administrador e nunca mais deixou rastro pode aparecer como nunca utilizado. Na prática, quem entrou deixa algum rastro, como preferências de tela ou o histórico.

---

## Verificação feita antes da entrega

- Os 571 testes automatizados foram aprovados, incluindo os novos da regra de "usuário nunca utilizado". Um deles confere que cada tabela e coluna consultada existe no esquema do banco.
- Verificação de tipos, lint, build e as checagens do pacote da tela, das variáveis de ambiente, da versão e da autorização dos server functions foram aprovados.
- **Login pela conta da empresa** (`scripts/verificar-login-e2e.ts`, 9 verificações, todas aprovadas): o provedor de verdade não existe no ambiente de teste. O teste executa o mesmo comando que a entrada pelo provedor grava no banco e abre o sistema com a sessão dessa pessoa no navegador. Antes do comando, o cadastro novo vai para "Trocar senha", o que prova que o teste enxerga o defeito. Depois, a pessoa entra direto.
- **Usuários** (`scripts/verificar-usuarios-e2e.ts`, novo, 23 verificações, todas aprovadas), pelo servidor e pela tela, no navegador:
  - toda entrada grava o último acesso;
  - o login de outro usuário é recusado; a troca grava, leva as preferências e entra no histórico com o autor;
  - a tela pede confirmação, e cancelar não grava;
  - o usuário nunca utilizado é excluído e a exclusão entra no histórico;
  - quem já entrou, ou tem um registro vinculado, não é excluído, e a tela mostra o motivo;
  - ninguém exclui a si mesmo;
  - com o login pela conta da empresa ligado, a inclusão não mostra o aviso de senha, o botão é "Criar usuário" e nenhuma senha é gerada depois da inclusão;
  - com ele desligado, a inclusão continua como antes;
  - o texto sobre o Active Directory saiu.
- O roteiro de Administração (`scripts/verificar-admin-e2e.ts`) foi aprovado. A verificação de que a exclusão antiga, sem condição, continua sem existir foi mantida.
- A migração 060 foi aplicada no banco de desenvolvimento.
- **A entrada por um provedor real (Entra ID ou ADFS) não foi exercitada**, porque não há provedor no ambiente de teste. A homologação é o teste: no QAS ou no PRD, entre com um usuário recém-cadastrado pela conta da empresa.
- A atualização não foi exercitada num servidor real antes da entrega.
