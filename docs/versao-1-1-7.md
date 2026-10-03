# Versão 1.1.7

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.7 |
| Data | 3 de outubro de 2026 |
| Substitui | 1.1.6 |
| Instalador | sgconexos-setup-1.1.7.exe |
| Migração de banco | Sim: 021, leve (uma tabela nova e um ajuste no contador de IDs). O instalador faz backup do banco antes. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão faz a grade de Conexos funcionar como o Excel: selecionar intervalos e colunas inteiras, copiar e colar, desfazer, filtrar por lista de valores e ocultar colunas sem alterar a visão. Ela também libera a edição dos dados de pessoa e das partes do contrato, mostra todas as inconsistências da importação de uma vez e corrige a numeração dos conexos importados sem ID.

---

## O que mudou

### Filtro com lista de valores

- O filtro da coluna abre com a **lista dos valores** que a coluna tem, cada um com a quantidade de linhas, como no Excel.
- A **pesquisa** filtra a lista enquanto você digita. A grade só muda quando você clica em **Aplicar**.
- "(Selecionar tudo)" marca ou desmarca a lista inteira. Com uma pesquisa digitada, marca só os resultados dela.
- "(Vazias)" filtra as células em branco.
- Nas colunas de data, os valores vêm agrupados por ano.
- A lista respeita os filtros das outras colunas e mostra os primeiros 1.000 valores. Para os demais, use a pesquisa.
- As condições de antes (Contém, Entre, Maior que…) continuam disponíveis em "Filtros de texto", "Filtros de número" ou "Filtros de data".
- As colunas de lista do sistema, como Tipo de obra, deixam de mostrar "Sem opções" no filtro.

### O painel do filtro cabe na tela

**O problema.** O painel crescia a cada condição acrescentada e a segunda condição saía da tela, sem como preenchê-la.

**O que mudou.** O painel fica limitado à altura da tela: o miolo rola, e os botões Limpar e Aplicar ficam sempre visíveis embaixo. O bloco "Totalizar no rodapé" começa recolhido.

### Coluna filtrada em destaque

- O cabeçalho da coluna filtrada fica azul e sublinhado, e o funil mostra o número de valores ou condições do filtro.
- Acima da grade aparece uma etiqueta para cada filtro, com o que está filtrado ("Tipo de obra: Novela, Série"). Clicar na etiqueta abre o filtro da coluna; o ✕ tira só aquele filtro. Com mais de um filtro, aparece "Limpar todos os filtros".

### Seleção como no Excel

- **Clicar no nome da coluna seleciona a coluna inteira** (as linhas carregadas na tela). Ctrl+clique soma colunas à seleção e Shift+clique seleciona um intervalo de colunas.
- **Ordenar** passou para a setinha ao lado do nome, que aparece ao passar o mouse e fica fixa quando a coluna está ordenada. Também está no menu do botão direito e no painel do filtro.
- **Intervalo de células:** arraste com o mouse, use Shift+clique ou Shift+setas. Ctrl+A seleciona a grade inteira e Esc desfaz a seleção.
- A barra inferior mostra **Contagem, Soma e Média** da seleção.

### Copiar e colar (Ctrl+C, Ctrl+V)

- Ctrl+C copia a seleção no formato do Excel e Ctrl+V cola a partir da célula selecionada, nos dois sentidos: da grade para o Excel e do Excel para a grade.
- Um valor só, colado sobre várias células selecionadas, preenche todas.
- Uma coluna copiada pode ser colada em outra coluna selecionada.
- O que não pode ser gravado é pulado, e um aviso diz quantas células ficaram de fora e por quê:
  - célula calculada ou só de leitura;
  - célula que outra pessoa está editando;
  - valor que não serve à coluna, como texto numa coluna de número.
- Acima de 100 células, o sistema pede confirmação antes de gravar.
- Colar numa coluna de cadastro (obra, contrato, pessoa) altera o cadastro, e com ele todos os conexos que o usam.

### Desfazer (Ctrl+Z) e refazer (Ctrl+Y)

- Ctrl+Z desfaz a última ação, quantas vezes for preciso; Ctrl+Y (ou Ctrl+Shift+Z) refaz.
- Uma colagem inteira conta como uma ação só.
- Se outra pessoa alterou uma célula depois, essa célula não é desfeita, e o aviso diz quantas ficaram assim.
- O histórico vale enquanto a página estiver aberta. Para desfazer uma importação, continue usando Auditoria → Desfazer.

### Ocultar e reexibir colunas sem alterar a visão

- Com o botão direito no cabeçalho, **Ocultar coluna** esconde a coluna, ou as colunas selecionadas. A visão não fica "(alterada)" e não pede para salvar uma visão nova.
- No lugar da coluna escondida aparece uma faixa listrada. Clicar nela traz a coluna de volta.
- Para reexibir também há o menu do botão direito: selecione as colunas vizinhas e escolha **Reexibir**. A etiqueta "N colunas ocultas por você", acima da grade, traz todas de volta de uma vez.
- As colunas ocultas são lembradas para cada usuário e cada visão.

### Mais campos editáveis na grade

