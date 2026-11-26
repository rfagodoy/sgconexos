# Versão 1.4.30

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.30 |
| Data | 26 de novembro de 2026 |
| Substitui | 1.4.29 |
| Instalador | sgconexos-setup-1.4.30.exe |
| Migração de banco | Sim (053): cria o histórico de alterações e a permissão "Consultar histórico", concedida só ao perfil Administrador. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão responde ao teste do analista do cliente de 26/11/2026, em que uma moeda foi renomeada ("Euro" para "Euro123") por chamada direta ao servidor. O sistema passa a registrar **quem alterou cada cadastro, quando, e o valor antes e depois**, e a recusar gravações vindas de outro site.

---

## O teste do analista

Repetimos a chamada do analista contra a mesma versão instalada na homologação:

| Chamada | Resposta do servidor |
|---|---|
| Sem sessão (sem cookie) | Recusada (401) |
| Com um cookie inventado | Recusada (401) |
| Usuário sem a permissão "Alterar moedas" | Recusada (403) |
| Usuário com a permissão "Alterar moedas" | Aceita |

A troca foi feita com um usuário que tem a permissão de alterar moedas, usando a sessão dele. O cookie de sessão é o token de autenticação, e o servidor o confere em toda chamada. Um usuário que pode alterar um cadastro pela tela pode fazer a mesma alteração por uma chamada direta, em qualquer sistema web: a tela é só uma das formas de falar com o servidor. A proteção está em o servidor conferir a permissão de cada operação, e isso funcionou.

O que faltava era o **rastro**: até a 1.4.29, os cadastros guardavam só a data da última alteração, e não havia como saber quem trocou "Euro" por "Euro123". É isso que esta versão resolve.

---

## O que muda

### Histórico de alterações dos cadastros

**Como fica.**

- Toda inclusão, alteração e exclusão grava uma linha com o **usuário**, a **data e hora**, o **registro** e cada **campo que mudou, com o valor antes e o valor depois**.
- Vale para todos os cadastros:
  - as tabelas auxiliares (moedas, países, funções, índices, orçamento, tipos de obra, tipos de solicitação, situações de pagamento, origens de despesa);
  - pessoas, contratos (com as partes) e produtos (com elenco, licenciamentos e reexibições);
  - usuários (inclusive inativação com o motivo, desbloqueio e troca de senha), perfis de acesso e as configurações de e-mail e de login pela conta Microsoft.
- Também vale para as alterações feitas pela **grade de conexos** (edição de dados da pessoa, troca de parte, tipo de contrato) e pela **importação de planilha** (cadastros criados ou alterados pela carga, e o desfazer da carga), cada uma marcada com a origem.
- A alteração e o registro no histórico são gravados **juntos**: se um falhar, o outro também não acontece. Não existe alteração feita pela tela sem rastro. Na importação, o histórico é gravado logo depois de cada bloco de linhas.
- Salvar um cadastro sem mudar nada não gera linha.
- **Senhas e segredos nunca entram no histórico**, nem cifrados: aparece só "(sigiloso)", e só quando mudaram.
- Numa lista grande (o elenco de um produto chega a milhares de pessoas), o histórico guarda só os itens que **saíram** e os que **entraram**, e não a lista inteira.

**Guardado para sempre, sem poder ser apagado.** Nenhuma rotina apaga o histórico. Além disso, o próprio banco de dados recusa alterar ou apagar uma linha dele, venha o pedido do sistema ou de uma chamada direta.

**Onde consultar.** Em **Administração › Histórico**, com filtros por período, ação, cadastro e uma busca por registro, usuário ou valor. Cada linha abre a lista de campos com o antes e o depois. Campos que apontam para outro cadastro (tipo de obra, moeda, perfil) aparecem pelo nome.

**Quem consulta.** Quem tem a nova permissão **"Consultar histórico"** (Administração). A atualização a concede **só ao perfil Administrador**; para outros perfis, o administrador a liga em Administração › Perfis. CPF, CNPJ e número de identificação aparecem ocultos para quem não pode ver o cadastro de pessoas, como na grade.

### Desfazer e zerar a carga

Três falhas antigas, encontradas ao montar o histórico, foram corrigidas:

- **O desfazer volta os dados que a carga escreveu em pessoas que já existiam.** A carga completa o cadastro de uma pessoa já existente com o que vem na planilha (e-mail, telefones, documento, nome). Até a 1.4.29, o desfazer apagava o que a carga criou, mas deixava essas pessoas com os dados da carga. Agora eles voltam ao valor de antes, pela mesma regra dos conexos: o campo volta mesmo que alguém o tenha editado pela tela depois da carga, e o histórico mostra o valor que foi sobrescrito.
- **O desfazer apaga os tipos de solicitação, as situações de pagamento e as origens de despesa que a carga criou.** Antes, eles ficavam para trás. Um cadastro auxiliar que a carga criou e que outro registro passou a usar depois (outra carga, uma edição pela tela) **fica**, para o desfazer não parar no meio.
- **Zerar dados da carga** (Administração › Importação) grava no histórico uma exclusão para cada pessoa, contrato e produto apagado, com o usuário que zerou. Na base de produção são cerca de 14 mil linhas, uns 17 MB.

