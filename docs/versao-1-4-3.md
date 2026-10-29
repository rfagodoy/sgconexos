# Versão 1.4.3

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.3 |
| Data | 29 de outubro de 2026 |
| Substitui | 1.4.2 |
| Instalador | sgconexos-setup-1.4.3.exe |
| Migração de banco | Não. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. O desfazer automático da carga presa recalcula por conta própria. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão nasce da madrugada de 29/10/2026. A carga "Carga 167912 - 21.10.2026 - corrigida.xlsx", iniciada às **00:04:11**, parou no meio: o servidor de banco **RRDVHOA0301** deixou de aceitar conexões por alguns minutos. A Administração › Erros mostra a falha entre 00:27 e 00:30:

> Failed to connect to RRDVHOA0301:1433 - Could not connect (sequence)

Em seguida o **Desfazer** também falhou, porque o banco ainda estava fora do ar, e a importação ficou bloqueada para todos.

A 1.4.3 faz o sistema **esperar o banco voltar** em vez de falhar na hora. Quando mesmo assim uma carga cai no meio, o sistema **desfaz sozinho** o que ela gravou e libera a importação para uma carga nova.

---

## O que muda

### O banco fora do ar por alguns minutos não derruba mais a carga nem a tela

**Antes.** Qualquer instrução que não conseguia conexão com o banco falhava na hora. Bastava o SQL Server ficar alguns segundos sem responder (reinício, atualização do Windows, queda de rede) para a carga parar no meio, o registro da falha se perder e o Desfazer falhar junto.

**Agora.** Quando o sistema não consegue conexão, ele espera e tenta de novo: 1 s, 2 s, 4 s… até 30 s entre tentativas.

- **Aplicação de carga e desfazer** esperam até **30 minutos** por instrução. Se o banco volta nesse prazo, a carga segue de onde estava.
- **Telas** esperam até **20 segundos**. Depois disso mostram o erro, como antes. Ninguém fica olhando uma tela parada por muito tempo.

Só é repetida a instrução que **não chegou** ao banco. Se a conexão cai **no meio** de uma instrução, ela não é repetida, porque não há como saber se o banco chegou a gravar. Nesse caso a carga é dada como interrompida, e entra a mudança seguinte.

### Carga que caiu no meio é desfeita sozinha e a importação é liberada

**Antes.** Uma carga interrompida deixava dados pela metade e segurava a trava de importação sem prazo. Alguém precisava clicar em **Desfazer** na Auditoria. Se o Desfazer falhasse, a carga continuava presa e ninguém conseguia importar.

**Agora.** O próprio sistema desfaz a carga interrompida:

- desfaz o que ela gravou: apaga o que ela criou e devolve aos campos alterados o valor de antes, exatamente como o botão **Desfazer**;
- solta a trava, e o botão de importar volta para todos;
- marca a linha na Auditoria como **"Desfeita em … por SGConexos (automático)"**;
- registra o início e o fim no arquivo de log do dia.

Isso acontece em dois momentos:

1. **Na hora da queda**, logo depois de a carga ser dada como interrompida (e esperando o banco voltar, se for o caso).
2. **Numa verificação automática**, no máximo uma vez por minuto, enquanto alguém usa o sistema. Ela cobre o serviço reiniciado no meio de uma carga e a tentativa de desfazer que falhou de novo.

Enquanto o desfazer automático roda, a Auditoria diz: "Importação INTERROMPIDA… O sistema desfaz sozinho o que entrou, assim que o banco responder, e libera a importação." Uma carga grande leva alguns minutos para ser desfeita, porque o desfazer termina recalculando a base.

**O que fica de fora, de propósito:**

- **Carga já liberada por um administrador** em Administração › Importação. Depois dela outras cargas podem ter gravado, e devolver valores antigos atropelaria essas cargas.
- **Carga com conexos criados fora dela** que dependem de obra, contrato ou pessoa que ela criou. O desfazer recusa sem apagar nada, como o botão sempre fez. O motivo aparece na Auditoria e em Administração › Erros, e a carga continua bloqueando a importação até o suporte resolver.

### Um Desfazer de cada vez

**Antes.** Dois cliques em Desfazer na mesma carga rodavam os dois ao mesmo tempo. Foi o que aconteceu em 29/10: o primeiro falhou na tela e o segundo começou por cima.

**Agora.** Se a carga já está sendo desfeita, pelo sistema ou por outro clique, o botão responde: "Esta carga já está sendo desfeita (pelo sistema, depois da queda, ou por outro clique). Aguarde: a Auditoria mostra quando terminar."

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.3.exe para o servidor.
2. **Confirme que o SQL Server está no ar** e aceitando conexões.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.3".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que fazer depois de atualizar

1. **Carga de 29/10 às 00:04.** Não é preciso clicar em nada. Ao abrir o sistema, a verificação automática encontra essa carga, ainda interrompida e bloqueando a importação, e a desfaz. Acompanhe em Conexos › Auditoria: em alguns minutos a linha passa a mostrar "Desfeita em … por SGConexos (automático)", e o botão de importar volta a ficar disponível.
2. **Importar de novo** a planilha corrigida, de preferência fora do horário de uso.
3. Peça à TI do cliente para verificar **por que o SQL Server ficou fora do ar** entre cerca de 00:05 e 00:30 de 29/10 (log do SQL Server e Visualizador de Eventos do Windows no RRDVHOA0301). A 1.4.3 aguenta quedas de alguns minutos, mas a causa precisa ser tratada.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.3".
- [ ] Em poucos minutos, a carga de 29/10 às 00:04 aparece na Auditoria como "Desfeita em … por SGConexos (automático)".
- [ ] Administração › Importação mostra "Nenhuma importação em andamento".
- [ ] O botão de importar está disponível, e a planilha corrigida importa até o fim.
- [ ] Dois cliques seguidos em Desfazer numa mesma carga: o segundo responde "Esta carga já está sendo desfeita".

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Banco de teste desligado por 20 s durante uma consulta da aplicação: a consulta esperou e terminou quando o banco voltou | Aprovado |
| Banco de teste desligado durante uma consulta de tela: ela desistiu em cerca de 15 s com a mensagem de antes, sem derrubar o serviço | Aprovado |
| Só a falha de conexão é repetida; a queda no meio de uma instrução não é; a espera respeita o prazo e o teto de 30 s (teste novo) | Aprovado |
| Carga presa com trava sem fim e um cadastro criado por ela: a verificação automática desfaz, apaga o cadastro, solta a trava e marca a Auditoria como "SGConexos (automático)" (script novo, contra o banco) | Aprovado |
| Mesmo cenário no servidor compilado de produção, disparado por uma requisição comum | Aprovado |
| Um segundo desfazer da mesma carga é recusado enquanto o primeiro roda (mesmo script) | Aprovado |
| Testes automáticos, checagem de tipos, lint e compilação de produção | Aprovado |
