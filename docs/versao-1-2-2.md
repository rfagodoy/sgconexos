# Versão 1.2.2

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.2.2 |
| Data | 17 de outubro de 2026 |
| Substitui | 1.2.1 |
| Instalador | sgconexos-setup-1.2.2.exe |
| Migração de banco | Sim: 033 (alerta e erro no registro), 034 (pedido de recálculo) e 035 (histórico de inativação e reativação de usuários). As três são instantâneas. O instalador faz o backup do banco antes. |
| Recálculo depois da atualização | Sim, automático: no primeiro acesso, o sistema recalcula as colunas calculadas de todos os conexos, em segundo plano. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz a **planilha de correção da Conferência com o SharePoint**: os conexos divergentes no layout da importação, já com o valor do SharePoint, para conferir e importar de volta. Também corrige o **aviso falso do backup diário**, separa em Administração › Erros o que é **erro** do que é **alerta**, e faz as **colunas calculadas acompanharem a edição dos campos do contrato** na grade de Conexos. A **importação** deixa de registrar campos que não mudaram, e no **cadastro de usuários** inativar e reativar passam a exigir um motivo, com histórico, e a exclusão de usuários deixa de existir.

---

## O que aconteceu na primeira noite

No dia 17/10, às 02:00, o primeiro backup diário no cliente registrou em Administração › Erros:

> O backup diário falhou: CREATE DATABASE permission denied in database 'master'. VERIFY DATABASE is terminating abnormally.

**O backup foi gravado.** O que falhou foi a etapa seguinte, que relê o arquivo para confirmar que ele pode ser restaurado (`RESTORE VERIFYONLY`). O SQL Server só permite essa releitura a quem pode **criar bancos** (papel dbcreator), mesmo que nada seja restaurado. O login do sistema no cliente pode mexer só no banco do sistema (db_owner), que é exatamente o que o guia de instalação recomenda.

Na 1.2.0, esse teste foi feito com o login `sa`, que pode tudo, e por isso o problema não apareceu. A partir desta versão, o teste também roda com um login igual ao do cliente.

---

## O que muda

### Conferência: a planilha de correção

**Antes.** O cartão de cada divergência oferecia a lista dos conexos (a comparação, com o valor de cada lado) e, em alguns casos, "Baixar já corrigida com o SharePoint": uma planilha só com o ID e a coluna corrigida. Para corrigir, era preciso achar cada conexo e cada célula.

**Agora.** Nos cartões que se corrigem pela planilha, o botão principal é **"Baixar os N conexos já corrigidos"**:

- **No layout da importação.** As colunas, a ordem e os títulos são os da planilha da carga conferida. Na conferência da base inteira, que não vem de uma carga, é o modelo de importação: todas as colunas da grade que não são calculadas. Os valores são os atuais do sistema.
- **A célula a corrigir vem marcada.**
  - **Verde:** já trocada pelo valor do SharePoint. O comentário da célula mostra o valor antigo e o novo.
  - **Amarelo:** o SharePoint está em branco. A célula fica com o valor do sistema, para você decidir. Se o sistema estiver certo, a correção é no SharePoint.
- **Abre no lugar certo.** O cursor já está na primeira célula a corrigir, e a planilha abre rolada até ela.
- **Colunas de apoio no começo:** "O que mudou", "Valor antigo" e "O que fazer". A importação as ignora.
- **Importável de volta.** Confira as células e importe como atualização. A importação muda só o que foi trocado, e a próxima conferência mostra a divergência como resolvida.

O botão **"Baixar a comparação"** continua ao lado, com a planilha de antes (sistema × SharePoint × diferença).

**Baixar todas para corrigir.** No rodapé do resultado, um botão novo junta numa planilha só os conexos de todas as divergências que se corrigem pela planilha:
- agrupados por divergência, com o agrupamento do Excel (os botões + e − na margem), para recolher o que já foi conferido;
- cada conexo aparece uma vez só;
- a aba **Resumo** lista as divergências, com quantas células foram trocadas, quantas estão a decidir e um link "Ir para" a primeira célula de cada uma.

**Quais divergências têm planilha de correção.** As de dados do próprio conexo: Variação, Total/Média, Média das últimas 12, Valor de retribuição mensal e Situação. As que mudam um cadastro compartilhado por vários conexos (capítulos do produto, percentuais e valores do contrato) continuam só com a comparação, de propósito: corrigir pela planilha mudaria todos os conexos daquele cadastro. Também ficam só com a comparação as regras que só o SharePoint tem e as diferenças abaixo de um centavo.

### Backup diário: alerta em vez de erro

- **Backup gravado e conferido:** nada é registrado, como antes.
- **Backup gravado, mas sem permissão para conferir:** fica registrado um **alerta** a cada noite, explicando o motivo e o que fazer. A tarefa do Agendador termina com sucesso (0x0), porque o backup existe. Os backups com mais de 14 dias continuam sendo apagados.
- **Backup não feito** (disco cheio, pasta sem permissão, banco fora do ar, arquivo corrompido): continua sendo **erro**, e a tarefa termina com falha.

