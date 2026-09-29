# Versão 1.1.5

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.5 |
| Data | 28 de setembro de 2026 |
| Substitui | 1.1.4 |
| Instalador | sgconexos-setup-1.1.5.exe |
| Migração de banco | Sim: 018 e 019. O instalador faz backup do banco antes. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão faz a grade de Conexos funcionar como uma planilha, guarda os números com 10 casas decimais exatas e corrige a importação, que descartava sem aviso parte dos dados da planilha.

---

## O que mudou

### A grade de Conexos funciona como uma planilha

- **Barra de valor.** Acima da grade, uma barra mostra a célula selecionada: qual conexo e qual coluna, e o valor com todas as casas decimais. A célula da grade continua mostrando o valor arredondado.
- **Valor completo no mouse.** Parar o mouse sobre um número mostra o valor com todas as casas.
- **Clique seleciona.** Um clique só seleciona a célula; ele não abre mais a edição.
- **Teclado.** As setas, Tab, Enter, Home e End, Ctrl+setas, Page Up e Page Down andam pela grade. Na última linha da página, a seta para baixo para ali.
- **Editar.** A edição abre com duplo clique, com F2 ou clicando no campo da barra. Enter grava e desce, Tab grava e vai para a direita, Esc desiste. Digitar sobre uma célula selecionada não apaga o valor dela.
- **Colunas calculadas.** A memória de cálculo abre com duplo clique na célula ou pelo botão "Memória de cálculo" da barra.
- **Copiar.** Ctrl+C copia o valor com todas as casas.

### Números com 10 casas decimais exatas

**O problema.** Os valores eram guardados num formato que conserva cerca de 15 dígitos no total. Com muitas casas decimais, os valores grandes perdiam os últimos dígitos.

**O que mudou.**

- Os campos numéricos passam a guardar até 18 dígitos antes da vírgula e 10 depois, exatos (migração 019).
- A planilha aceita até 10 casas. O que vier além é arredondado, e a conferência da importação avisa quantas células foram arredondadas, com um exemplo.
- **Limite do Excel:** uma célula numérica guarda no máximo 15 dígitos. Na exportação, o número vai como número, e só vira texto quando passa de 15 dígitos, para não ser cortado.
- As contas do cálculo (RF007) continuam iguais às de antes.

### Números multiplicados por 1.000 na importação

**O problema.** Um número da planilha com exatamente 3 casas decimais entrava 1.000 vezes maior: 2,125 virava 2.125, e 0,015 virava 15.

**O que mudou.** A leitura foi corrigida. Veja em "O que conferir depois de atualizar" como procurar valores que já tenham entrado assim.

### A importação não descarta mais dados sem avisar

**O problema.** A planilha traz uma linha por conexo. Mas vários campos pertencem a um cadastro que muitas linhas dividem: o contrato, o produto, a pessoa. A importação ficava com o valor da primeira linha de cada cadastro e descartava os outros, sem nenhum aviso.

**O que mudou.**

- **% sobre venda, % sobre reexibição e % sobre reexibição parcial** ficam por conexo quando a planilha traz um valor diferente do contrato. Na planilha conferida, o contrato de venda "187 V 5" tem 344 participantes com percentuais diferentes: 2%, 5%, 1% e outros. Cada conexo passa a ficar com o seu, e o cálculo usa esse valor. A célula mostra um ponto âmbar quando o percentual é do próprio conexo, e a dica informa o valor do contrato.
  - Editar essa célula na grade muda só aquele conexo. Apagar volta a valer o percentual do contrato, que continua editável no cadastro do contrato.
  - Conexos de Reexibição que trazem "% sobre venda" passam a guardar o valor.
