# Versão 1.1.6

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.6 |
| Data | 29 de setembro de 2026 |
| Substitui | 1.1.5 |
| Instalador | sgconexos-setup-1.1.6.exe |
| Migração de banco | Sim: 020, leve (uma coluna nova). O instalador faz backup do banco antes. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão faz a importação levar para a tela de Conexos exatamente o conteúdo da planilha, e deixa a conferência da importação clara, com a opção de baixar as linhas com inconsistência numa planilha.

---

## O que mudou

### A importação respeita o conteúdo de cada linha

**O problema.** A planilha traz uma linha por conexo, mas a obra e o contrato são cadastros que várias linhas dividem. Quando as linhas traziam valores diferentes para o mesmo cadastro, a importação ficava com o valor da primeira linha. Na planilha conferida:

- a obra "A Bíblia – Compacto de ODM 1 e 2, ATP e Gênesis" aparece com 6 números de capítulos (66, 220, 176, 179, 245 e 242) em 666 linhas. Ficava o 66, e 596 conexos mostravam um número diferente do da planilha. Como esse número entra no "Valor a Pagar – Reexibição (Parcial)", o valor em reais também saía errado;
- o contrato "7573 B" da Rickli aparece com a data de assinatura 10/10/2021 numa linha e 10/10/2017 em outra. Ficava um contrato só, com 2021.

**O que mudou.**

- Uma obra ou um contrato só é reaproveitado quando **nenhum** campo da linha é diferente. Se algum campo difere, a importação cria outro cadastro com o **mesmo nome**, e cada conexo fica ligado ao cadastro com os valores da sua própria linha.
- Vale para obra, contrato de serviços artísticos e licenciamento, e também contra o que já está cadastrado: se a obra "Jesus" já existe com 193 capítulos e a planilha traz 999, nasce uma segunda obra "Jesus". O cadastro existente não é alterado.
- **Célula vazia não cria cadastro novo.** A linha sem o número de capítulos fica na primeira obra compatível e herda o valor dela, como antes. Quando isso acontece numa obra que se divide, a conferência mostra.
- **Pessoas não são duplicadas.** Quando a mesma pessoa aparece com dados diferentes (por exemplo, duas datas de nascimento), fica o valor que aparece mais vezes; no empate, o que aparece primeiro. A conferência avisa.
- A **alteração por ID** (linha com o ID de um conexo que já existe) continua como antes: o campo de obra ou contrato alterado vale para todos os conexos que dividem aquele cadastro.
- Nas telas de **Produtos** e **Contratos**, o cadastro que tem outros com o mesmo nome mostra um indicador "1 de 6". Clicando nele aparece a lista, com o que muda entre eles.

### Data de assinatura

**O problema.** A planilha tem uma coluna só de "Data de assinatura", e a linha pode ter dois contratos: o de serviços artísticos e o de licenciamento. A importação gravava a data nos dois, e a tela mostrava a do licenciamento. As 352 linhas do licenciamento "187 V 5" traziam 71 datas diferentes — a de cada participante —, e todas mostravam 01/09/2013.

**O que mudou.**

- A data é do **contrato de serviços artísticos** quando a linha tem um. O licenciamento só recebe a data quando a linha não tem contrato de serviços artísticos.
- A coluna da tela mostra primeiro a data do contrato de serviços artísticos. A edição na grade e a atualização por planilha gravam no mesmo contrato.

### Licenciamento e reexibição em obra já cadastrada

**O problema.** Quando a linha caía numa obra que já existia, o conexo entrava sem o licenciamento ou a reexibição: ficavam vazios a data da reexibição, os capítulos reexibidos, a ordem, a data base, o orçamento e as observações.

**O que mudou.** O licenciamento e a reexibição da linha passam a ser gravados também na obra já cadastrada; o que já existir igual é reaproveitado. O elenco da obra existente continua sem alteração.

### Conferência da importação mais clara

- Cada inconsistência aparece como um item, com:
  - **o que está diferente**, com as palavras da planilha;
  - **o que acontece se você confirmar**;
  - **cada valor encontrado e em quais linhas ele aparece**.