Mesmo sem a releitura, o backup é gravado com **CHECKSUM**: o SQL Server confere cada página do banco enquanto grava e para com erro se encontrar dado corrompido. Para ter também a releitura, o administrador do SQL Server pode dar o papel **dbcreator** ao login do sistema. O alerta deixa de aparecer na noite seguinte. Esse papel permite criar e apagar qualquer banco do servidor, por isso a decisão fica com a TI do cliente.

### Administração › Erros: erros, alertas e ocorrências agrupadas

- **Dois tipos.**
  - **Erro** (ícone vermelho): algo não aconteceu.
  - **Alerta** (ícone amarelo): aconteceu, mas com uma ressalva que pede atenção.
  - O filtro **Todos · Erros · Alertas** mostra quantos há de cada um no período.
- **Ocorrências iguais numa linha só.** Mesma origem e mesma mensagem viram uma linha, com a coluna **Vezes** ("14×") e a data da última. Antes, um aviso repetido toda noite viraria 90 linhas iguais, e um problema novo sumiria no meio delas. Ao abrir a linha aparecem a mensagem inteira, as datas de cada ocorrência e o detalhe técnico da mais recente.
- O registro de 17/10 vira **alerta** na atualização, porque o backup daquela noite foi gravado.

### Grade de Conexos: as colunas calculadas acompanham o contrato

**Antes.** Editar na grade a **Taxa de conversão** gravava o valor novo, e a própria coluna mostrava o número certo. Mas as colunas **calculadas** a partir dela continuavam com a taxa antiga: "Valor Bruto - R$", "Valor líquido (Repasse)" e as seguintes do cálculo. O mesmo acontecia com os outros campos do contrato que entram no cálculo:
- Venda bruta, Deduções e % sobre venda;
- os percentuais de reexibição do contrato de serviços artísticos;
- o Instrumento de licenciamento.

O valor certo só aparecia quando outra alteração recalculava aqueles conexos.

**Agora.** Ao gravar um desses campos pela grade, o sistema recalcula na hora todos os conexos do contrato, como já fazia ao salvar pela tela do Contrato. A célula fica marcada como "salvando" até as colunas calculadas chegarem. Num contrato com muitos conexos, isso pode levar alguns segundos.

A coluna **Considerar** (da função) tinha um problema parecido: a grade não esperava a gravação terminar e às vezes recarregava ainda com o valor antigo. Agora ela espera. Se a gravação falhar, aparece um aviso na tela.

Os demais campos editáveis da grade foram conferidos: conexo, produto, licenciamento, reexibição, pessoa e partes do contrato. Todos já recalculavam.

**Conexos que ficaram com o cálculo antigo.** Os conexos de contratos editados pela grade até a 1.2.1 têm as colunas calculadas gravadas com o valor da época. A atualização acerta todos: no primeiro acesso depois de instalar, o sistema recalcula as colunas calculadas de todos os conexos, em segundo plano. A tela funciona normalmente durante o recálculo. Até ele terminar, os conexos ainda não recalculados continuam com o valor antigo.

### Importação: só o que mudou entra no registro de alterações

**Antes.** A importação registrava, em cada carga, todos os campos que a planilha trazia, mesmo os que já estavam iguais no sistema. Reimportar a planilha "Dados atuais", por exemplo, enchia a lista de alterações da carga com linhas como "30000,0000000000 → 30000", sem nenhuma mudança real.

**Agora.** A importação compara o valor anterior de cada campo com o novo e só registra o que mudou de fato. Números iguais escritos de jeitos diferentes (30000 e 30000,00), datas iguais e células vazias dos dois lados contam como sem mudança.

- O cartão de conclusão mostra "Conexos atualizados" só com os que mudaram algo, e uma linha nova, **"Conexos sem mudança"**, com os que vieram iguais.
- A descrição da carga na Auditoria segue a mesma conta.
- A **data de última alteração** de uma obra, pessoa, contrato ou função também só muda quando algo mudou. Antes, a carga carimbava todos os cadastros que a planilha trazia, e quem estava com a grade aberta podia receber um aviso de conflito ao editar um cadastro que, na prática, ninguém tinha mexido.
- O **desfazer** continua devolvendo tudo ao estado anterior à carga: um campo que não mudou não tem o que desfazer.

### Usuários: inativar e reativar com motivo, sem exclusão

