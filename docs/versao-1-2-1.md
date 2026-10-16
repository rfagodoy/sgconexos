# Versão 1.2.1

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.2.1 |
| Data | 16 de outubro de 2026 |
| Substitui | 1.1.15. O instalador da 1.2.0 não deve ser usado: ele parava na configuração do banco (ver abaixo). Tudo o que a 1.2.0 trazia está aqui. |
| Instalador | sgconexos-setup-1.2.1.exe |
| Migração de banco | Sim: 032 (registro de erros). É rápida e não mexe nos conexos. O instalador faz o backup do banco antes. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz as **telas mais densas e padronizadas** (a escala aprovada em 16/10), o **conserto do instalador** e tudo o que a 1.2.0 trazia: o registro de erros na Administração, o backup diário automático do banco, proteções de segurança e as dependências atualizadas.

---

## O que muda no uso das telas

### Telas mais densas e no mesmo padrão

**Antes.** Cada tela tinha o seu desenho: algumas com título e descrição grandes, outras com os controles soltos, campos de três estilos diferentes, abas esticadas na largura toda, rótulos em caixa alta. Os botões e campos tinham 36 px de altura, e a grade de Conexos mostrava cerca de 21 linhas numa tela de 900 px.

**Agora.** Todas as telas seguem a Consulta de Conexos, numa escala compacta:

- **Linha de 20 px** como padrão nas tabelas: é a densidade "Compacta" que a grade já tinha. Quem preferir pode escolher "Média" (24 px) ou "Alta" no seletor do rodapé da grade; a escolha fica guardada.
- **Abas no cabeçalho escuro.** Consulta, Auditoria e Conferências, e as abas da Administração, ficam no topo, ao lado do caminho. A faixa que elas ocupavam virou espaço de grade.
- **Uma barra de ações** em toda tela de lista (Conexos, Auditoria, Produtos, Contratos, Pessoas, os cadastros e a Administração): busca à esquerda, quantidade por página e filtros, e a ação principal na ponta direita.
- **Sem título de página** nas listas: o caminho no cabeçalho já diz onde se está. A descrição da tela aparece ao passar o mouse na busca.
- **Botões e campos de 26 px**, texto de 12,5 px, um estilo de campo só (com borda fina) e 6 px entre os blocos.
- **Formulários com quatro campos por linha.** O Novo produto inteiro cabe em cerca de 200 px de altura.
- **Detalhes** (Produto, Contrato, Pessoa) com rótulos em frase normal e as informações em quatro colunas. "Excluir" ficou em contorno vermelho; o vermelho cheio fica só na confirmação.
- **Menu lateral** de 196 px e cabeçalho de 40 px.

Resultado: a grade de Conexos mostra cerca de 34 linhas numa tela de 900 px.

### Exportar e Importar viraram o botão "Planilha"

Na barra de Conexos, "Exportar XLS" e "Importar XLS" eram dois botões e empurravam a barra para duas linhas em telas de 1.440 px. Agora são um botão só, **Planilha ▾**, com as três opções: os dados atuais, o modelo em branco e **Importar planilha…**. Quando outra importação está em andamento, o item de importar fica apagado e diz o motivo.

### Conferências: o histórico num seletor

O histórico das conferências saiu da coluna lateral e virou um seletor na barra de ações. O resultado ganhou a largura toda, e os motivos aparecem dois por linha em telas largas.

### Confirmar importação: os números numa faixa

"Incluir", "Alterar", "Fica de fora", "Obras novas" e "Pessoas novas" ficam numa faixa só, no alto do diálogo, e a lista de pontos de atenção ganhou a largura toda.

### Arquivo que não é planilha .xlsx

**Antes.** Um arquivo corrompido, ou num formato que não é .xlsx (por exemplo, um .xls antigo renomeado), chegava à importação e parava com uma mensagem técnica, como "invalid signature: 0x6f4a2500".

**Agora.** O sistema confere o arquivo assim que ele chega, na importação e na conferência, e explica: o arquivo não é uma planilha .xlsx válida; abra-o no Excel e use Salvar como › Pasta de Trabalho do Excel (.xlsx). A importação não fica travada por isso.

### Data que não existe na planilha

**Antes.** Uma data que não existe, como 31/02/2024, era aceita na importação e gravada sem aviso.

**Agora.** A data precisa existir no calendário. A conferência da importação aponta a data como inválida, como já fazia com um texto qualquer numa coluna de data.

---

## O que muda nos bastidores

### O conserto do instalador

**O que aconteceu com a 1.2.0.** A atualização das bibliotecas do sistema levou a de conexão com o SQL Server para uma versão que exige o Node 22 ou mais novo, e o instalador ainda embutia o Node 20. No cliente, ele parou em "A configuração do banco de dados falhou — Promise.withResolvers is not a function". O banco não foi alterado: a falha aconteceu na primeira conexão, antes do backup e das migrações.