### Gravações vindas de outro site são recusadas

O cookie de sessão já impedia que outro site usasse a sessão de quem está logado (proteção contra CSRF). Agora há uma segunda barreira: uma gravação que o navegador indica ter vindo de outro site é recusada antes de chegar a qualquer função, e a tentativa fica no registro do servidor. Era um item informativo da auditoria de 24/11.

Essa conferência não impede um usuário autenticado de chamar o servidor por fora da tela com a própria sessão, como fez o analista. Nenhum sistema web impede isso. O que vale é o servidor conferir a permissão, e o histórico registrar.

---

## O que acontece com os dados na atualização

- A migração 053 cria a tabela do histórico e a permissão nova, e a concede ao perfil Administrador. Nenhum dado existente é alterado.
- O histórico começa vazio: o que foi alterado antes da atualização não tem rastro.
- A configuração da instalação (`.env`) é mantida como está.
- **Espaço:** cada alteração ocupa poucos KB. Uma carga inicial completa (como a de produção, com cerca de 14 mil pessoas, contratos e produtos) registra a inclusão de cada cadastro, da ordem de 10 MB de uma vez. As cargas seguintes registram só o que mudou.
- **Tempo de importação:** numa carga inicial completa, o histórico acrescenta menos de 20 segundos, medidos no banco de teste. Numa carga de atualização, não houve diferença mensurável.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.30.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente. O instalador faz backup do banco antes de aplicar a migração.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.30".
6. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.28, leia também as notas da 1.4.28: ela tem migração de banco, muda o login do SQL Server e a conta do serviço. Não é preciso instalar as versões intermediárias: esta contém todas.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.30".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK** (troque o caminho se o sistema estiver em outra pasta):

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] Com o usuário administrador, a aba **Administração › Histórico** aparece.
- [ ] Altere o nome de uma moeda e volte ao nome original. As duas alterações aparecem no histórico, com o seu usuário e o antes e o depois.
- [ ] Com um usuário que não seja administrador, a aba Histórico **não** aparece.
- [ ] A grade de Conexos abre, filtra, edita, importa e exporta como antes.

---

## Limitações conhecidas

- **Conexos:** o histórico cobre os cadastros. As alterações nos conexos continuam com o rastro que já tinham: a auditoria de cada carga e o desfazer.
- **Elenco na importação:** quando a carga cria um produto, ou o desfazer o apaga, o histórico registra **quantas** pessoas o elenco tem, e não a lista. Uma carga inicial traz centenas de milhares de linhas de elenco, e a planilha de cada carga já fica guardada na auditoria. Pela tela do produto, o histórico mostra as pessoas que entraram e saíram.
- **Fotos do elenco:** o histórico registra quantas fotos cada pessoa do elenco tem, não a imagem. Trocar uma foto por outra, sem mudar a quantidade, não aparece.
- **Licenciamentos e reexibições na importação de atualização** aparecem com o nome técnico do campo (por exemplo, `licenciamento.ordem`), e não no formato da tela do produto.
- **Origem "tela" ou "grade":** as alterações de produto, contrato e pessoa que tanto a tela do cadastro quanto a grade fazem aparecem como "Tela do cadastro". As alterações próprias da grade (troca de parte, tipo de contrato, dados da pessoa) aparecem como "Grade de conexos".
---

## Verificação feita antes da entrega

- **Testes automatizados:** tipos, padrão de código e os **253** testes automatizados aprovados (19 novos, do histórico e da conferência de origem), além das verificações de autorização (155 funções do servidor), variáveis de ambiente, versão e pacote da tela.
- **Histórico, com o sistema compilado e o banco de teste:** cada cadastro foi incluído, alterado e excluído pelas funções reais do servidor, e cada operação gerou a linha esperada.
  - A troca "Euro" → "Euro123" e a volta aparecem com usuário, antes e depois.
  - A busca por senhas, segredos e hashes em todo o histórico não encontrou nada.
  - O banco recusou alterar e apagar linhas do histórico.
- **Importação:** cargas novas e o desfazer gravaram as inclusões e as exclusões correspondentes. A carga real de 167.912 conexos levou o mesmo tempo antes e depois da mudança.
- **Desfazer:** numa carga de teste, o e-mail que a carga escreveu numa pessoa existente voltou ao valor anterior; os tipos de solicitação e a situação de pagamento criados saíram, menos o que um conexo de fora da carga passou a usar.
- **Zerar dados da carga**, numa cópia do banco de teste com a carga completa: as verificações de sempre passaram, e o histórico recebeu 6.204 exclusões de pessoas, 7.791 de contratos e 109 de produtos.
- **Telas, com o navegador de verdade:** todas as telas abrem; abas de trabalho; login; autorização; exportação grande no servidor; a aba Histórico com filtros, busca e detalhe, e escondida para quem não tem a permissão.
- **Não verificado:** a atualização num servidor real. Ela deve ser feita primeiro na homologação.
