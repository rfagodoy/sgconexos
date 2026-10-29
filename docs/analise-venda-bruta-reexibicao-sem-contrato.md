# Venda Bruta numa reexibição sem contrato de venda

> **Decisão (29/10/2026):** a Venda Bruta passou a ser de **cada conexo**, em todos os casos, e não só quando não há contrato de venda. Foi entregue na **versão 1.4.6**. A sugestão abaixo, de usar a Venda Bruta do conexo só na falta de contrato, ficou como registro da análise.

## Resumo

| Item | Valor |
|---|---|
| Data | 29 de outubro de 2026 |
| Conexos | 194094 (Reis - 2ª Temporada - A Ingratidão) e 194095 (Reis - 3ª Temporada - A Rejeição) |
| Origem | Conferência com o SharePoint, motivo "Venda Bruta numa reexibição, sem contrato de venda" |
| Colunas divergentes | Valor Bruto - R$ e Valor Líquido - Repasse |
| Afeta o valor a pagar? | **Não.** O valor a pagar da reexibição é o mesmo no sistema e no SharePoint. |
| Versão analisada | 1.4.5 |

Na conferência com o SharePoint, dois conexos de reexibição de Reis mostram o Valor Bruto - R$ e o Valor Líquido - Repasse diferentes:

| Campo | 194094 (2ª Temporada) | 194095 (3ª Temporada) |
|---|---|---|
| Venda Bruta no sistema | em branco | em branco |
| Venda Bruta no SharePoint | -323,50 | -329,58 |
| Valor Bruto - R$ no sistema | 0,00 | 0,00 |
| Valor Bruto - R$ no SharePoint | -323,50 | -329,58 |
| Valor Líquido - Repasse no sistema | 0,00 | 0,00 |
| Valor Líquido - Repasse no SharePoint | -323,50 | -329,58 |

A diferença inteira vem da **Venda Bruta**: o SharePoint tem um valor, e o sistema não tem nenhum. Este documento explica por que isso acontece, por que hoje não é possível acertar o valor pela tela nem pela carga, e o que sugerimos fazer caso o cliente defina que esse campo precisa ser informado mesmo sem contrato de venda.

---

## Por que a divergência aparece

### Como os dois valores são calculados

As duas colunas divergentes não são digitadas: o sistema as calcula a partir de outros campos.

- **Valor Bruto - R$** = Venda Bruta × Taxa de Conversão
- **Valor Líquido - Repasse** = Valor Bruto - R$ − Deduções

Desses três insumos, a Taxa de Conversão e as Deduções são de cada conexo: saíram do contrato de venda na versão 1.3.0 e são informadas na tela de Conexos. **Só a Venda Bruta ainda vem do contrato de venda.**

Com a Venda Bruta em branco, o sistema calcula o Valor Bruto como zero, e o Valor Líquido também como zero, já que as Deduções desses conexos estão zeradas. O SharePoint calcula com a Venda Bruta que tem, por isso chega a -323,50 e -329,58.

### Onde o sistema guarda a Venda Bruta

O sistema guarda a Venda Bruta **no contrato de venda**, e não no conexo. Um contrato de venda (um licenciamento da obra para um cliente) vale para todos os conexos daquela venda. É natural que a Venda Bruta seja uma só para todos eles, e o sistema foi desenhado assim.

O conexo chega ao contrato de venda pelo **Instrumento de Licenciamento**:

- **Conexo de venda, com Instrumento de Licenciamento:** o sistema encontra o contrato e usa a Venda Bruta dele.
- **Conexo de reexibição, como o 194094 e o 194095:** não há venda, e por isso não há Instrumento de Licenciamento nem contrato de venda. O sistema não tem de onde tirar a Venda Bruta e a considera em branco.

