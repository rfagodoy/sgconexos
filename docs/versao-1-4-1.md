# Versão 1.4.1

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.1 |
| Data | 26 de outubro de 2026 |
| Substitui | 1.4.0 |
| Instalador | sgconexos-setup-1.4.1.exe |
| Migração de banco | Não. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão nasce da conferência de 26/10/2026, que **parou nos 55.000 registros** e deixou a tela congelada. A causa não foi a Conferência: **o log de transações do banco encheu**. O banco está no modo de recuperação FULL e ninguém fazia o backup do log. A partir daí, o SQL Server recusou toda gravação, inclusive a que marcaria a conferência como interrompida, e o envio de uma planilha de importação logo depois.

A 1.4.1 não resolve o banco cheio, que é tarefa do administrador do SQL Server (veja "Antes de atualizar"). Ela faz o sistema **explicar** o que houve e **não travar** quando isso acontece. Também traz duas correções na grade de Conexos.

---

## Antes de atualizar: liberar o log do banco

Com o log cheio, o próprio instalador não consegue gravar no banco. **Peça ao administrador do SQL Server para liberar o log antes de executar o instalador.** Ele escolhe uma das duas saídas:

- **Mantém o modo FULL:** faz o backup do log agora (`BACKUP LOG`) e agenda esse backup com frequência, por exemplo de hora em hora.
- **Passa para o modo SIMPLE**, se o backup completo diário do SGConexos basta. Depois reduz o arquivo de log uma vez (`DBCC SHRINKFILE`).

Os comandos estão no manual de instalação, na seção nova **"Backup do log de transações"**.

---

## O que muda

### A Conferência não fica mais congelada

**Antes.** A Conferência roda em segundo plano, dentro do serviço. Se ela parasse sem conseguir gravar o fim, porque o serviço reiniciou ou o banco recusou a gravação, o registro ficava "em andamento" para sempre. A tela parava no último número, e nenhuma conferência nova podia começar por 6 horas. A geração da carga corrigida tinha o mesmo problema, com 2 horas.

**Agora.**

- Uma conferência que não está mais rodando aparece como **interrompida**, com o motivo, por exemplo "o banco de dados está sem espaço para gravar". Isso vale mesmo que o banco não aceite gravar nada.
- A trava de "uma por vez" só conta a conferência que está de fato rodando. Dá para começar outra na mesma hora.
- Quando o serviço sobe, as conferências e cargas corrigidas que ficaram presas são gravadas como interrompidas, e a área temporária delas é apagada.
- A conferência de 26/10 que parou nos 55.000 vai aparecer como interrompida no primeiro acesso depois da atualização. Basta fazer uma nova.

### Mensagem clara quando o banco está sem espaço

**Antes.** A tela mostrava o texto do SQL Server, em inglês: "The transaction log for database 'sgconexos' is full due to 'LOG_BACKUP'…".

**Agora.** Em qualquer tela, na importação e na Conferência, a mensagem diz o que houve e quem resolve:

> O banco de dados está sem espaço para gravar: o log de transações do SQL Server encheu. Nada foi gravado. Peça ao administrador do SQL Server para fazer o backup do log ou mudar o banco para o modo de recuperação SIMPLE (veja o manual de instalação, "Backup do log de transações"). Depois, tente de novo.

O disco ou o arquivo de dados cheio também têm mensagem própria. Em **Administração › Erros** continua o erro original, para o suporte.

### O instalador avisa sobre o modo de recuperação

Ao configurar o banco, o instalador confere se ele está no modo **FULL** sem backup do log nas últimas 24 horas. Se estiver, mostra um aviso ao final. A instalação segue normalmente, porque a escolha do modo é do administrador do banco.

### Grade de Conexos: filtro e totais da coluna "Participante original"

**Antes.** Na coluna **Participante original** (1.3.0), abrir o filtro dava erro, e os totalizadores do rodapé também. Os erros de 21/10/2026 em Administração › Erros ("Cannot use an aggregate or a subquery…") são esse caso.

**Agora.** O filtro lista os valores e os totais aparecem, como nas outras colunas.

### Grade de Conexos: limite de linhas por pedido

O servidor passa a entregar no máximo 20 mil linhas da grade por pedido, o maior bloco que a tela usa. Antes ele aceitava pedir a base inteira de uma vez, e uma resposta desse tamanho passaria do limite do servidor ("Invalid string length"). O "Todos" e a exportação continuam iguais, porque já pedem em blocos.

Esse erro aparece no registro do serviço do cliente, mas é anterior à 1.1.13. Vem da planilha de inconsistências, que naquela época voltava inteira numa resposta só e foi corrigida na 1.1.13.

---

## Como atualizar

1. Confirme com o administrador do SQL Server que o log foi liberado ("Antes de atualizar").
2. Copie o arquivo sgconexos-setup-1.4.1.exe para o servidor.
3. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. Se aparecer o aviso do log de transações, repasse-o ao administrador do SQL Server.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.1".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que fazer depois de atualizar

1. **Conferência de 26/10.** Ela aparece como interrompida. Faça uma conferência nova.
2. **Importação.** O envio da planilha de 26/10 às 13:40 falhou por causa do log cheio e não gravou nada. Envie a planilha de novo.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.1".
- [ ] A conferência de 26/10 aparece como interrompida, e uma conferência nova vai até o fim.
- [ ] O filtro da coluna Participante original abre e lista os valores.
- [ ] Administração › Erros não registra novo "transaction log … is full".

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Conferência e carga corrigida presas há 2 horas: gravadas como interrompidas, área temporária apagada; a conferência de agora há pouco fica intacta (script novo, contra o banco) | Aprovado |
| Erro 9002 do SQL Server (log cheio), com o texto real do cliente: vira a mensagem em português; conferência que nem gravou o erro aparece como interrompida com o motivo (testes automáticos) | Aprovado |
| Instalador: banco no modo FULL mostra o aviso, no SIMPLE não (banco de testes) | Aprovado |
| Filtro e totalizador da coluna Participante original: o SQL antigo reproduz o erro do cliente, o novo responde; pela aplicação, com login e as mesmas chamadas da tela | Aprovado |
| Conferência de ponta a ponta no banco de testes, com divergências plantadas | Aprovado |
| Testes automáticos, checagem de tipos, lint e compilação de produção | Aprovado |
