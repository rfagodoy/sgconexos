# Versão 1.2.0

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.2.0 |
| Data | 16 de outubro de 2026 |
| Substitui | 1.1.14. A 1.1.15 não foi instalada no cliente; tudo o que ela trouxe está nesta versão e descrito abaixo. |
| Instalador | sgconexos-setup-1.2.0.exe |
| Migração de banco | Sim: 030 (planilha guardada no envio), 031 (Conferência com o SharePoint) e 032 (registro de erros). O instalador aplica as três sozinho, depois de fazer o backup do banco. São rápidas e não mexem nos conexos. |
| Recálculo depois da atualização | Não. |
| Permissão nova | "Conferir com o SharePoint", concedida só ao perfil Administrador. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão tem duas partes:

- **O que muda no uso das telas** (vindo da 1.1.15): a **Conferência com o SharePoint**, a planilha grande guardada na Auditoria, o acompanhamento de quem importa, a tela de conferir o layout, as iniciais com uma pessoa só na tela e o total da coluna ID.
- **O que muda nos bastidores**: o registro de erros na Administração, o backup diário automático do banco, proteções de segurança, dependências atualizadas e a tela de Conexos reorganizada por dentro.

---

## O que muda no uso das telas

### Conferência com o SharePoint (novo)

**O problema.** Para saber por que os valores do sistema diferiam do SharePoint, a comparação era feita fora do sistema, com as duas planilhas e uma análise manual, como as de 09/10 e 12/10.

**O que mudou.** A tela de Conexos ganhou a aba **Conferências**.

- **Começar:** envie a planilha exportada do SharePoint e escolha com o que comparar: **os conexos do sistema** ou **uma importação**. O envio mostra o percentual que já subiu.
- **Colunas:** o sistema reconhece as colunas pelo nome. Se o SharePoint mudar o nome de uma coluna, o sistema pergunta qual coluna é e lembra a escolha nas próximas conferências.
- **Conferindo:** a conferência roda no servidor e pode levar alguns minutos numa planilha grande. Pode continuar usando o sistema enquanto ela roda.
- **Resultado:**
  - no topo, a resposta: os números batem ou não, em quantas das 19 colunas calculadas e quantos motivos explicam a diferença;
  - os valores da coluna mais diferente no sistema e no SharePoint, e a lista das outras colunas que diferem;
  - **um cartão por motivo**, com o que é, as colunas que ele afeta e quanto, um conexo real de exemplo, o passo a passo para corrigir e o botão para baixar só aqueles conexos.
- **Como o motivo é encontrado:** para cada conexo diferente, o sistema refaz o cálculo trocando os dados do sistema pelos do SharePoint, um de cada vez, até a conta fechar. É o mesmo método das análises manuais. Os motivos aparecem com nome, por exemplo:
  - "A Variação está em branco no sistema" ou "está 100 vezes maior que no SharePoint";
  - "O Total/Média está diferente do SharePoint";
  - "Os capítulos estão arredondados no sistema";
  - **regras que só o SharePoint tem:** "Pagamento não compensado" e "Pago com repasse ainda previsto". O cálculo do sistema não muda; a conferência reconhece e explica;
  - conexos que estão só no SharePoint (por exemplo, excluídos no sistema) ou só no sistema.
- **Comparando com uma importação:** a conferência diz também onde corrigir: **na planilha** (o valor está assim desde a importação) ou **no sistema** (foi alterado depois).
- **Diferenças abaixo de um centavo:** o sistema guarda os valores com 10 casas decimais, e o SharePoint com todas. Essas diferenças aparecem num grupo à parte, "Diferenças abaixo de um centavo", depois do que precisa de correção. Nada é escondido.
- **Planilhas:** "Baixar todas as diferenças" gera a planilha de ajustes, com um resumo e uma aba por motivo. Nos motivos que se corrigem pela planilha, há também **"Baixar já corrigida com o SharePoint"**: os conexos no formato da importação, com o valor do SharePoint já colocado, prontos para conferir e importar como atualização.
- **PDF:** "Gerar PDF" abre a impressão do navegador só com o relatório. Escolha "Salvar como PDF".
- **Histórico:** as conferências ficam guardadas. Cada uma diz quantos motivos a anterior tinha e quantos foram resolvidos.

