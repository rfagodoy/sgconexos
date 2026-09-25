# Versão 1.1.3

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.3 |
| Data | 25 de setembro de 2026 |
| Substitui | 1.1.2 |
| Instalador | sgconexos-setup-1.1.3.exe |
| Migração de banco | Não há migração nesta versão |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige dois defeitos vistos na homologação e melhora os avisos do sistema.

---

## O que mudou

### 1. A importação não fica mais presa ao fechar a conferência

**O problema.** Um usuário enviou uma planilha e clicou fora da janela de conferência. A janela fechou, mas a importação continuou reservada para ele: ninguém mais conseguia importar, e não havia como reabrir a conferência para confirmar. O botão "Cancelar" da própria janela tinha o mesmo defeito.

**A causa.** Fechar a janela, por qualquer caminho, só a escondia. A carga lida e a reserva do sistema continuavam no servidor, e a reserva levava até 15 minutos para cair sozinha.

**O que mudou.**

- **Clicar fora da janela e apertar Esc não a fecham mais.** Um clique sem querer custaria reenviar a planilha.
- **O X e o botão "Cancelar" cancelam de verdade.** A carga é descartada, o sistema fica livre na hora para os outros usuários, e aparece a mensagem "Importação cancelada. Nenhum dado foi alterado.".
- **Retomar a conferência.** Se a página for recarregada, a aba fechada ou a conexão cair durante a conferência, quem enviou a planilha passa a ver, ao lado de "Importar XLS", o aviso "Sua importação aguarda conferência", com dois botões:
  - **Retomar**: reabre a mesma conferência, sem reenviar o arquivo.
  - **Descartar**: cancela a carga e libera o sistema, sem precisar de um administrador.

  Os outros usuários continuam vendo "Importação em andamento", com o nome de quem está importando.
- **Uma pessoa não cancela mais a importação de outra**, nem uma importação que já começou a gravar.

Ao retomar depois de recarregar a página, a planilha não é anexada à Auditoria, porque o arquivo só existia no navegador. O nome e a impressão digital do arquivo continuam registrados, e a tela avisa isso.

### 2. O título das colunas não se embaralha mais com os valores

**O problema.** Na grade de Conexos, ao rolar para baixo, o valor da primeira linha aparecia através do título da coluna, e os dois textos se sobrepunham. No rodapé "Totais", o total de uma coluna aparecia apagado por trás das colunas fixas.

**A causa.** O cabeçalho era semitransparente e contava com um efeito de desfoque para esconder o que passava por baixo. Em alguns navegadores esse efeito não é aplicado. As colunas fixas do rodapé tinham o mesmo tipo de transparência.

**O que mudou.** O cabeçalho, as colunas fixas e o rodapé de totais passaram a ter fundo sólido. Duas situações do mesmo tipo, que ainda não tinham aparecido, foram corrigidas junto: a linha selecionada e a célula que está sendo gravada.

### 3. Os avisos podem ser fechados

Os avisos que aparecem no canto da tela (por exemplo, o resultado de uma importação) sumiam sozinhos depois de alguns segundos, sem opção de fechar antes. Agora, em todo o sistema:

- **Todo aviso tem um X** para fechar na hora.
- **Uma faixa fina embaixo do aviso mostra o tempo que falta.** Com o mouse sobre os avisos, o tempo para.
- **Avisos de erro ficam até serem fechados.** Uma mensagem como "a carga pode ter sido aplicada parcialmente" não pode sumir antes de ser lida.
- **"Fechar todas"** aparece quando há dois avisos ou mais.
- O aviso "Enviando planilha…" continua sem X: fechá-lo não cancelaria o envio.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.3.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.2 (ou anterior).
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente. São três cliques.
5. O instalador para o serviço, faz backup do banco de dados, substitui os arquivos e sobe o serviço novamente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.3".

**Antes de atualizar:** confirme que ninguém está com uma importação em conferência. Se alguém estiver, peça para confirmar ou cancelar antes.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

---

## O que conferir depois de atualizar

- [ ] Enviar uma planilha, clicar fora da janela de conferência e apertar Esc: a janela deve continuar aberta.
- [ ] Na janela de conferência, clicar em "Cancelar": deve aparecer "Importação cancelada" e o botão "Importar XLS" deve voltar a funcionar para todos.
- [ ] Enviar uma planilha, recarregar a página (F5) e usar "Retomar": a mesma conferência deve reabrir e a importação deve poder ser confirmada.
- [ ] Com dois usuários: enquanto um confere uma importação, o outro deve ver "Importação em andamento" e não deve ver "Retomar" nem "Descartar".
- [ ] Na grade de Conexos, rolar para baixo e para o lado: nenhum valor deve aparecer através dos títulos nem do rodapé "Totais".
- [ ] Depois de uma importação, fechar um aviso pelo X e conferir que um aviso de erro não some sozinho.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Trava de importação: corrida de 8 envios, cancelar e retomar | 19 conferências aprovadas, contra o banco |
| Conferência da importação pela tela: clique fora, Esc, X, Cancelar, F5 + Retomar + confirmar, Descartar | Aprovado no navegador |
| Superfícies fixas sem transparência (checagem nova, `check:sobreposicao`) | Aprovada; contra o código da 1.1.2 ela acusa os três defeitos |
| Avisos: X, pausa, erro fixo, "Fechar todas" | Aprovado no navegador |
| Bateria de testes de tela: colunas, login, telas, permissões ao vivo, colar, autorização, administração, concorrência e presença | 219 conferências aprovadas em 9 roteiros |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, checagem de tipos, análise estática e compilação de produção. O roteiro da grade não rodou, porque a base de testes está sem conexos.
