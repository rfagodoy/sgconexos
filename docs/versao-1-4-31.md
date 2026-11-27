# Versão 1.4.31

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.31 |
| Data | 27 de novembro de 2026 |
| Substitui | 1.4.30 |
| Instalador | sgconexos-setup-1.4.31.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão faz o **servidor aplicar as mesmas regras das telas a toda gravação**, venha ela da tela ou de uma chamada direta. Ela responde ao teste do analista de 26/11/2026, que chamou as funções do servidor com acesso total de administrador e dados que a tela nunca envia. Também corrige a geração de conexos a partir do produto, que estava quebrada desde a 1.4.13, e traz as correções de um teste de invasão feito no ambiente local.

O resultado da prova por chamada direta está no relatório **Prova da versão 1.4.31**, publicado junto com esta versão.

---

## O que muda

### O servidor confere as regras das telas

Até a 1.4.30, várias regras moravam só na tela: o servidor conferia a permissão, mas aceitava qualquer valor. Uma chamada direta podia, por exemplo, trocar o participante de um conexo por uma coluna que não existe na grade, gravar 5000% num contrato ou um nome de moeda maior do que a tela permite.

**Como fica.**

- **Pessoas, contratos, produtos e cadastros auxiliares:** o servidor usa as mesmas regras do formulário (obrigatórios, tamanhos, formatos, opções, faixas de valor) e recusa com a mesma mensagem que a tela mostraria.
- **Grade de conexos:** cada gravação só aceita as colunas que a grade mostra e edita. A regra do formulário vale na grade: o que o formulário recusa, a grade também recusa, e a célula mostra o motivo.
- **Só o que mudou é conferido.** Os dados antigos que não seguem as regras de hoje continuam editáveis. Por exemplo: na base de teste, todos os 7.791 contratos estão sem vigência, e 72 mil linhas de elenco têm uma pessoa que não é parte do contrato. Esses registros abrem e salvam normalmente. A regra só vale para o campo que o usuário alterou.
- **Cadastros inativos:** não podem ser escolhidos para um vínculo **novo** (por exemplo, pôr uma moeda inativa num conexo, ou uma pessoa inativa na troca de participante ou no rateio). O que já estava gravado continua como está.
- **Desfazer (Ctrl+Z) na grade:** pode devolver o valor que a edição sobrescreveu, mesmo que ele seja de um cadastro inativo ou de uma regra antiga. Tipo, tamanho e campos continuam conferidos.
- **Duplicar, estornar e auditoria:** passam a ser montados pelo servidor, que recebe só os identificadores. Antes, a tela montava a linha inteira e o servidor gravava o que recebesse.
- **Geração de conexos a partir do produto:** também é montada pelo servidor, a partir do elenco, dos licenciamentos e das reexibições que estão gravados.
- **Exclusão de cadastro em uso:** a mensagem diz onde ele está sendo usado, por exemplo "em uso por 12 conexos e 3 contratos". O aviso de sucesso só aparece depois que o servidor confirmou a exclusão.
- **Salvar um produto** recalcula os conexos dele quando a mudança afeta os valores. Antes, eles ficavam com o valor anterior até outra edição.

### Administração

- **Perfil de sistema** (Administrador): não pode ser alterado nem excluído, nem por chamada direta.
- **Último administrador:** nenhuma alteração pode deixar o sistema sem um usuário ativo com acesso à Administração. Isso vale também quando o login pela conta Microsoft troca o perfil pelo grupo do AD.
- **O próprio acesso:** ninguém inativa o próprio usuário nem tira o acesso à Administração do perfil que usa.
- **Só concede o que tem:** um administrador só concede permissões que ele mesmo tem. Ele não amplia o próprio perfil, não dá a um usuário um perfil com permissões que ele não tem, e não altera, desbloqueia nem gera senha para um usuário mais poderoso que ele. Perfis em uso com permissões que ele não tem também ficam fora do alcance dele, assim como os mapeamentos de grupo do login Microsoft que apontam para esses perfis.
- **E-mail de boas-vindas e "Gerar nova senha e reenviar":** o servidor gera a senha, grava e envia ao e-mail **do cadastro**. A tela não escolhe mais o destinatário nem o texto. A senha exige troca no primeiro acesso.
- **Login novo ou alterado:** só letras sem acento, números e `. _ - @`, sem espaços. Os logins que já existem continuam valendo.
- **Servidor de e-mail:** a porta precisa ser de servidor de e-mail (25, 465, 587 ou 2525). A porta que já está gravada continua valendo para o mesmo servidor.

### Planilhas e envios

- **Planilhas enviadas** (importação e Conferência com o SharePoint): arquivos com a estrutura interna adulterada são recusados no envio, e a leitura tem limite de tamanho. Isso impede que um arquivo montado para isso ocupe toda a memória do servidor.
- **Envios grandes** (mais de 1 MB) só são aceitos com uma sessão válida, conferida antes de ler o arquivo. Com a sessão vencida, a mensagem diz isso, e não mais que o arquivo é grande demais.
- **Fotos do elenco:** só PNG, JPEG, WebP ou GIF. A tela avisa ao escolher o arquivo. As fotos já gravadas continuam.

### Entrada do servidor

- Gravações vindas de outro site são recusadas também nas rotas de envio de planilha (a 1.4.30 cobria as demais).
- Uma função do servidor chamada sem sessão é recusada antes de qualquer conferência dos dados. Antes, a resposta listava os campos que a função esperava.
- Endereço de função que não existe responde "não encontrado" e não gera mais linha em Administração › Erros.
- Um erro inesperado sai com o código HTTP 500. Antes saía 200, e o proxy e o log viam sucesso. A tela mostra a mesma mensagem de antes.

