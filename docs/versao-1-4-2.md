# Versão 1.4.2

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.2 |
| Data | 28 de outubro de 2026 |
| Substitui | 1.4.1 |
| Instalador | sgconexos-setup-1.4.2.exe |
| Migração de banco | Não. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão nasce do teste de 28/10/2026. Na Auditoria, o **Desfazer** da carga de **26/10/2026 às 23:02:17** (planilha "Carga 167912 - 21.10.2026 - corrigida (1).xlsx") respondia:

> Esta carga ainda está sendo aplicada. Aguarde terminar para desfazer.

A carga não estava sendo aplicada. Ela parou no meio na noite em que o log de transações encheu, e o serviço foi reiniciado depois, na atualização para a 1.4.1. A 1.4.2 reconhece essa situação e libera o Desfazer. Ela também tira um aviso falso da importação, na coluna "Participante falecido", e corrige o erro "Maximum call stack size exceeded" ao gerar a planilha de carga corrigida.

---

## O que muda

### Carga que parou no meio sem registrar a falha pode ser desfeita

**Antes.** A aplicação de uma carga roda em segundo plano, dentro do serviço. Se ela falha, o próprio serviço marca a carga como interrompida e a Auditoria diz "Importação INTERROMPIDA… Use Desfazer". Esse registro, porém, só acontecia se o serviço continuasse vivo e se o banco aceitasse a gravação. Quando o serviço era reiniciado no meio, ou o banco recusava gravações (log cheio), a carga ficava **"em andamento" para sempre**:

- a Auditoria mostrava "Importação em andamento" e "0 conexo(s)";
- o **Desfazer** recusava, porque a carga parecia ainda estar gravando;
- o **Liberar importação**, em Administração, só soltava a trava, e o Desfazer continuava recusando.

Não havia saída pela tela.

**Agora.** O serviço sabe quais cargas está aplicando naquele momento. Uma carga "em andamento" que ele não está aplicando parou, e passa a ser tratada como **interrompida**, do mesmo jeito que uma falha registrada:

- a Auditoria troca "Importação em andamento" por "Importação INTERROMPIDA: o processo que aplicava esta carga parou antes de terminar… Use Desfazer para reverter o que entrou.";
- o **Desfazer** funciona normalmente;
- a importação continua **bloqueada** para todos até o Desfazer, que solta a trava ao terminar. Nenhuma carga nova entra por cima de dado parcial.

O reconhecimento acontece sozinho, na primeira vez em que alguém abre a tela de Conexos, a Administração ou clica em Desfazer. Uma carga que está de fato sendo aplicada não é afetada.

### Importação: "Participante falecido" aceita o texto

**Antes.** No primeiro passo da importação, Conferir o layout da planilha, a coluna **Participante falecido** era acusada de conteúdo diferente do esperado: "deveria ter Sim ou Não, veio texto 'Falecida em 09/12/2016'".

**Agora.** A coluna é texto livre, como no Cadastro de Pessoas e na grade ("Falecido em 2024", "Titular falecido em 2025"…), e o assistente não a acusa mais. O que é gravado não mudou: o texto já entrava como estava.

### Planilha de carga corrigida com muitos pendentes

**Antes.** Numa Conferência com a base inteira pendente (167.850 conexos "sem motivo identificado"), gerar a planilha de carga corrigida parava com "A geração parou com um erro: Maximum call stack size exceeded". A aba "Correções" lista um conexo por linha, e a montagem dessa aba não aguentava esse tamanho.

**Agora.** A aba é montada com qualquer quantidade de linhas. A mesma correção vale para o desfazer de uma inclusão com milhares de conexos.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.2.exe para o servidor.
2. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.2".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que fazer depois de atualizar

1. **Espaço no banco.** Antes de desfazer, confirme que o banco está gravando normalmente (o log de transações de 26/10 foi liberado). O Desfazer de uma carga grande grava bastante.
2. **Carga de 26/10 às 23:02.** Em Conexos › Auditoria, clique em **Desfazer** na linha dessa carga. Ela já aparece como interrompida. Ao terminar, o Desfazer solta a trava e o botão de importar volta para todos; não é preciso liberar em Administração.
3. **Importar de novo,** se a carga ainda for necessária, com o banco no modo de recuperação SIMPLE (ou com o backup do log em dia). Uma carga de 167 mil linhas grava muito, e foi o log cheio que interrompeu esta.

Se o Desfazer responder "existem conexos criados fora dela que dependem de produtos, contratos ou pessoas que ela criou", a carga caiu no instante entre gravar um lote de conexos e registrar esse lote no rastro. Nada é apagado nesse caso. Fale com o suporte.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.2".
- [ ] Na Auditoria, a carga de 26/10 às 23:02 aparece como "Importação INTERROMPIDA", e não mais "em andamento".
- [ ] O Desfazer dessa carga conclui sem a mensagem "Esta carga ainda está sendo aplicada".
- [ ] Antes do Desfazer, Administração › Importação mostra a carga como ERRO_APLICACAO; depois dele, "Nenhuma importação em andamento".
- [ ] Uma planilha com texto em "Participante falecido" passa pelo Conferir o layout sem aviso nessa coluna.
- [ ] Na Conferência, "Gerar planilha corrigida" conclui mesmo com muitos conexos pendentes.
- [ ] Uma importação nova, enquanto está sendo aplicada, continua com o Desfazer recusado ("ainda está sendo aplicada").

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Carga "em andamento" sem processo, como a do cliente: passa a interrompida, a Auditoria troca o texto e a trava continua sem fim (script novo, contra o banco) | Aprovado |
| Carga que não está "em andamento" não é alterada (mesmo script) | Aprovado |
| "Participante falecido" (do participante e da contratada) não é mais conferido como Sim/Não; CPF e campos Sim/Não do usuário continuam conferidos (teste novo) | Aprovado |
| Aba "Correções" com 200.000 linhas: o código anterior reproduz o "Maximum call stack size exceeded" do cliente, o novo monta a aba (teste novo) | Aprovado |
| Testes automáticos, checagem de tipos, lint e compilação de produção | Aprovado |