**Agora.**

- O instalador embute o **Node 24**, o mesmo em que o sistema é desenvolvido e testado.
- Uma checagem automática confere, a cada mudança, se o Node do instalador atende a **todas** as bibliotecas do sistema. Com o Node 20, ela teria acusado 21 bibliotecas.
- Ao montar o instalador, o próprio Node do pacote carrega o sistema antes de compilar. Foi o teste que faltou na 1.2.0.

### Administração › Erros

- Nova aba **Administração › Erros**, para quem tem acesso à Administração.
- Toda falha inesperada do servidor aparece lá, com a data, quem estava usando, a operação e o detalhe técnico para o suporte. Isso inclui o envio e o download das planilhas e a Conferência com o SharePoint, que roda em segundo plano.
- Respostas normais do sistema não aparecem, porque não são erros. Por exemplo: senha errada, falta de permissão, um login que já existe, dois usuários alterando o mesmo conexo, um arquivo que não é .xlsx.
- O registro guarda os últimos 90 dias.

### Backup diário do banco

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

- **Testes automáticos.** 61 testes rodam a cada mudança no código, além das checagens que já existiam.
- **Tela de Conexos.** A tela foi dividida em partes menores (a aba Auditoria, o diálogo da importação, a trava de importação e a gravação das células editadas). Caiu de 5.567 para cerca de 3.900 linhas. Não muda nada no uso.
- **Código sem uso.** Saíram cerca de 900 linhas que nada mais chamava.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.2.1.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.15. Se a tentativa com a 1.2.0 deixou o sistema parado, volte antes à 1.1.15 com o instalador dela (responda "Sim" ao aviso de versão mais nova: o banco não foi alterado).
3. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz o backup do banco, substitui os arquivos, aplica a migração 032, agenda o backup diário e sobe o serviço novamente.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.2.1".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

**Antes de atualizar:** peça à TI um backup do banco, além do que o instalador faz, e deixe à mão o instalador da 1.1.15 (página da versão 1.1.15), caso seja preciso voltar.

Quem ainda estiver na 1.1.14 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma. Vindo da 1.1.14, o instalador aplica também as migrações 030 e 031, da 1.1.15.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.2.1".
- [ ] Na tela de Conexos, as abas Consulta, Auditoria e Conferências aparecem no cabeçalho escuro, e a grade mostra as linhas de 20 px.
- [ ] O botão "Planilha" exporta os dados atuais e abre a importação.
- [ ] Editar uma célula na grade, conferir que o valor fica, e desfazer com Ctrl+Z.
- [ ] Importar uma planilha pequena e acompanhar pelo cartão no canto da tela.
- [ ] Abrir Produtos, Contratos, Pessoas, um cadastro e o detalhe de um produto.
- [ ] Abrir Administração › Erros: a lista aparece (pode estar vazia).
- [ ] No Agendador de Tarefas do Windows, a pasta SGConexos tem a tarefa "Backup diario", marcada para 02:00.
- [ ] Para não esperar até as 02:00: clicar com o botão direito na tarefa e em "Executar". Depois, conferir na pasta de backup do SQL Server o arquivo com "_diario_" no nome, e que "Último resultado" mostra "A operação foi concluída com êxito" (0x0).

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Testes automáticos (61), checagem de tipos, lint, autorização de cada função do servidor, versão, variáveis de ambiente, cadastros básicos, superfícies fixas, assistente de layout, motor da conferência, Node do instalador e compilação de produção | Aprovado |
| Instalador: o Node do pacote carrega o driver do banco e o servidor compilado antes de compilar | PENDENTE |
| Bateria de 21 testes de navegador depois da padronização: telas, grade, edição de célula, colar, Ctrl+Z, edição simultânea, presença, gerenciador de colunas, numeração, cadastros, login, permissões, Administração, importação de 25 mil linhas, conferência e registro de erros | Aprovado |
| Registro de erros: falhas provocadas de propósito aparecem em Administração › Erros, com o usuário; recusas normais e arquivo que não é .xlsx não aparecem | Aprovado (1.2.0) |
| Backup diário na base de teste: backup gravado e conferido; com uma pasta sem permissão, a falha aparece em Administração › Erros com a causa | Aprovado (1.2.0) |
| Atualização numa máquina de teste | Não feita: não há máquina de teste disponível. O instalador faz o backup do banco antes, para sem mexer no banco se o backup falhar, e oferece voltar à versão anterior se o serviço não subir. Confira a tarefa do backup logo depois de atualizar (ver "O que conferir") |
