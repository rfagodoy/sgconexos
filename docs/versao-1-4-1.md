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

A 1.4.1 **libera o banco durante a própria atualização**: o instalador oferece passar o banco para o modo de recuperação SIMPLE, que é o que destrava o log. Ela também faz o sistema **explicar** o que houve e **não travar** se o banco recusar gravações de novo. E traz duas correções na grade de Conexos e a tela nova de **Trocar participante**.

---

## O log cheio é resolvido pelo instalador

Com o log cheio, nenhuma gravação passa, nem a da atualização. Por isso o instalador confere o banco **antes de gravar qualquer coisa**. Se ele estiver no modo FULL sem backup do log, aparece a pergunta:

> Passar o banco para o modo SIMPLE e liberar o log agora?

**Responda Sim.** O instalador passa o banco para o modo SIMPLE, libera o log, reduz o arquivo de log e segue a atualização normalmente. No modo SIMPLE o log se reaproveita sozinho e não enche mais.

**O que se perde:** nada do que existe hoje. O backup completo diário do SGConexos continua igual. O modo FULL só serviria para voltar o banco a um ponto exato no tempo, e isso depende do backup do log, que nunca foi feito nesse banco.

**Responda Não** apenas se o administrador do SQL Server for configurar o backup do log. Nesse caso, com o log cheio, a atualização do banco vai falhar até ele liberar o log.

A mudança usa o mesmo login do SGConexos no banco (`db_owner`). Não precisa do administrador do SQL Server.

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

### O instalador cuida do modo de recuperação

Ao configurar o banco, o instalador confere se ele está no modo **FULL** sem backup do log nas últimas 24 horas. Se estiver, pergunta se pode passar para o modo SIMPLE ("O log cheio é resolvido pelo instalador", acima). Se a resposta for Não, a instalação segue e mostra um aviso no final. Num banco em que o backup do log é feito, nada muda.

### Trocar participante: tela nova

A janela da troca foi redesenhada para deixar claro o que vai acontecer antes de gravar:

- **Sai → Entra** em dois cartões, com as iniciais de cada pessoa. A pessoa nova é escolhida no próprio cartão "Entra", e **Incluir nova pessoa** continua logo abaixo.
- **Motivo** em pílula, no mesmo formato do seletor de densidade, no lugar dos quatro cartões grandes.
- **Conexos** com a situação de cada um em selos: verde "Será trocado", âmbar "Pago · fica como está" e "Já é esta pessoa". Acima da lista aparecem as contagens. A chave **Trocar também o conexo já pago** fica dentro da lista, junto dos pagos.
- **Conexos futuros** viram uma chave liga/desliga, e não mais o quadro amarelo, que parecia um alerta.
- **O rodapé diz o que vai acontecer**, por exemplo "2 conexos passam de Vitor Hugo para Rafael, por cessão de direitos", ou por que ainda não dá ("Nenhum conexo será trocado: são todos pagos"). O botão mostra o número: **Trocar 2 conexos**.
- **A tela segue a densidade da grade** (Compacta, Média ou Alta), como as Conferências. Antes ela tinha um tamanho próprio e destoava da grade atrás.

As regras da troca não mudaram.

### Corrigir o nome do participante no cadastro

Na célula **Participante**, escolher outra pessoa da lista continua sendo **troca** só daquele conexo, com o motivo. Isso é o que acontece na cessão e na herança.

Corrigir a **grafia** do nome agora é uma ação à parte: **Corrigir o nome**, no rodapé da lista da célula, ao lado de "Incluir nova pessoa". Ela abre uma confirmação:

- com o nome atual e o campo do nome correto, já preenchido com o que foi digitado;
- com o impacto, antes de gravar. Por exemplo: "Vale para 37 conexos em 4 obras e para 2 contratos em que a pessoa é parte". O nome muda no Cadastro de Pessoas, e com ele em todos esses lugares;
- com um atalho **Trocar participante**, para quem percebe que na verdade é outra pessoa.