### Funções removidas

Dez funções do servidor que nenhuma tela usava foram removidas: `bulkInsertPessoas`, `bulkInsertContratos`, `bulkInsertProdutos`, `bulkInsertConexos`, `bulkInsertAudit`, `updateLicenciamentoFields`, `upsertConexoAudit`, `upsertConexo`, `upsertConexosBatch` e `reserveConexoIds`. Elas gravavam em lote sem as regras das telas.

---

## Correções

- **Gerar conexos a partir do produto** falhava sempre, desde a 1.4.13, por causa de um nome reservado do SQL Server numa consulta. Na homologação, o botão está quebrado desde 05/11.
- **Ativar um rascunho** com elenco, licenciamentos ou reexibições já salvos era recusado.
- **Contrato de serviços artísticos antigo** sem percentual preenchido era recusado ao salvar pelo formulário.
- **Ctrl+Z no orçamento** apagava o valor em vez de voltar o anterior.
- **Botão de reexibição** salvava o produto duas vezes.
- **Visão salva:** salvar uma visão depois de tirar um filtro era recusado.
- **Colunas criadas pelo usuário:** a edição em lote gravava todas as colunas do usuário de uma vez, e podia sobrescrever o que outra pessoa alterou ao mesmo tempo. Agora grava só as que mudaram.
- **Transações:** quando desfazer uma transação falhava, ela podia ficar aberta e prender outras gravações, e o erro mostrado era o da falha ao desfazer, não o original. As duas coisas foram corrigidas.

---

## O que acontece com os dados na atualização

- Não há migração de banco. Nenhum dado existente é alterado.
- A configuração da instalação (`.env`) é mantida como está.
- Os registros antigos que não seguem as regras novas continuam como estão e continuam editáveis. A regra só vale para o campo alterado.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.31.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente. O instalador faz backup do banco antes de aplicar as atualizações.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.31".
6. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.28, leia também as notas da 1.4.28: ela tem migração de banco, muda o login do SQL Server e a conta do serviço. Não é preciso instalar as versões intermediárias: esta contém todas.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.31".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK** (troque o caminho se o sistema estiver em outra pasta):

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] Num produto com elenco, **Gerar conexos** cria os conexos sem erro.
- [ ] Na grade, edite uma célula, desfaça com Ctrl+Z e confira que o valor anterior voltou.
- [ ] Na grade, digite um valor que o formulário recusa (por exemplo, uma data inválida). A célula mostra o motivo e o valor não é gravado.
- [ ] Edite e salve um contrato e um produto antigos sem mudar nada. Os dois salvam.
- [ ] Importe uma planilha de teste e rode uma Conferência com o SharePoint. As duas funcionam como antes.
- [ ] Em Administração › Perfis, o perfil Administrador aparece só para leitura.

---

## Limitações conhecidas

- **Desfazer na grade:** como a tela informa o valor anterior, quem tem permissão de editar conexos poderia usar uma chamada direta para gravar um valor de um cadastro inativo como se fosse um desfazer. Tipo, tamanho e campos continuam conferidos. As edições de célula na grade não entram no histórico de alterações, então esse uso não deixaria rastro próprio.
- **Planilhas ZIP64:** planilhas nesse formato são recusadas. O Excel não gera esse formato.
- **Logins com `+` ou apóstrofo** não podem ser criados pela tela. Os que já existem continuam valendo.
- **Chamada malformada:** uma chamada anônima com o corpo em formato inválido recebe erro 500 do próprio framework e gera uma linha no log do serviço. Nada é gravado no banco nem em Administração › Erros.
- **Administrador com permissões a mais:** quem tem acesso à Administração pode fazer por chamada direta tudo o que pode fazer pela tela. O histórico de alterações (1.4.30) registra quem fez, quando, e o antes e o depois.

---

## Verificação feita antes da entrega

- **Testes automatizados:** tipos, padrão de código e os **424** testes automatizados aprovados, além das verificações de autorização (147 funções do servidor) e do pacote da tela.
- **Prova por chamada direta** (`scripts/provar-validacao-servidor.ts`): com um usuário Administrador completo logado, 13 chamadas com dados que a tela não envia foram recusadas, e em todas o banco continuou igual. As 10 funções removidas não respondem.
- **Entrada do servidor** (`scripts/verificar-borda-servidor-e2e.ts`, com o sistema compilado): envio grande sem sessão (413), com sessão vencida (401), vindo de outro site (403) e com sessão válida (aceito); função inexistente (404); função protegida sem sessão (401); login sem sessão (funciona).
- **Teste de invasão no ambiente local**, do ponto de vista de um usuário mal-intencionado: nenhuma falha alta, 5 médias e 3 baixas, todas corrigidas. Um revisor independente leu as correções e apontou mais 8 pontos, também corrigidos.
- **Telas, com o navegador de verdade:** administração, autorização, permissões online, login, grade, rateio com herdeiros, troca de participante, mensagens de erro, erros de rotas e Conferência com o SharePoint.
- **Dados antigos:** levantamento na base de teste de quantos registros não seguem as regras novas, e confirmação de que eles abrem e salvam sem mudança.
- **Não verificado:** a atualização num servidor real, o envio de e-mail por um servidor SMTP real e o login pela conta Microsoft. A atualização deve ser feita primeiro na homologação.