A planilha do SharePoint **não é guardada** no sistema. Fica o resultado, o nome do arquivo e a impressão digital (SHA-256). A conferência só lê: nenhum conexo é alterado.

**Quem pode usar.** A permissão "Conferir com o SharePoint" nasce só no perfil **Administrador**. Para liberar a outro perfil: Administração › Perfis › editar o perfil › marcar "Conferir com o SharePoint".

### Planilha grande disponível na Auditoria

**Antes.** Uma planilha acima de 25 MB não ficava guardada, e a linha da Auditoria aparecia sem o link de download. Era o caso da carga de 35,2 MB de 15/10. Uma planilha de qualquer tamanho também se perdia se a aba do navegador fosse fechada antes do fim da importação.

**Agora.**

- O servidor guarda a planilha no momento em que ela chega, sem limite de tamanho.
- O link de download aparece já durante a importação, e continua lá se a carga for interrompida.
- O download vem como arquivo direto, mais leve que antes.

A planilha de 35,2 MB de 15/10 não volta, porque o conteúdo dela nunca foi gravado. As cargas daqui em diante ficam todas guardadas.

### Quem importa também acompanha o progresso

**Antes.** Quem importava ficava preso no diálogo de conferência, com uma barra fina no rodapé, durante toda a aplicação.

**Agora.**

- Quem importa vê o mesmo cartão que os outros usuários veem, no canto da tela. Ele acompanha o **envio** da planilha (com o percentual), a **leitura** (com as linhas lidas) e as etapas da aplicação.
- O diálogo fecha ao aplicar, e a tela de Conexos fica livre durante a carga.
- No fim, o cartão mostra o resultado (conexos criados, atualizados, obras e pessoas novas) e o botão **Ver na Auditoria**.

### Arquivo que não é planilha .xlsx

**Antes.** Um arquivo corrompido, ou num formato que não é .xlsx (por exemplo, um .xls antigo renomeado), chegava à importação e parava com uma mensagem técnica, como "invalid signature: 0x6f4a2500".

**Agora.** O sistema confere o arquivo assim que ele chega, na importação e na conferência, e explica: o arquivo não é uma planilha .xlsx válida; abra-o no Excel e use Salvar como › Pasta de Trabalho do Excel (.xlsx). A importação não fica travada por isso.

### Conferir o layout da planilha: uma tela mais limpa

**Antes.** A tela mostrava uma caixa vermelha com um parágrafo longo para cada trecho deslocado e, embaixo, uma tabela com todas as colunas vizinhas.

**Agora.**

- Uma frase diz quantos trechos estão fora do lugar.
- Cada trecho é um **cartão** com as colunas desenhadas como no Excel. A coluna que ficou vazia aparece marcada, junto com o conteúdo que foi parar ao lado e a instrução exata. Exemplo: "Na planilha, mova as colunas J a N uma posição para a esquerda, de volta para I em diante".
- O primeiro cartão já vem aberto; os outros abrem com um clique.
- A tabela coluna a coluna continua disponível, recolhida em "Ver o detalhe coluna a coluna".

### Data que não existe na planilha

**Antes.** Uma data que não existe, como 31/02/2024, era aceita na importação e gravada sem aviso.

**Agora.** A data precisa existir no calendário. A conferência da importação aponta a data como inválida, como já fazia com um texto qualquer numa coluna de data.

### Iniciais com uma só pessoa na tela

As iniciais aparecem também quando só uma pessoa está com a tela de Conexos aberta. O seu avatar tem um contorno azul e, na lista ao passar o mouse, aparece como "Você".

