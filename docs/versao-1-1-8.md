# Versão 1.1.8

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.8 |
| Data | 6 de outubro de 2026 |
| Substitui | 1.1.7 |
| Instalador | sgconexos-setup-1.1.8.exe |
| Migração de banco | Sim: 022 e 023, leves (uma tabela nova e um ajuste nos valores do contrato de venda). O instalador faz backup do banco antes. |
| Recálculo depois da atualização | Sim, automático: no primeiro acesso, o sistema recalcula as colunas calculadas de todos os conexos. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão faz as colunas calculadas guardarem o valor cheio, sem arredondar cada etapa, e com isso os totais passam a bater com a planilha de conferência do cliente. Ela também melhora o filtro (números pelas casas digitadas e prévia nos filtros de texto), permite copiar e colar linhas inteiras na grade, corrige o Ctrl+Z quando há filtro e libera colar dados de outra planilha no modelo de importação.

---

## O que mudou

### Colunas calculadas guardam o valor cheio

**O problema.** O sistema arredondava para centavos cada etapa do cálculo (valor bruto, valor líquido, cada parcela de venda e de reexibição, os totais, a variação). A planilha de conferência do cliente guarda o valor com todas as casas e só arredonda ao exibir. Numa carga de 70 conexos de venda, os totais do sistema ficavam alguns centavos abaixo dos da planilha.

**O que mudou.**

- Nenhuma etapa é arredondada. Cada coluna calculada guarda o valor cheio, com até 10 casas decimais.
- A grade continua **exibindo** 2 casas. A barra de valor, acima da grade, mostra o valor com todas as casas.
- Os totalizadores do rodapé somam os valores cheios.
- A exportação para Excel leva o valor cheio.
- O cadastro do contrato de venda segue a mesma regra: Valor bruto e Valor líquido deixam de ser arredondados.

**Resultado.** As 70 linhas da conferência foram recalculadas com a regra nova. Total a Pagar – Venda, Valor Atualizado – Venda, D.C. Original e D.C. em Aberto ficaram iguais aos da planilha do cliente, linha a linha e no total.

Como cada linha é guardada com todas as casas, a soma dos valores exibidos (2 casas) pode diferir em alguns centavos do total exibido. É o mesmo comportamento da planilha.

### Filtro de número pelas casas digitadas

Com o valor cheio, um filtro "igual a 2315,04" deixaria de encontrar 2.315,0419. A regra passou a ser: **o valor é cortado na quantidade de casas que você digitou**, sem arredondar, e só então comparado. Vale para todos os operadores (igual, diferente, maior, menor, entre).

| Valor gravado | Filtro | Resultado |
|---|---|---|
| 2.315,0419620583 | = 2315 | encontra |
| 2.315,0419620583 | = 2315,04 | encontra |
| 2.315,0419620583 | = 2315,041 | encontra |
| 2.315,0419620583 | = 2315,045 | não encontra |
| 2.315,0419620583 | > 2315,04 | não encontra (2315,04 não é maior que 2315,04) |

Cada casa a mais que você digita só estreita o resultado. No "entre", cada limite usa as próprias casas.

### Prévia nos Filtros de texto

Em "Filtros de texto" (Contém, Começa com, Igual…), enquanto você digita, o painel mostra:

- quantos valores e quantas linhas atendem ("16 valores · 27 linhas atendem");
- a lista dos valores, com a quantidade de linhas de cada um e o trecho digitado destacado.

A grade só muda quando você clica em **Aplicar**, como na pesquisa da lista de valores. Vale também para duas condições combinadas (E/OU).

### Copiar e colar linhas inteiras

À esquerda da grade há uma **faixa com o número de cada linha**, como no Excel.

- **Clique** no número seleciona a linha inteira (todas as colunas visíveis).
- **Shift+clique** ou arrastar sobre os números seleciona um bloco de linhas.
- **Ctrl+clique** soma ou tira uma linha da seleção.
- **Shift+Espaço** seleciona a linha da célula ativa.
- O **#** no canto seleciona todas as linhas da tela.

Com as linhas selecionadas:

- **Ctrl+C** copia as linhas, com todas as colunas visíveis, no formato do Excel.
- **Ctrl+V** cola a partir da linha selecionada, uma linha copiada por linha da grade. Só as colunas editáveis são gravadas. ID e colunas calculadas são pulados, e o aviso diz quantas células ficaram de fora.
- Um **Ctrl+Z** desfaz a colagem inteira.

Atenção: colar linhas grava em **toda** coluna editável visível, inclusive nas que pertencem a um cadastro (obra, contrato, pessoa), e com elas em todos os conexos que usam aquele cadastro. Para colar só alguns campos, oculte as outras colunas antes ou selecione apenas as células desejadas. Acima de 100 células o sistema pede confirmação.

