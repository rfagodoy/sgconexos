# Versão 1.2.2

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.2.2 |
| Data | 17 de outubro de 2026 |
| Substitui | 1.2.1 |
| Instalador | sgconexos-setup-1.2.2.exe |
| Migração de banco | Sim: 033 (alerta e erro no registro) e 034 (pedido de recálculo). As duas são instantâneas. O instalador faz o backup do banco antes. |
| Recálculo depois da atualização | Sim, automático: no primeiro acesso, o sistema recalcula as colunas calculadas de todos os conexos, em segundo plano. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige o **aviso falso do backup diário**, separa em Administração › Erros o que é **erro** do que é **alerta**, e faz as **colunas calculadas acompanharem a edição dos campos do contrato** na grade de Conexos.

---

## O que aconteceu na primeira noite

No dia 17/10, às 02:00, o primeiro backup diário no cliente registrou em Administração › Erros:

> O backup diário falhou: CREATE DATABASE permission denied in database 'master'. VERIFY DATABASE is terminating abnormally.

**O backup foi gravado.** O que falhou foi a etapa seguinte, que relê o arquivo para confirmar que ele pode ser restaurado (`RESTORE VERIFYONLY`). O SQL Server só permite essa releitura a quem pode **criar bancos** (papel dbcreator), mesmo que nada seja restaurado. O login do sistema no cliente pode mexer só no banco do sistema (db_owner), que é exatamente o que o guia de instalação recomenda.

Na 1.2.0, esse teste foi feito com o login `sa`, que pode tudo, e por isso o problema não apareceu. A partir desta versão, o teste também roda com um login igual ao do cliente.

---

## O que muda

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

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.2.2.exe para o servidor.
2. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. O instalador para o serviço, faz o backup do banco, substitui os arquivos, aplica as migrações 033 e 034 e sobe o serviço novamente. A tarefa do backup diário continua como está.
6. Abra o sistema. No primeiro acesso começa o recálculo das colunas calculadas, em segundo plano (ver "Grade de Conexos" acima).
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.2.2".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.2.2".
- [ ] Na grade de Conexos, editar a Taxa de conversão de um conexo de venda e conferir que o "Valor Bruto - R$" muda junto. Depois, voltar a taxa ao valor anterior.
- [ ] Em Administração › Erros, o registro de 17/10 aparece com o ícone amarelo de alerta.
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
| Grade: editar Taxa de conversão, Venda bruta e Deduções atualiza o Valor bruto em R$ e o Valor líquido na hora (antes do conserto, o teste mostrava o valor antigo) | Aprovado |
| Registro de erros das telas e das rotas da 1.1.15, e a Administração | Aprovado |
| Instalador: o Node do pacote carrega o driver do banco e o servidor compilado antes de compilar | Aprovado |