### Coluna ID: quantidade de registros

- No menu da coluna ID, "Totalizar no rodapé" oferece **Quantidade de registros**, que segue o filtro aplicado.
- A palavra "Totais" saiu da coluna ID e foi para a faixa do número da linha. Antes, ela escondia o total da primeira coluna.

---

## O que muda nos bastidores

### Administração › Erros

**Antes.** Quando algo dava errado no servidor, a pessoa via uma mensagem genérica, e o detalhe ficava só no arquivo de log da máquina do servidor. Para saber o que aconteceu era preciso abrir esse arquivo.

**Agora.**

- Nova aba **Administração › Erros**, para quem tem acesso à Administração.
- Toda falha inesperada do servidor aparece lá, com a data, quem estava usando, a operação e o detalhe técnico para o suporte. Isso inclui o envio e o download das planilhas e a Conferência com o SharePoint, que roda em segundo plano.
- Respostas normais do sistema não aparecem, porque não são erros. Por exemplo: senha errada, falta de permissão, um login que já existe, dois usuários alterando o mesmo conexo, um arquivo que não é .xlsx.
- O registro guarda os últimos 90 dias.

### Backup diário do banco

**Antes.** O instalador fazia backup do banco só na hora de atualizar a versão. O backup diário ficava por conta da TI.

**Agora.**

- O instalador agenda um **backup diário às 02:00**, guardando os últimos **14 dias**. A instalação nova tem a caixa "Fazer backup diário do banco", marcada por padrão.
- **Na atualização para esta versão, o backup diário é ligado automaticamente.** Quem não quiser pode apagar a tarefa "SGConexos\Backup diario" no Agendador de Tarefas do Windows; as próximas atualizações respeitam essa escolha.
- Cada backup é conferido pelo SQL Server depois de gravado. Os de mais de 14 dias são apagados. Só os do backup diário são apagados: o de antes de cada atualização e os da TI ficam.
- O arquivo fica na pasta de backup do SQL Server. A pasta e os dias podem mudar no `.env` (`SG_BACKUP_DIR` e `SG_BACKUP_DIAS`).
- **Se o backup falhar**, a causa aparece em Administração › Erros (por exemplo, "pasta sem permissão" ou "disco cheio").

### Segurança

- **Proteções do navegador.** O servidor passa a enviar as proteções que os navegadores usam. Elas impedem que o sistema seja aberto dentro de outro site e fazem o navegador aceitar só conteúdo do próprio sistema.
- **Dependências atualizadas.** Os alertas de segurança das bibliotecas usadas caíram de 17 para 2. Os dois que restam são de uma biblioteca de planilhas e não afetam o sistema, porque o trecho vulnerável não é usado.
- **Consultas ao banco.** Nomes de tabela e de coluna só entram numa consulta se estiverem numa lista permitida. O caso mais importante é o Desfazer da importação, em que esses nomes vêm de um registro gravado no banco.

### Qualidade

- **Testes automáticos.** 61 testes rodam a cada mudança no código, além das checagens que já existiam. O primeiro defeito que eles acharam foi o da data inexistente, acima.
- **Tela de Conexos.** A tela foi dividida em partes menores: a aba Auditoria, o diálogo da importação, a trava de importação e a gravação das células editadas viraram partes próprias. A tela caiu de 5.567 para cerca de 3.900 linhas. Não muda nada no uso.
- **Código sem uso.** Saíram cerca de 900 linhas que nada mais chamava.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.2.0.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.14 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz o backup do banco, substitui os arquivos, aplica as migrações 030, 031 e 032, agenda o backup diário e sobe o serviço novamente.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.2.0".
8. Se outros perfis além do Administrador forem usar a conferência, conceda a permissão "Conferir com o SharePoint" em Administração › Perfis.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

**Antes de atualizar:** peça à TI um backup do banco, além do que o instalador faz, e deixe à mão o instalador da 1.1.14 (página da versão 1.1.14), caso seja preciso voltar.