### Ctrl+Z quando há filtro

**O problema.** Com um filtro aplicado, alterar uma célula de forma que a linha deixasse de atender ao filtro fazia a linha sumir da grade. O Ctrl+Z não desfazia a alteração e também não avisava nada.

**O que mudou.**

- O Ctrl+Z desfaz a alteração mesmo com a linha fora da tela, e a linha volta a aparecer no filtro.
- Quando uma edição tira a linha do filtro, aparece o aviso "O conexo N não atende mais ao filtro e saiu da lista", com o botão **Desfazer**.

### Colar dados de outra planilha no modelo de importação

**O problema.** As colunas calculadas da planilha exportada eram travadas. Colar um bloco de colunas que passasse por uma delas era recusado inteiro pelo Excel ("A célula ou gráfico que você está tentando alterar está em uma planilha protegida"). A planilha de conferência do cliente tem as colunas calculadas no meio, na mesma ordem do modelo.

**O que mudou.**

- Nas duas planilhas ("Modelo em branco" e "Dados atuais"), as colunas calculadas aceitam colar na área de dados. Elas aparecem com listras e uma nota no cabeçalho.
- O cabeçalho continua travado e, na planilha "Dados atuais", a coluna ID também.
- O valor colado numa coluna calculada é **ignorado** na importação, porque o sistema calcula essas colunas. A conferência mostra um aviso por coluna, e depois da carga fica uma pendência por coluna, não uma por linha.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.8.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.7 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz backup do banco de dados, aplica as migrações 022 e 023, substitui os arquivos e sobe o serviço novamente.
7. Abra o sistema. **No primeiro acesso, o sistema começa a recalcular as colunas calculadas de todos os conexos**, em segundo plano. A tela funciona normalmente durante o recálculo; os conexos ainda não recalculados mostram o valor arredondado da versão anterior até ele terminar.
8. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.8".

**Tempo:** as migrações levam segundos. O recálculo leva cerca de 1 segundo por 2 mil conexos na base de testes; em bases grandes, alguns minutos. O andamento fica no log do serviço ("recalculando todos os conexos" e, ao final, quantos foram recalculados).

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca e os totais só ficam definitivos depois do recálculo.

Quem ainda estiver na 1.1.6 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

### Valores do contrato de venda

A migração 023 refaz o Valor bruto e o Valor líquido gravados nos contratos de venda, sem arredondar. Ela só altera o valor quando o gravado é exatamente o arredondamento da conta, ou seja, quando foi o próprio sistema que o produziu. Qualquer valor diferente disso fica como está.

---

## O que conferir depois de atualizar

- [ ] Depois do recálculo, conferir o D.C. Original de uma carga conhecida contra a planilha de conferência.
- [ ] Clicar numa célula calculada e conferir, na barra de valor, o valor com todas as casas.
- [ ] Filtrar uma coluna de valor com "igual a" e 2 casas, e conferir que encontra o valor exibido.
- [ ] Em "Filtros de texto", digitar parte de um nome e conferir a prévia antes de aplicar.
- [ ] Selecionar duas linhas pela faixa de números, copiar para o Excel e de volta, e desfazer com Ctrl+Z.
- [ ] Com um filtro aplicado, alterar uma célula de modo que a linha saia do filtro, conferir o aviso e desfazer com Ctrl+Z.
- [ ] Exportar o modelo em branco e colar nele um bloco da planilha de conferência que atravesse colunas calculadas.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Conferência do cliente (70 conexos de venda) recalculada com a regra nova | Total a Pagar – Venda, Valor Atualizado – Venda, D.C. Original e D.C. em Aberto iguais aos da planilha (diferença menor que 0,0000000001 por linha) |
| Paridade do cálculo entre a tela e o banco, em todos os conexos da base de testes | Exata, 32.433 comparações |
| Recálculo automático depois da migração | Aprovado: pedido atendido e apagado, 1.707 conexos em 1 segundo |
| Filtro de número pelas casas digitadas (igual, diferente, maior, menor, entre) | 10 casos aprovados no banco |
| Teste de navegador da 1.1.8: Ctrl+Z com filtro e aviso, prévia dos filtros de texto, faixa de números, copiar e colar linhas, Shift+Espaço | 17 conferências aprovadas, em duas execuções seguidas |
| Teste de navegador da grade da 1.1.7 (filtros, seleção, copiar/colar, desfazer, ocultar, CPF) | 23 conferências aprovadas |
| Planilha exportada (proteção, colunas calculadas destravadas, cabeçalho e ID travados, precisão) | Aprovada |
| Colar no Excel, nas duas planilhas, um bloco de 6 colunas da conferência que atravessa colunas calculadas | Aceito; colar sobre o cabeçalho e editar o ID continuam recusados |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, checagem de tipos, lint e compilação de produção.