- **Contrato de serviços artísticos** passa a ser identificado pelo número e pela contratada. Na planilha conferida, "RPCI" (661 participantes) e "Termo de participação PJ" (67) estavam no campo do número e viravam um único contrato, com a contratada, o sUse e os percentuais de uma só pessoa.
- **Contratada nas linhas de venda.** Quando um mesmo contrato de venda aparece com contratadas diferentes, cada linha passa a mostrar a sua, e não mais a da primeira linha.
- **Território de exibição** que ainda não existe é cadastrado na importação. Antes a linha ficava sem território.
- **Observações da reexibição:** cada linha fica com a sua.
- **Pessoas:**
  - CPF ou CNPJ "0" conta como vazio. Uma linha seguinte da mesma pessoa com o documento correto passa a completar o cadastro.
  - O e-mail deixa de vir com "mailto:".
- **Conflitos avisados.** A conferência da importação avisa, com exemplo, quando linhas de um mesmo cadastro trazem valores diferentes: número de capítulos do produto, datas e sUse do contrato, venda bruta. Fica o valor da primeira linha, tanto ao incluir conexos novos quanto ao atualizar os existentes.
- **Variação** na planilha é uma fração: 0,49015 = 49,015%.
  - As duas importações e a exportação passam a usar essa mesma regra. Antes, a importação de conexos existentes dividia por 100.
  - A conferência avisa quando aparece uma Variação acima de 1.000%. Planilhas exportadas pela 1.1.4 trazem o percentual (49,015): nesse caso, divida a coluna por 100 antes de importar.
- **Mais rápida.** A importação por atualização ficou cerca de 3 vezes mais rápida: a planilha de 1.683 linhas levava 9 minutos e passou a levar 3,3.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.5.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.4 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz backup do banco de dados, aplica as migrações 018 e 019, substitui os arquivos e sobe o serviço novamente.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.5".

**Tempo:** a migração 019 converte todas as colunas de valor. Em testes, levou cerca de 2 minutos para 200 mil conexos; num servidor mais lento, pode levar mais. Não interrompa o instalador.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

Quem ainda estiver na 1.1.3 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

### Cargas importadas antes desta versão

Os conexos importados antes da 1.1.5 continuam como foram gravados. Importar de novo a mesma planilha (com a coluna ID preenchida) corrige percentuais, território e dados de pessoa. **Não corrige** contratos que já foram juntados (como o "RPCI"), porque os conexos continuam apontando para eles. Para corrigir tudo, desfaça a carga antiga em Auditoria → Desfazer e importe de novo. Atenção: desfazer também desfaz as alterações feitas depois nesses conexos.

---

## O que conferir depois de atualizar

- [ ] Clicar numa célula da grade de Conexos: a célula deve ficar selecionada, sem abrir a edição, e a barra de valor deve mostrar o conexo, a coluna e o valor completo.
- [ ] Andar pela grade com as setas, editar uma célula com duplo clique e confirmar com Enter.
- [ ] Parar o mouse sobre um valor com muitas casas: a dica deve mostrar todas.
- [ ] Importar uma planilha e conferir que a conferência mostra os avisos de conflito e de arredondamento, quando houver.
- [ ] Na tela, conferir os conexos 207697 e 128712: "% sobre venda" e "% sobre reexibição" devem estar iguais aos da planilha.
- [ ] Procurar valores inflados pelo defeito do ×1.000 em cargas antigas: por exemplo, percentuais acima de 100 na grade.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Planilha do cliente (1.683 linhas) importada num banco novo, conferida célula a célula contra a tela | Percentuais, contratada, território, observações, e-mail e documentos batem. As diferenças que sobram são os conflitos da própria planilha, que a conferência avisa. |
| A mesma planilha importada de novo por cima, como atualização | Mesmo resultado da primeira importação. |
| Cálculo RF007: memória contra banco | Paridade exata nas 1.683 linhas. |
| Números com 17 dígitos: importação, gravação, leitura, desfazer e exportação | Exatos. |
| Migração 019 com valores reais e com 200 mil linhas | Valores preservados; cerca de 100 segundos. |
| Bateria de testes de tela: colunas, login, telas, permissões ao vivo, colar, autorização, administração, concorrência, presença e grade | 191 conferências aprovadas em 10 roteiros. |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, checagem de tipos e compilação de produção.

O roteiro da grade fez 6 das suas verificações. As de ordenação e filtro por Papel não rodaram, porque os conexos da base de testes não têm Papel preenchido.