- A cor indica a gravidade: **vira cadastro separado**, **confira**, **ajuste automático** (casas decimais arredondadas) e **linha recusada** (Origem não reconhecida, linha sem obra, ID repetido ou não numérico).
- **Baixar planilha de inconsistências.** O botão gera uma planilha idêntica à enviada — mesmas colunas, mesma ordem, mesmos cabeçalhos — só com as linhas que têm alguma inconsistência, e com os valores exatamente como vieram.
  - A célula em conflito vem em amarelo, com um comentário que a explica.
  - Duas colunas no fim: "Linha na planilha original" e "Inconsistência".
  - A aba "Resumo" traz a mesma lista da tela.
  - As colunas extras são ignoradas pela importação: dá para corrigir o arquivo e importá-lo de novo.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.6.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.5 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz backup do banco de dados, aplica a migração 020, substitui os arquivos e sobe o serviço novamente.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.6".

**Tempo:** a migração 020 só acrescenta uma coluna e leva segundos.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

Quem ainda estiver na 1.1.4 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

### Cargas importadas antes desta versão

Os conexos importados antes da 1.1.6 continuam como foram gravados: a obra "A Bíblia" continua uma só, e os contratos continuam juntados. A atualização por ID não separa cadastros já juntados. Para corrigir, desfaça a carga em Auditoria → Desfazer e importe a planilha de novo. Atenção: desfazer também desfaz as alterações feitas depois nesses conexos.

---

## O que conferir depois de atualizar

- [ ] Importar a planilha e conferir, na conferência, os itens da obra "A Bíblia" (6 números de capítulos) e do contrato "7573 B" (2 datas).
- [ ] Abrir um item e conferir o quadro "Se você confirmar" e a tabela de valores com as linhas.
- [ ] Clicar em "Baixar planilha de inconsistências" e abrir o arquivo no Excel: células em amarelo com comentário, colunas extras no fim e aba "Resumo".
- [ ] Confirmar a importação e conferir, na grade, o número de capítulos das linhas da "A Bíblia" e a data de assinatura das linhas do "187 V 5".
- [ ] Em Produtos, clicar no indicador "1 de 6" da "A Bíblia" e conferir a lista.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Planilha do cliente (1.683 linhas) importada num banco novo, pela tela e pela linha de comando, conferida célula a célula contra a grade | Número de capítulos, data de assinatura, sUse, venda bruta e demais colunas batem. As 3 células que sobram são de pessoa (duas grafias de CPF e uma data de nascimento), que a conferência avisa. |
| Conferência da mesma planilha | 13 itens: 6 obras "A Bíblia", 7 contratos de serviços artísticos e o licenciamento "187 V 5" desdobrados; 3 pessoas para conferir; 1 ajuste de casas decimais. |
| Planilha de inconsistências gerada, relida pelo importador e comparada com a original | 1.025 linhas, todas as células idênticas às originais. |
| A mesma planilha importada de novo, sem IDs, sobre os cadastros já gravados | Obras e contratos existentes reaproveitados; só a linha alterada para 999 capítulos criou obra nova. |
| Desfazer a carga | Todos os cadastros criados removidos, inclusive licenciamentos e reexibições novos em obra existente. |
| Cálculo RF007: memória contra banco | Paridade exata nas 1.683 linhas. |
| Tempo da conferência com 50 mil linhas | 25 segundos. |
| Roteiros de verificação da importação (contratos, produtos, pessoas, lookups, importação completa, desfazer, ID informado, atualização, trava, modelo, data de assinatura, casas decimais) | Aprovados. |
| Bateria de testes de tela: colunas, login, telas, permissões ao vivo, colar, autorização, administração, concorrência, presença e grade | 191 conferências aprovadas em 10 roteiros. |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, checagem de tipos, lint e compilação de produção.

O roteiro da grade fez 6 das suas verificações. As de ordenação e filtro por Papel não rodaram, porque os conexos da base de testes não têm Papel preenchido.