**Os campos de pessoa** do Participante e da Contratada passam a ser editáveis para quem tem permissão de alterar Pessoas:
- CPF, CNPJ e nº de identificação;
- código SAP e e-mail;
- data de nascimento e falecido;
- telefones e tipo de cadastro.

As regras de gravação desses campos:
- A alteração grava no **cadastro da pessoa** e vale para todos os conexos dela. A barra de valor avisa isso antes de editar.
- CPF e CNPJ têm os dígitos verificadores conferidos.
- Um CPF ou CNPJ que já pertence a outra pessoa é recusado, com o nome dela.

**Cliente, Contratada e Interveniente** passam a ser escolhidos numa lista de pessoas, com pesquisa. A troca vale para o contrato inteiro.

**Os tipos de contrato** (serviços artísticos e venda) também passam a ser editáveis.

Essas três últimas edições exigem a permissão de alterar Contratos.

**As colunas criadas no gerenciador de colunas** passam a ser editáveis na grade. Antes não eram.

### Conferência da importação mostra tudo de uma vez

**O problema.** Algumas verificações só aconteciam depois de clicar em Aplicar, e cada importação mostrava um problema novo.

**O que mudou.**

- **Funções novas sem "Considerar função":** aparecem todas na conferência, com as linhas de cada uma, e continuam impedindo a carga.
- **Novos itens na conferência:**
  - valor que não é número;
  - data inválida;
  - coluna calculada preenchida.

  Cada um vem com os valores e as linhas.
- **A lista aparece mesmo quando há bloqueio.** O bloqueio fica em cima, e o resto continua visível abaixo.
- **A planilha de inconsistências** traz todos esses itens.

### Numeração dos conexos importados sem ID

**O problema.** A importação sem ID não continuava do último ID da tela. O contador de IDs só andava para frente: os números de uma carga desfeita ficavam gastos, e a carga seguinte pulava essa faixa. O contador também pulava até cerca de 50 números quando o servidor do banco reiniciava.

**A regra, a partir desta versão:**

| Situação | O que acontece |
|---|---|
| Importação com a coluna ID vazia | Continua do último ID + 1, na ordem das linhas da planilha |
| Importação desfeita | Os números voltam e a próxima carga os reaproveita |
| Conexo excluído (na tela, ou ao gerar de novo os conexos de uma obra) | O número nunca volta |
| Planilha que traz o ID de um conexo excluído | A conferência avisa e a linha é recusada |

Também foi corrigido um caso antigo: numa planilha que misturava linhas com e sem ID, as linhas sem ID podiam receber um número informado mais abaixo na mesma planilha.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.7.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.6 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz backup do banco de dados, aplica a migração 021, substitui os arquivos e sobe o serviço novamente.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.7".

**Tempo:** a migração 021 cria uma tabela vazia e leva segundos.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

Quem ainda estiver na 1.1.5 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

### Conexos excluídos antes desta versão

Até a 1.1.6 o sistema não registrava os números dos conexos excluídos. Se um conexo excluído antes desta atualização era o último da lista, o número dele pode ser reaproveitado uma vez pela próxima importação sem ID. Os excluídos a partir da 1.1.7 ficam registrados e não voltam.

---

## O que conferir depois de atualizar

- [ ] Abrir o filtro de uma coluna, pesquisar um valor, marcar e aplicar. Conferir a etiqueta acima da grade e o cabeçalho em destaque.
- [ ] Criar um filtro com três ou mais condições e conferir que o botão Aplicar continua visível.
- [ ] Clicar no nome de uma coluna (seleciona) e na setinha ao lado (ordena).
- [ ] Copiar um bloco de células da grade para o Excel e de volta, e desfazer com Ctrl+Z.
- [ ] Ocultar uma coluna pelo botão direito e reexibi-la pela faixa listrada.
- [ ] Editar o CPF de um participante e conferir o aviso da barra de valor.
- [ ] Importar uma planilha sem ID e conferir que os conexos começam no último ID da tela + 1.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Teste de navegador da grade (filtro com 4 condições, lista de valores de texto, número e data, destaque e etiqueta, seleção de coluna, copiar/colar com gravação no banco, Ctrl+Z, ocultar e reexibir, CPF editável) | 23 conferências aprovadas |
| Regras de copiar e colar (formato do Excel, números, datas, listas, desfazer) | 24 conferências aprovadas |
| Edição de cadastros pela grade (CPF inválido, CPF de outra pessoa, troca de contratada, tipo de contrato), com restauração dos dados | 30 conferências aprovadas |
| Conferência da importação com todos os problemas numa planilha só, inclusive 50 mil linhas | 16 conferências aprovadas; 17 segundos para 50 mil linhas |
| Numeração: carga sem ID, carga desfeita, conexo excluído, ID de excluído informado | 5 conferências aprovadas |
| Roteiros de tela: telas, presença, colar, gerenciador de colunas | Aprovados |
| ID informado na importação | Aprovado |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, checagem de tipos, lint e compilação de produção.

O roteiro da grade (`verificar-grade-e2e`) para na ordenação por Papel, como na versão anterior, porque os conexos da base de testes não têm Papel preenchido.
