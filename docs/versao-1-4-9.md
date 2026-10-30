# Versão 1.4.9

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.9 |
| Data | 30 de outubro de 2026 |
| Substitui | 1.4.8 |
| Instalador | sgconexos-setup-1.4.9.exe |
| Migração de banco | **Sim** (043). O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. Os valores só mudam quando a carga é refeita (ver "Ordem sugerida no cliente"). |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige as duas diferenças da Conferência com o SharePoint diagnosticadas na 1.4.8: os **centavos do Valor Bruto** e o **Cliente em branco** nas vendas sem Instrumento de licenciamento.

---

## O que muda

### A Taxa de Conversão passa a guardar 16 casas decimais

No SharePoint a Taxa de Conversão tem até 14 casas decimais (por exemplo, 4,17961224375275 no conexo 109584). O sistema guardava 10, e a taxa entrava como 4,1796122438. Cada conexo em moeda estrangeira saía até R$ 0,0004 diferente no Valor Bruto - R$. Somada nos 52.202 conexos da carga de 21/10, essa diferença deu os R$ 0,89 a mais no Valor Bruto e os R$ 0,88 no Valor Líquido.

Agora a taxa é guardada com **16 casas decimais** em todo o caminho: importação, carga de atualização, edição e colagem na grade, exportação e planilha de correção da Conferência. A barra de valor e a dica do mouse mostram a taxa inteira. As outras colunas continuam com 10 casas, como antes.

As taxas que já estão no banco **não mudam** com a atualização: elas foram gravadas com 10 casas, e as que faltam só voltam quando a carga é refeita.

### O Cliente da venda sem Instrumento de licenciamento é guardado

No sistema, o Cliente é uma parte do **contrato de venda**. Uma linha de venda sem Instrumento de licenciamento não gerava contrato de venda, e o Cliente se perdia. Na carga de 21/10 isso aconteceu nos conexos 104986 a 105047 (62 linhas de 13044 - YSU TV CANAL CUATRO, S.A DE C.V.).

Agora, quando uma linha de **Venda** chega sem Instrumento de licenciamento mas com Cliente, a importação cria um **contrato de venda sem instrumento**, só para guardar o Cliente:

- é um contrato por obra e Cliente (as 62 linhas da YSU TV viram um contrato só, não 62);
- ele aparece na lista de Contratos sem número;
- a Origem Unificada mostra "Ctr. s/n", como o SharePoint;
- se mais tarde o Instrumento for preenchido na grade, o contrato passa a ter o instrumento, e isso vale para todos os conexos daquela venda.

O diagnóstico da 1.4.8 propunha guardar o Cliente direto no conexo. A decisão foi manter o Cliente no contrato de venda, como no resto do sistema.

**A Reexibição continua sem Cliente**, como todos os conexos de reexibição do sistema. As 236 linhas de "Grade nacional - Programação IURD das 06h30 as 07h15" da carga de 21/10 seguem com o Cliente em branco no sistema.

### Correção: vendas "s/n" de Clientes diferentes

Duas linhas de venda com o Instrumento "s/n" e Clientes diferentes viravam um contrato só, com o Cliente da primeira linha. Agora são dois contratos.

### Avisos atualizados

O aviso da importação "dados do contrato de venda sem Instrumento" deixa de listar o Cliente, que agora é gravado. A explicação da Conferência "Venda sem Instrumento de Licenciamento" diz que, desde a 1.4.9, a importação guarda o Cliente.

---

## O que acontece com os dados na atualização

- A migração 043 aumenta as casas decimais da coluna da Taxa de Conversão. Nenhum valor gravado muda.
- Os contratos de venda sem instrumento só são criados nas **próximas** cargas. Os conexos que já estão no banco continuam como estão.
- A carga de atualização (a que usa o ID do conexo) **não grava o Cliente**. Para os conexos que já estão no banco ganharem o Cliente e a taxa completa, a carga precisa ser refeita.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.9.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.9".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.9".
- [ ] Entrar no sistema e abrir a tela de Conexos: a grade carrega normalmente.
- [ ] Depois de refazer a carga: no conexo 109584, a barra de valor da Taxa de Conversão mostra 4,17961224375275.
- [ ] Depois de refazer a carga: os conexos 104986 a 105047 mostram o Cliente 13044 - YSU TV CANAL CUATRO, S.A DE C.V.
- [ ] Na Conferência com o SharePoint, o total do Valor Bruto - R$ e do Valor Líquido - Repasse bate com o do SharePoint.

---

## Ordem sugerida no cliente

1. Instalar a 1.4.9.
2. Desfazer a carga de 21/10 (Administração › Importação), ou usar **Zerar os dados da carga** se ainda não tiver sido usado.
3. Importar a carga de novo.
4. Rodar a Conferência com o SharePoint.

---

## Verificação feita antes da entrega

- Testes automáticos, com casos novos para as 16 casas da taxa e para a comparação "mesmo valor" da importação.
- Carga completa de teste (leitura, etapas, Conferência e Desfazer) com a taxa de 14 casas como número do Excel, duas linhas de venda sem instrumento do mesmo Cliente, uma de outro Cliente, uma sem Cliente e uma reexibição com Cliente. A taxa entrou inteira, o Valor Bruto - R$ saiu Venda Bruta × taxa cheia, cada venda ganhou o seu contrato com o Cliente, a venda sem Cliente e a reexibição não criaram contrato, e o Desfazer devolveu todas as tabelas ao que eram.
- Paridade do cálculo (1.707 conexos × 19 colunas, nenhuma diferença), contratos da importação, Venda Bruta no conexo, casas decimais, carga de atualização e motor da Conferência.
