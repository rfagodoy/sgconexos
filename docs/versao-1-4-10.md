# Versão 1.4.10

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.10 |
| Data | 4 de novembro de 2026 |
| Substitui | 1.4.9 |
| Instalador | sgconexos-setup-1.4.10.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz três ajustes pedidos depois da carga de 21/10: os **números da tela de Início**, o **totalizador do rodapé** nas colunas de D.C. e o **colar como novas linhas**, que deixa de copiar os dados de pagamento.

---

## O que muda

### Tela de Início: Produtos e Participantes

Os dois cards da seção Cadastros contavam linhas de cadastro, e não o que o usuário entende por obra e por participante.

- **Produtos** passa a contar as **obras distintas pelo título**. Quando uma obra chega na planilha com valores diferentes (por exemplo, seis números de capítulos), o sistema guarda um cadastro para cada combinação, e eles aparecem como 1/6, 2/6 e assim por diante. Esses cadastros continuam existindo, porque cada conexo calcula com o seu número de capítulos, mas no card contam como **uma obra**. "A Bíblia - Compacto de ODM 1 e 2, ATP e Gênesis" contava 6 e passa a contar 1. Títulos que só diferem em maiúsculas ("Rei Davi" e "REI DAVI") também contam uma vez.
- O card **Pessoas** passa a se chamar **Participantes** e conta só as pessoas que são **participante de algum conexo**. O cadastro de pessoas guarda também as empresas contratadas e os Clientes dos contratos de venda, e eles deixam de entrar nesse número.

Com a carga de 21/10, os cards devem mostrar **67 produtos** e **4.540 participantes**, os mesmos números da conta feita sobre a planilha. Se depois da carga foram incluídos produtos ou conexos à mão, os números da tela incluem esses cadastros.

Os números são contados a cada vez que a tela abre. Não é preciso refazer a carga.

### Totalizador do rodapé nas colunas do fim da grade

Ao ligar um totalizador numa coluna do fim da grade, como **D.C. Original**, **D.C. Pagos** ou **D.C. em Aberto**, o rodapé mostrava "Totais" sem valor. O total era calculado corretamente, mas a barra de totais não acompanhava a rolagem horizontal da grade e o valor ficava fora da área visível até a grade ser rolada de novo. O filtro não tinha relação com o problema: ele só aparecia porque a grade já estava rolada para a direita quando o totalizador foi ligado.

Agora a barra de totais acompanha a posição da grade assim que aparece, e o total é exibido embaixo da coluna.

### Colar como novas linhas não copia os dados de pagamento e atualização

O botão **Colar** (e o atalho Ctrl+Shift+V) cria conexos novos a partir das linhas copiadas. A cópia deixa de levar as colunas abaixo, que ficam **em branco** no conexo novo:

- Data Base - Atualização
- Variação
- Venda Bruta
- Deduções
- Taxa de Conversão
- ID_:Data de Solicitação
- ID_:Número AP

Situação, Data de Solicitação e Número AP já ficavam em branco e continuam assim. **D.C. Pagos** é calculado a partir da Situação (só tem valor quando a Situação é "Pago"), então sai zerado no conexo novo.

Enquanto essas colunas não forem preenchidas no conexo colado:

- o valor atualizado é igual ao total, sem a variação;
- num conexo de **Venda**, o Valor Bruto - R$, o Valor Líquido - Repasse e o Total a Pagar - Venda saem zerados, porque dependem da Venda Bruta, das Deduções e da Taxa de Conversão. Os conexos de Reexibição não usam essas colunas.

As demais colunas, inclusive os outros campos criados pelo usuário, continuam sendo copiadas. A linha original não muda.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- Os conexos colados **antes** da atualização continuam com os valores que foram copiados.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.10.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.10".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.10".
- [ ] Na tela de Início, o card Produtos mostra 67 e o card Participantes mostra 4.540.
- [ ] Na tela de Conexos, filtrar alguns IDs, rolar a grade até D.C. Original, ligar "Soma dos valores" e conferir que o total aparece no rodapé, embaixo da coluna.
- [ ] Copiar uma linha com Data Base, Variação e Situação preenchidas e colar como nova: o conexo novo vem com essas colunas em branco e com D.C. Pagos zerado. Depois, excluir o conexo de teste (ou usar o Desfazer).

---

## Verificação feita antes da entrega

- Testes automáticos (148), com um caso novo para o colar como novas linhas: as colunas listadas saem em branco, os outros campos do usuário são copiados e a linha original não muda.
- Totalizador: o problema foi reproduzido no ambiente do cliente (IDs 1000, 100000 e 100001, Soma em D.C. Original: o rodapé ficava vazio, e o total de 3.751,87 estava fora da área visível). A correção foi conferida no ambiente de desenvolvimento, ligando a Soma em D.C. Original com a grade rolada até o fim.
- Tela de Início: as contagens foram conferidas sobre a planilha da carga de 21/10, com a mesma regra que a importação usa para juntar obras e participantes (67 e 4.540).