- **Inativar pede um motivo.** Ao desligar "Usuário ativo" no cadastro do usuário, aparece o campo **"Motivo da inativação"**, obrigatório. Sem ele, o sistema não salva.
- **Reativar também.** Ao religar, o campo é **"Motivo da reativação"**, também obrigatório.
- **Histórico.** Cada inativação e cada reativação fica registrada com o motivo, a data e hora e quem fez. O mesmo usuário pode ser inativado e reativado quantas vezes for preciso, e o histórico mostra todas as trocas, da mais recente para a mais antiga, no próprio cadastro do usuário.
- **Criar já inativo** também conta como inativação e pede o motivo.
- **Usuário não é mais excluído.** O botão de excluir saiu da lista de usuários, e o sistema não aceita mais o pedido de exclusão. Para tirar o acesso de alguém, inative o usuário: o cadastro e o histórico dele permanecem.
- A regra vale no servidor, e não só na tela: nenhuma chamada consegue trocar o status sem motivo nem apagar um usuário.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.2.2.exe para o servidor.
2. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. O instalador para o serviço, faz o backup do banco, substitui os arquivos, aplica as migrações 033, 034 e 035 e sobe o serviço novamente. A tarefa do backup diário continua como está.
6. Abra o sistema. No primeiro acesso começa o recálculo das colunas calculadas, em segundo plano (ver "Grade de Conexos" acima).
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.2.2".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.2.2".
- [ ] Na aba Conferências, abrir a conferência mais recente e baixar os conexos já corrigidos de um cartão. A planilha abre na célula a corrigir, em verde, com o valor antigo no comentário.
- [ ] Na grade de Conexos, editar a Taxa de conversão de um conexo de venda e conferir que o "Valor Bruto - R$" muda junto. Depois, voltar a taxa ao valor anterior.
- [ ] Em Administração › Erros, o registro de 17/10 aparece com o ícone amarelo de alerta.
- [ ] Em Administração › Usuários, não há botão de excluir. Abrir um usuário de teste, desligar "Usuário ativo" e tentar salvar sem motivo: o sistema pede o motivo. Preencher, salvar e abrir de novo: o histórico mostra a inativação. Religar com um motivo e conferir a segunda linha do histórico.
- [ ] No Agendador de Tarefas do Windows, clicar com o botão direito na tarefa "SGConexos\Backup diario" e em "Executar". Depois:
  - "Último resultado" mostra 0x0;
  - em Administração › Erros, o alerta "Backup feito, mas não conferido" aparece com "2×";
  - na pasta de backup do SQL Server, há um arquivo novo com "_diario_" no nome.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Testes automáticos, checagem de tipos, lint, versão, Node do instalador e compilação de produção | Aprovado |
| Backup com um login só db_owner, como no cliente: duas noites, a tarefa termina com 0 e grava dois alertas iguais | Aprovado |
| Backup com um login que pode conferir: o arquivo é relido e nada é registrado | Aprovado |
| Backup numa pasta que não existe: a tarefa termina com 1 e grava erro, com a causa | Aprovado |
| Tela: os dois alertas viram uma linha "2×", abrir a linha lista as duas datas, e o filtro separa erros de alertas | Aprovado |
| Conferência, pela tela: a planilha de correção de um cartão sai no layout do modelo de importação, com a Variação do SharePoint em verde, o valor antigo no comentário e o cursor na célula; "Baixar todas para corrigir" junta 8 conexos em 2 grupos, com o Resumo | Aprovado |
| Conferência: a planilha de correção importada de volta muda só as células verdes (Variação em 5 conexos, Total/Média em 3), e a conferência seguinte dá as duas divergências como resolvidas | Aprovado |
| Conferência de uma carga: a planilha de correção sai no layout da planilha importada | Aprovado |
| Grade: editar Taxa de conversão, Venda bruta e Deduções atualiza o Valor bruto em R$ e o Valor líquido na hora (antes do conserto, o teste mostrava o valor antigo) | Aprovado |
| Registro de erros das telas e das rotas da 1.1.15, e a Administração | Aprovado |
| Importação, pela tela: a planilha de correção importada de volta deixa no registro da carga só os 8 campos que mudaram, sem as outras colunas do layout | Aprovado |
| Importação no banco: as oito entidades atualizadas, só os campos que mudaram no registro, e o desfazer devolve todos os valores originais | Aprovado |
| Importação no banco: a obra e a pessoa que vêm iguais mantêm a data de última alteração, com a precisão inteira; a que muda leva a data da carga | Aprovado |
| Usuários, no servidor: inativar e reativar sem motivo (ou só com espaços) é recusado e o status não muda; com motivo, cada troca entra no histórico com quem fez, inclusive repetidas; criar já inativo pede o motivo; a exclusão não existe mais | Aprovado |
| Usuários, pela tela: sem botão de excluir; desligar e religar "Usuário ativo" mostra o campo de motivo certo; salvar sem motivo mostra o aviso e não muda nada; o histórico aparece no cadastro | Aprovado |
| Bateria completa de testes pelo navegador (22 testes, no build de produção e no servidor de desenvolvimento), antes da importação e dos usuários; depois deles, de novo os de administração, conferência e importação | Aprovado |
| Instalador: o Node do pacote carrega o driver do banco e o servidor compilado antes de compilar | Aprovado |