Quem ainda estiver na 1.1.13 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

---

## O que conferir depois de atualizar

- [ ] Abrir Conexos › Conferências com um usuário Administrador e enviar a planilha atual do SharePoint. O resultado mostra os motivos com exemplo e "Como corrigir".
- [ ] Baixar a planilha de ajustes e gerar o PDF da conferência.
- [ ] Importar uma planilha e acompanhar pelo cartão no canto da tela: envio, leitura, aplicação e resultado.
- [ ] Na Auditoria, a importação feita tem o link da planilha desde o início da aplicação.
- [ ] Editar uma célula na grade de Conexos, conferir que o valor fica, e desfazer com Ctrl+Z.
- [ ] Com só uma pessoa na tela de Conexos, as iniciais aparecem com o contorno azul.
- [ ] No menu da coluna ID, "Quantidade de registros" mostra o total no rodapé.
- [ ] Abrir Administração › Erros: a lista aparece (pode estar vazia).
- [ ] No Agendador de Tarefas do Windows, a pasta SGConexos tem a tarefa "Backup diario", marcada para 02:00.
- [ ] Para não esperar até as 02:00: clicar com o botão direito na tarefa e em "Executar". Depois, conferir na pasta de backup do SQL Server o arquivo com "_diario_" no nome, e que "Último resultado" mostra "A operação foi concluída com êxito" (0x0).

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Testes automáticos (61), checagem de tipos, lint, autorização de cada função do servidor, versão, variáveis de ambiente, cadastros básicos, superfícies fixas, assistente de layout, motor da conferência e compilação de produção | Aprovado |
| Teste automático do motor da conferência: Variação em branco, 100 vezes maior e com mais casas decimais; capítulos arredondados; Situação; combinação de dois dados; "Pagamento não compensado"; "Repasse previsto"; diferença sem motivo; datas e traços escritos de outro jeito; os motivos somam a diferença total | Aprovado |
| Conferência sobre os dados reais de 09/10 (19.128 conexos), comparada com a análise feita à mão: "Repasse previsto" 334 de 334; "Pagamento não compensado" 152 de 155; capítulos fracionados do José do Egito 37 de 39; o Total/Média do ID 36949 encontrado | Aprovado |
| Registro de erros: falhas provocadas de propósito (na tela, nas rotas de planilha e na conferência em segundo plano) aparecem em Administração › Erros, com o usuário; recusa de permissão, senha errada, dados recusados pela validação, conferência inexistente e arquivo que não é .xlsx não aparecem | Aprovado |
| Backup diário na base de teste: backup gravado e conferido em 15 segundos; com uma pasta sem permissão, a falha aparece em Administração › Erros com a causa | Aprovado |
| Importação de 25 mil linhas em segundo plano, acompanhada pelo cartão: todas as linhas viraram conexo e a carga ficou na Auditoria | Aprovado |
| Bateria de 21 testes de navegador depois da divisão da tela de Conexos: telas, grade, edição de célula, colar, Ctrl+Z, edição simultânea, presença, gerenciador de colunas, numeração, cadastros, login, permissões, Administração, importação, conferência e os pedidos da 1.1.15 | Aprovado |
| Proteções do navegador no build de produção: todas as telas, inclusive a exportação de planilha, sem nenhum bloqueio | Aprovado |
| Instalador compilado: versão 1.2.0 e as migrações 030, 031 e 032 conferidas dentro do pacote | Aprovado |
| Atualização numa máquina de teste | Não feita: não havia máquina de teste disponível. A primeira atualização real é a do cliente. O instalador faz o backup do banco antes, para sem mexer no banco se o backup falhar, e oferece voltar à versão anterior se o serviço não subir. Se não conseguir agendar o backup diário, avisa e segue. Por isso, confira a tarefa do backup logo depois de atualizar (ver "O que conferir") |
