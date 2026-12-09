# Versão 1.4.38

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.38 |
| Data | 8 de dezembro de 2026 |
| Substitui | 1.4.37 |
| Instalador | sgconexos-setup-1.4.38.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão completa a troca de login de usuário, que chegou na 1.4.37. Ela fecha dois efeitos da troca sobre rotinas que guardam a pessoa pelo login: a importação em andamento e as visões do sistema. A grade de Conexos, os cálculos, a importação, a conferência e o instalador são os mesmos da 1.4.37.

---

## O que muda

### O login não muda enquanto a pessoa tem uma importação em andamento

A importação guarda quem enviou a planilha pelo login. Só essa pessoa pode aplicar, retomar, renovar ou cancelar a carga.

**Como era (1.4.37).** O login podia ser trocado com uma carga da pessoa ainda pendente. Depois da troca, a carga ficava sem dono: ao tentar aplicá-la ou cancelá-la, a pessoa recebia "Esta carga foi enviada por outro usuário".

**Como fica.** A troca de login é recusada enquanto a pessoa tiver uma carga em qualquer situação diferente de aplicada. Isso vale para carga sendo lida, pronta para aplicar, com erro de leitura, sendo aplicada, com erro na aplicação, sendo cancelada ou sendo desfeita. A tela mostra o motivo e o nome do arquivo:

> O login não pode ser alterado agora: "fulano" tem uma importação em andamento (planilha.xlsx). Peça para a pessoa aplicar ou cancelar a carga na tela de Conexos e tente de novo.

- A recusa vale também para o botão **Gerar nova senha e reenviar**, que grava o login junto.
- Nada é gravado quando a troca é recusada, nem as outras alterações do formulário. Depois que a carga for aplicada ou cancelada, basta salvar de novo.
- A carga não passa para o login novo de propósito: o login de quem a enviou é o autor gravado na Auditoria quando ela é aplicada.
- As cargas já aplicadas continuam com o login antigo. Elas são registro de quem fez.

### As visões do sistema criadas pela pessoa acompanham o login novo

Quem pode alterar uma visão do sistema é quem a criou, conferido pelo login, ou um administrador. A tela também mostra o nome de quem criou a partir desse login.

**Como era (1.4.37).** Depois da troca de login, quem tinha criado uma visão do sistema e não era administrador deixava de poder alterá-la. O nome de quem criou também sumia da lista de visões.

**Como fica.** As visões do sistema criadas pela pessoa passam para o login novo, junto com as preferências de tela, que já acompanhavam desde a 1.4.37. O registro de quem alterou a visão por último continua com o login da época.

### Texto da confirmação

A confirmação da troca de login passa a dizer que as visões do sistema acompanham o login novo, e que a troca é recusada com uma importação em andamento.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (`.env`) é mantida como está.
- As trocas de login feitas na 1.4.37 não são revistas. Se alguém trocou o login de uma pessoa que tinha criado visões do sistema, o campo "criado por" dessas visões continua com o login antigo. Um administrador continua podendo alterá-las.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.38.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. **Feche o console de Serviços do Windows** (`services.msc`), se estiver aberto.
4. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
6. Com dois servidores, atualize os dois na mesma janela, antes de liberar o acesso.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.38".
8. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.37, leia também as notas da 1.4.37: as mudanças e a migração 060 dela entram nesta atualização. Não é preciso instalar as versões intermediárias: esta contém todas.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.38".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK** (troque o caminho se o sistema estiver em outra pasta):

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] O sistema abre e o login funciona.
- [ ] Os itens de conferência da 1.4.37, se ela não foi instalada antes: entrada pela conta da empresa sem "Trocar senha", inclusão sem senha com o SSO ligado, troca de login e exclusão de usuário de teste.
- [ ] Com um usuário de teste que tenha uma carga enviada e não aplicada, a troca de login dele é recusada com o nome do arquivo. Depois de cancelar a carga, a troca funciona.
- [ ] A grade de Conexos abre, filtra, edita, importa e exporta como antes.

---

## Limitações conhecidas

- As limitações da 1.4.37 continuam valendo: o login de quem entra pela conta da empresa tem de ser igual ao usuário dessa conta, e o botão "Gerar nova senha e reenviar" continua disponível com o SSO ligado.
- A entrada pela conta da empresa desliga "Trocar senha no próximo acesso" sempre, como pedido na 1.4.37. Se o administrador definiu uma senha para a pessoa e ela depois entrou pela conta da empresa, essa senha deixa de exigir troca. Isso só importa se o login pela conta da empresa for desligado depois. Com ele ligado, a senha local é recusada para todos, menos o `admin`.
- A recusa por importação em andamento olha só as cargas de Conexos. As conferências e as exportações não bloqueiam a troca: as exportações são ligadas ao cadastro, não ao login, e a conferência guarda o login só como registro de quem fez.

---

## Verificação feita antes da entrega

- Os 571 testes automatizados foram aprovados.
- Verificação de tipos, lint, build e as checagens do pacote da tela, das variáveis de ambiente, da versão e da autorização dos server functions foram aprovados.
- **Usuários** (`scripts/verificar-usuarios-e2e.ts`, 26 verificações, todas aprovadas, 3 delas novas), pelo servidor e pela tela, no navegador:
  - com uma carga pronta para aplicar, a troca de login é recusada, com o nome do arquivo, e nada muda;
  - com a carga aplicada, a troca grava;
  - a visão do sistema criada pela pessoa passa para o login novo, e a carga aplicada guarda o login antigo;
  - os demais casos da 1.4.37 continuam aprovados.
- Os roteiros de Administração (`scripts/verificar-admin-e2e.ts`) e de login (`scripts/verificar-login-e2e.ts`) foram aprovados.
- **A entrada por um provedor real (Entra ID ou ADFS) continua sem ser exercitada**, como na 1.4.37. A homologação é o teste.
- A atualização não foi exercitada num servidor real antes da entrega.