Numa reexibição a Venda Bruta normalmente fica mesmo em branco, porque não houve venda. Mesmo quando ela existe, não entra no valor a pagar: o valor a pagar da reexibição é calculado sobre o % de reexibição e a retribuição do participante, e não sobre a Venda Bruta. **Por isso a divergência se limita ao Valor Bruto e ao Valor Líquido, e o valor a pagar é o mesmo nos dois lados.**

O SharePoint, ao contrário, guarda a Venda Bruta em cada linha, sem depender de contrato. Por isso consegue tê-la numa reexibição.

### Os valores do SharePoint merecem uma conferência

As Venda Brutas que o SharePoint tem para essas duas reexibições são **negativas** (-323,50 e -329,58) e, por inteiro, têm muitas casas decimais (-323,504347826126). Isso costuma indicar um rateio ou um estorno, e não uma venda. Recomendamos confirmar com quem mantém o SharePoint se esses valores estão corretos e se devem mesmo constar numa reexibição, antes de decidir pela correção sugerida abaixo.

---

## Por que não é possível alterar pela tela de Conexos

**Valor Bruto - R$ e Valor Líquido - Repasse** são colunas calculadas. Nenhuma coluna calculada aceita digitação: se aceitasse, o valor digitado deixaria de bater com a fórmula na primeira alteração de qualquer outro campo, e ninguém saberia qual dos dois está certo. Esses valores se corrigem pelos campos de que dependem, e no caso é a **Venda Bruta**.

**Venda Bruta.** A célula aparece como editável na tela de Conexos. Ao gravar, porém, o sistema procura o contrato de venda do conexo para guardar o valor nele. Num conexo de reexibição esse contrato não existe, e o valor digitado é **descartado sem aviso**: a célula volta a ficar em branco. Isso é um defeito da tela. Ela deveria, no mínimo, avisar que o valor não pôde ser gravado e por quê. A correção desse aviso faz parte da sugestão abaixo.

---

## Por que não é possível informar pela carga

Na importação a regra é a mesma. A linha da planilha cria o contrato de venda a partir do **Instrumento de Licenciamento**. Linha sem Instrumento não cria contrato de venda, e os campos que moram nele, entre eles a Venda Bruta, não têm onde ser gravados.

- **Até a versão 1.3.2**, esses valores eram descartados sem aviso. Foi o que aconteceu com essas duas linhas de Reis na carga de 21/10/2026, e também com 62 linhas de Sansão e Dalila.
- **Desde a versão 1.4.0**, a importação mostra, antes de aplicar, o aviso "linha(s) com dados do contrato de venda sem Instrumento de Licenciamento", com a orientação de preencher o Instrumento (se a linha é de uma venda) ou apagar os valores (se não é). Os valores continuam não sendo gravados.

Preencher um Instrumento de Licenciamento só para guardar a Venda Bruta de uma reexibição **não é recomendado**: criaria um contrato de venda que não existe, e o conexo passaria a ser tratado como venda.

---

## Sugestão de correção, caso a Venda Bruta precise ser informada sem contrato de venda

Se o cliente definir que a Venda Bruta precisa constar mesmo em conexo sem contrato de venda, sugerimos o seguinte.

### A regra

**Cada conexo passa a poder ter a sua própria Venda Bruta, usada somente quando ele não tem contrato de venda.**

- **Conexo com contrato de venda:** nada muda. A Venda Bruta continua sendo a do contrato, a mesma para todos os conexos daquela venda.
- **Conexo sem contrato de venda:** a Venda Bruta é a do próprio conexo. O Valor Bruto - R$ e o Valor Líquido - Repasse passam a ser calculados com ela.

É o mesmo caminho adotado na versão 1.3.0 para a Taxa de Conversão e as Deduções, que deixaram o contrato e passaram a ser de cada conexo, porque a planilha do cliente traz um valor por participante.

### O que muda em cada ponto do sistema

