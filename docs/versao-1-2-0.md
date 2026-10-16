# Versão 1.2.0

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.2.0 |
| Data | 15 de outubro de 2026 |
| Substitui | 1.1.15 |
| Instalador | sgconexos-setup-1.2.0.exe |
| Migração de banco | Sim: 032. Cria a tabela do registro de erros. É rápida e não mexe nos dados. O instalador faz backup do banco antes. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. O instalador já está pronto para ser assinado quando houver um certificado. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão não muda o uso das telas. Ela traz o registro de erros na Administração, o backup diário automático do banco, proteções de segurança no servidor e as dependências atualizadas.

---

## O que mudou

### Administração › Erros

**Antes.** Quando algo dava errado no servidor, a pessoa via uma mensagem genérica, e o detalhe ficava só no arquivo de log da máquina do servidor. Para saber o que aconteceu era preciso abrir esse arquivo.

**Agora.**

- Nova aba **Administração › Erros**, para quem tem acesso à Administração.
- Toda falha inesperada do servidor aparece lá, com a data, quem estava usando, a operação e o detalhe técnico para o suporte.
- Respostas normais do sistema não aparecem, porque não são erros. Por exemplo: senha errada, falta de permissão, um login que já existe, dois usuários alterando o mesmo conexo.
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
- **HTTPS.** A parte do sistema está pronta. A troca depende de um nome na rede e de um certificado da TI. O roteiro para essa conversa é o documento "Plano para HTTPS".

### Data que não existe na planilha

**O problema.** Uma data que não existe, como 31/02/2024, era aceita na importação e gravada sem aviso.

**Agora.** A data precisa existir no calendário. A conferência da importação aponta a data como inválida, como já fazia com um texto qualquer numa coluna de data.

### Qualidade

- **Testes automáticos.** 58 testes rodam a cada mudança no código, além das checagens que já existiam. O primeiro defeito que eles acharam foi o da data acima.
- **Tela de Conexos.** A tela foi dividida em partes menores: a aba Auditoria, o diálogo da importação e a trava de importação viraram partes próprias. Não muda nada no uso.
- **Código sem uso.** Saíram cerca de 800 linhas que nada mais chamava.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.2.0.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.15 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz o backup do banco, substitui os arquivos, aplica a migração 032, agenda o backup diário e sobe o serviço novamente.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.2.0".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

Quem ainda estiver na 1.1.14 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma. Vindo da 1.1.14, o instalador aplica também as migrações 030 e 031, da 1.1.15.

---

## O que conferir depois de atualizar

- [ ] Abrir Administração › Erros: a lista aparece (pode estar vazia).
- [ ] No Agendador de Tarefas do Windows, a pasta SGConexos tem a tarefa "Backup diario", marcada para 02:00.
- [ ] Para não esperar até as 02:00: clicar com o botão direito na tarefa e em "Executar". Depois, conferir na pasta de backup do SQL Server o arquivo com "_diario_" no nome, e que "Último resultado" mostra "A operação foi concluída com êxito" (0x0).
- [ ] Abrir as telas de Conexos, Pessoas, Produtos e Contratos, e exportar uma planilha.
- [ ] Na tela de Conexos, abrir a aba Auditoria e importar uma planilha pequena.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Testes automáticos (58), checagem de tipos, lint, autorização de cada função do servidor, versão, variáveis de ambiente, cadastros básicos, superfícies fixas, assistente de layout e compilação de produção | Aprovado |
| Registro de erros: falha provocada de propósito pelo navegador aparece em Administração › Erros, com o usuário e a tela; recusa de permissão, senha errada, login com a conta da empresa e dados recusados pela validação não aparecem | Aprovado |
| Backup diário na base de teste: backup gravado e conferido em 15 segundos; com uma pasta sem permissão, a falha aparece em Administração › Erros com a causa | Aprovado |
| Instalador com a caixa do backup e a tarefa agendada | Compilado. A execução da tarefa às 02:00 numa instalação real fica para o primeiro dia depois da atualização (ver "O que conferir") |
| Instalador assinado com um certificado de teste: setup e desinstalador assinados, com carimbo de tempo | Aprovado (falta o certificado de verdade) |
| Proteções do navegador no build de produção: todas as telas, inclusive a exportação de planilha, sem nenhum bloqueio | Aprovado |
| Testes de navegador das telas, da grade, da importação e da Auditoria depois da divisão da tela de Conexos | Aprovado |