Se o nome novo já é de **outro** cadastro, a correção é recusada com a explicação. Nesse caso o conexo provavelmente é dessa outra pessoa, e o caminho é a troca. A busca da grade passa a encontrar os conexos pelo nome novo.

A correção pede a permissão de alterar Pessoas, a mesma dos outros campos do participante na grade (CPF, e-mail, telefones…). Esses campos continuam gravando só no cadastro, como antes.

### Grade de Conexos: filtro e totais da coluna "Participante original"

**Antes.** Na coluna **Participante original** (1.3.0), abrir o filtro dava erro, e os totalizadores do rodapé também. Os erros de 21/10/2026 em Administração › Erros ("Cannot use an aggregate or a subquery…") são esse caso.

**Agora.** O filtro lista os valores e os totais aparecem, como nas outras colunas.

### Grade de Conexos: limite de linhas por pedido

O servidor passa a entregar no máximo 20 mil linhas da grade por pedido, o maior bloco que a tela usa. Antes ele aceitava pedir a base inteira de uma vez, e uma resposta desse tamanho passaria do limite do servidor ("Invalid string length"). O "Todos" e a exportação continuam iguais, porque já pedem em blocos.

Esse erro aparece no registro do serviço do cliente, mas é anterior à 1.1.13. Vem da planilha de inconsistências, que naquela época voltava inteira numa resposta só e foi corrigida na 1.1.13.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.1.exe para o servidor.
2. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente. Quando aparecer a pergunta sobre o modo SIMPLE, responda **Sim**.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.1".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que fazer depois de atualizar

1. **Conferência de 26/10.** Ela aparece como interrompida. Faça uma conferência nova.
2. **Importação.** O envio da planilha de 26/10 às 13:40 falhou por causa do log cheio e não gravou nada. Envie a planilha de novo.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.1".
- [ ] O registro do instalador (`logs\instalacao-banco.log`) diz que o banco passou para o modo SIMPLE.
- [ ] A conferência de 26/10 aparece como interrompida, e uma conferência nova vai até o fim.
- [ ] O filtro da coluna Participante original abre e lista os valores.
- [ ] Trocar participante: com a grade em Compacta, a janela abre compacta, e o rodapé diz quantos conexos serão trocados.
- [ ] Na célula Participante, "Corrigir o nome" aparece no rodapé da lista e mostra o impacto antes de gravar.
- [ ] Administração › Erros não registra novo "transaction log … is full".

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Conferência e carga corrigida presas há 2 horas: gravadas como interrompidas, área temporária apagada; a conferência de agora há pouco fica intacta (script novo, contra o banco) | Aprovado |
| Erro 9002 do SQL Server (log cheio), com o texto real do cliente: vira a mensagem em português; conferência que nem gravou o erro aparece como interrompida com o motivo (testes automáticos) | Aprovado |
| Log CHEIO reproduzido num banco de testes (modo FULL, erro 9002 por LOG_BACKUP, como no cliente): o instalador para sem gravar e pergunta; com Sim, usando um login só `db_owner`, passa para SIMPLE, conclui a atualização e o banco volta a gravar (script novo) | Aprovado |
| Redução do arquivo de log: 1.200 MB para 1.051 MB | Aprovado |
| Banco no modo SIMPLE: nenhuma pergunta nem aviso | Aprovado |
| Filtro e totalizador da coluna Participante original: o SQL antigo reproduz o erro do cliente, o novo responde; pela aplicação, com login e as mesmas chamadas da tela | Aprovado |
| Conferência de ponta a ponta no banco de testes, com divergências plantadas | Aprovado |
| Trocar participante no navegador: pela célula, em lote e o histórico; a janela abre na densidade da grade (Compacta < Média < Alta) e o rodapé descreve a troca | Aprovado |
| Corrigir o nome no navegador: a célula abre a confirmação com o impacto, o cadastro e a grade mostram o nome novo, o participante do conexo não muda, e o nome de outro cadastro é recusado com a explicação | Aprovado |
| Testes automáticos, checagem de tipos, lint e compilação de produção | Aprovado |