| Ponto | Como fica |
|---|---|
| **Tela de Conexos** | A célula Venda bruta grava no contrato de venda quando ele existe e, quando não existe, no próprio conexo. O Valor Bruto e o Valor Líquido são recalculados na hora. A célula indica de onde vem o valor (contrato ou conexo). |
| **Importação (carga)** | Linha sem Instrumento de Licenciamento e com Venda Bruta: a Venda Bruta é gravada no conexo, em vez de descartada. O aviso antes de aplicar passa a dizer isso. Os demais campos do contrato de venda (vigência, país, observações etc.) continuam sem lugar e continuam avisados. |
| **Carga corrigida da Conferência** | O motivo "Venda Bruta numa reexibição, sem contrato de venda" deixa de ser só uma orientação e passa a ser corrigível: a carga corrigida leva a Venda Bruta do SharePoint para o conexo. |
| **Desfazer da carga** | Restaura a Venda Bruta do conexo, como já restaura a Taxa de Conversão e as Deduções. |
| **Auditoria** | A alteração da Venda Bruta do conexo fica registrada como as demais alterações do conexo. |
| **Documentação das fórmulas** | O dicionário das colunas calculadas e o documento de fórmulas para a diretoria passam a descrever a regra. |
| **Defeito do descarte silencioso** | Os outros campos do contrato de venda editados na tela num conexo sem contrato passam a mostrar um aviso, em vez de sumir sem explicação. |

### Efeitos sobre os dados já existentes

- **Nenhum valor existente muda ao instalar.** A Venda Bruta do conexo nasce em branco em todos os conexos, e nenhum cálculo se altera até alguém informá-la.
- **Não há recálculo da base na instalação.**
- Os conexos 194094 e 194095 passam a bater com o SharePoint depois que a Venda Bruta for informada, pela tela ou pela carga corrigida da Conferência.

### Uma decisão que precisa ser tomada junto

A regra vale para **qualquer** conexo sem contrato de venda. Isso inclui também os conexos **de venda** que entraram sem Instrumento de Licenciamento, como os 62 de Sansão e Dalila. Nesses, diferente da reexibição, a Venda Bruta **entra no valor a pagar** (Valor a Pagar - Venda = % sobre Venda × Valor Líquido - Repasse). Informar a Venda Bruta no conexo faria esses conexos passarem a ter valor a pagar sem que exista o contrato de venda.

Há duas opções:

1. **Restringir a regra aos conexos que não são de venda (reexibição).** Os conexos de venda continuam exigindo o Instrumento de Licenciamento, como hoje. **É a opção que recomendamos**: venda sem contrato é um cadastro incompleto e deve ser corrigido no contrato.
2. **Aplicar a regra a todos os conexos sem contrato de venda**, aceitando que um conexo de venda calcule valor a pagar sem contrato.

### Alternativas consideradas e descartadas

- **Permitir digitar o Valor Bruto e o Valor Líquido diretamente.** Descartada: os valores digitados deixariam de bater com as fórmulas, e os demais cálculos que dependem deles ficariam inconsistentes.
- **Levar a Venda Bruta para o conexo em todos os casos, também nas vendas.** Descartada: hoje uma venda tem uma Venda Bruta só para todos os seus conexos. Separá-la em cada conexo muda o cadastro das vendas, exige migrar os valores atuais e abre espaço para conexos da mesma venda com Venda Brutas diferentes.
- **Criar automaticamente um contrato de venda "s/n" para a reexibição.** Descartada: cria contratos de venda que não existem e mistura os cadastros de venda e de reexibição.

---

## Próximos passos

1. **Cliente:** confirmar no SharePoint se a Venda Bruta negativa dessas duas reexibições está correta.
2. **Cliente:** definir se a Venda Bruta precisa constar em conexo sem contrato de venda. Se sim, escolher entre restringir a regra às reexibições (recomendado) ou aplicá-la a todos os conexos sem contrato.
3. **Desenvolvimento:** com a definição, implementar a sugestão numa próxima versão. A correção do descarte silencioso na tela pode entrar mesmo que o cliente decida não informar a Venda Bruta.
