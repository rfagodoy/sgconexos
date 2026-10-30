# Versão 1.4.7

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.7 |
| Data | 29 de outubro de 2026 |
| Substitui | 1.4.6 |
| Instalador | sgconexos-setup-1.4.7.exe |
| Migração de banco | **Sim** (041 e 042). O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | **Sim, automático.** No primeiro acesso o sistema recalcula todos os conexos em segundo plano, por causa da regra do Diretor de "Os Dez Mandamentos - Filme". |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz quatro mudanças: o sistema fica **só para consulta** enquanto uma importação está em andamento; o **filtro de valores** passa dos 1.000 primeiros; o botão **Zerar os dados da carga**; e a regra do **Diretor de "Os Dez Mandamentos - Filme"**.

---

## O que muda

### O sistema fica só para consulta durante a importação

**Antes (até a 1.4.6).** Enquanto uma carga estava sendo conferida ou aplicada, os outros usuários continuavam editando conexos, contratos, produtos e pessoas. Isso trazia três problemas:

- a análise da carga compara a planilha com o banco no momento em que é feita; uma edição feita depois podia ser sobrescrita pela carga sem ninguém ver;
- o Desfazer da carga devolve o estado de antes dela, e apagaria junto o que os usuários alteraram nesse meio-tempo;
- a Conferência com o SharePoint passava a comparar valores que mudavam durante a própria conferência.

**Agora.** Do envio da planilha até a carga ser aplicada, cancelada ou desfeita, **ninguém grava dados**, nem quem está importando:

- **Faixa no topo de todas as telas**, discreta: "Importação em andamento por *nome* desde *hora* — sistema disponível só para consulta". Ela aparece e some sozinha, sem precisar recarregar a página.
- **Tela de Conexos**: a grade fica só para leitura, e os botões de edição (desfazer, trocar participante, colar como novas linhas) somem enquanto a importação durar.
- **Cadastros** (Pessoas, Contratos, Produtos e os cadastros de apoio, como Funções, Países e Moedas): os botões de incluir, alterar e excluir somem.
- **Quem estava no meio de um formulário** não perde o que digitou. Ao salvar, recebe o aviso "Importação em andamento por… a alteração não foi gravada" e pode salvar de novo quando a importação terminar.
- **Continuam liberados**: consultar, filtrar, exportar, mostrar e esconder colunas, as visões e a Administração (usuários, perfis, configurações).

A regra vale no servidor, e não só na tela: uma gravação que chegue por qualquer caminho durante a importação é recusada.

### Filtro com mais de 1.000 valores

**Antes.** A lista de valores do filtro mostrava os primeiros 1.000 valores e parava. Além disso, numa coluna com mais valores que isso, **desmarcar um único valor escondia da grade todas as linhas dos valores que a lista não mostrou**, sem nenhum aviso.

**Agora.**

- Ao rolar até o fim da lista, os próximos 1.000 valores são carregados sozinhos (há também o botão "Carregar mais valores").
- Numa lista que ainda não trouxe todos os valores, desmarcar valores grava o filtro como **"todos, exceto os desmarcados"**. A etiqueta acima da grade mostra assim, por exemplo "Participante: todos, exceto Fulano". Os valores que a lista não chegou a mostrar continuam aparecendo na grade.
- "(Selecionar tudo)" sem pesquisa vale para todos os valores da coluna, inclusive os que ainda não foram carregados.
- Com pesquisa, o filtro continua sendo os resultados marcados, como no Excel. Se a pesquisa trouxer mais de 1.000 resultados, a lista avisa que só os carregados entram no filtro.

### Zerar os dados da carga

Em **Administração › Importação** há o botão **Zerar os dados da carga**. Ele apaga tudo o que a carga cria (conexos, auditoria, histórico de importações, conferências, contratos, produtos, elenco, licenciamentos, reexibições e pessoas), para refazer a carga do zero sem as pessoas que as cargas interrompidas da 1.4.3 e da 1.4.4 deixaram no cadastro.

- **Mantém**: usuários e perfis, os cadastros de apoio (funções, países, moedas, índices, orçamento, origens, situações, tipos), colunas do usuário, visões, preferências e configurações.
- **Antes de apagar, faz um backup do banco.** Se o backup falhar, nada é apagado.
- Pede a confirmação digitada, roda em segundo plano e **trava a importação** enquanto roda.
- **Roda uma vez só.** Depois de concluído, o botão some e nenhuma atualização o repete. Ele não roda na instalação: só quando um administrador clicar.

### Diretor de "Os Dez Mandamentos - Filme"

Na planilha do cliente, o **Valor a Pagar - Venda (Dir / Criação)** de Diretor e Diretora da obra "Os Dez Mandamentos - Filme" usa o **Perc. Calculado**, como a função "Base elenco". O sistema pagava o percentual cheio, como qualquer direção (no conexo 47295: R$ 166.082,75 no sistema contra R$ 28.826,77 na planilha). Agora segue a planilha.

A regra vale só para o nome exato "Os Dez Mandamentos - Filme" e para as funções Diretor e Diretora. **Em aberto com o cliente**: se "Os Dez Mandamentos - Filme - Exibido como Especial de Fim de Ano" e o Co-Diretor também entram.

---

## O que acontece com os dados na atualização

- **Migração 041**: deixa o pedido de recálculo. No primeiro acesso depois da atualização, o sistema recalcula todos os conexos em segundo plano. Só os conexos de Diretor/Diretora de "Os Dez Mandamentos - Filme" mudam de valor.
- **Migração 042**: cria a tabela que registra que o Zerar os dados da carga já foi usado. Não apaga nada.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.7.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.7".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.7".
- [ ] No conexo 47295, o Valor a Pagar - Venda (Dir / Criação) bate com a planilha (R$ 28.826,77), depois que o recálculo terminar.
- [ ] Com uma importação em andamento, outro usuário vê a faixa no topo, a grade de Conexos não deixa editar, e a faixa some quando a carga termina.
- [ ] No filtro da coluna ID (ou de outra coluna com mais de 1.000 valores), rolar a lista até o fim carrega mais valores; desmarcar um valor e aplicar esconde só as linhas daquele valor.
- [ ] Em Administração › Importação aparece o cartão "Zerar os dados da carga".

---

## Ordem sugerida no cliente

1. Instalar a 1.4.7.
2. Em Administração › Importação, usar **Zerar os dados da carga**.
3. Refazer a carga.
4. Rodar a Conferência com o SharePoint.
