# Versão 1.1.12

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.12 |
| Data | 12 de outubro de 2026 |
| Substitui | 1.1.11 |
| Instalador | sgconexos-setup-1.1.12.exe |
| Migração de banco | Sim: 026, leve (a Auditoria passa a exigir quem fez cada registro e a guardar quem desfez uma importação). O instalador faz backup do banco antes. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão muda a forma de informar a Variação na planilha (agora em percentual), reorganiza a tela de Confirmar importação, explica cada problema na planilha de inconsistências com o que fazer, garante que todo registro da Auditoria diga quem o fez e corrige o Ctrl+Z logo depois de editar uma célula.

---

## O que mudou

### Variação na planilha em percentual

**Antes.** Na planilha de importação, a Variação era informada como fração: 0,0232 queria dizer 2,32%. A grade mostrava o percentual (2,32), e quem copiava da grade para a planilha gravava um valor 100 vezes maior.

**Agora.**

- A planilha traz a Variação em **percentual**, como a grade e como os outros percentuais: **2,32** quer dizer **2,32%**.
- Vale para incluir conexos novos, para atualizar conexos existentes (linhas com ID) e para a planilha exportada pelo sistema.
- O cálculo não muda: o D.C. continua o mesmo para o mesmo percentual.
- **Aviso na conferência:** se a maioria das Variações da planilha estiver abaixo de 1%, a tela mostra "a coluna parece estar em fração". É o caso de uma planilha exportada por uma versão anterior ou copiada do SharePoint, que usa 0,0232. A importação continua possível; basta multiplicar a coluna por 100 antes.

**Atenção:** planilhas guardadas de versões anteriores trazem a Variação em fração. Antes de reimportá-las, multiplique a coluna por 100.

### Tela de Confirmar importação

**Antes.** Seis números do mesmo tamanho, três quadros de texto técnico e uma lista longa, com as linhas recusadas por último.

**Agora.**

- À esquerda, **O que vai acontecer**: Incluir, Alterar, **Fica de fora**, Obras novas e Pessoas novas.
- À direita, os **pontos de atenção**, numa tabela com filtro por tipo. Cada caso diz do que se trata, o que muda e quantas linhas envolve. Ao clicar, aparecem "Se importar assim" e **"O que fazer"**.
- Os tipos ganharam nomes simples e o mais grave vem primeiro: **Precisa corrigir antes**, **Fica de fora**, **Cria cadastro a mais**, **Vale conferir** e **O sistema ajusta sozinho**.
- Os textos técnicos (etapas da carga, numeração) foram para "Como a importação funciona", fechado.
- O botão diz o que faz: "Importar 19.127 conexos".
- **Correção:** as linhas que ficam de fora (por exemplo, com o ID de um conexo excluído) passam a ser descontadas das contagens. Antes, a tela dizia "19.128 inclusões" mesmo com uma linha recusada.

### Planilha de inconsistências: o que está errado e o que fazer

**Antes.** A planilha destacava a célula em amarelo e trazia, no fim, uma coluna com o título técnico do problema.

**Agora.**

- **Coluna A, "O que está errado nesta linha"**, com os valores da própria linha. Exemplo: "O ID 36949 é de um conexo que já foi excluído do sistema. Um número excluído não é usado de novo. A linha fica de fora."
- **Coluna B, "O que fazer"**. Exemplo: "Apague o ID desta linha (deixe a célula vazia). Ao importar, o sistema dá um número novo ao conexo."
- Coluna C, a linha na planilha original.
- Quando a linha tem mais de um problema, eles vêm numerados (1, 2…), e o número da coluna A é o mesmo da coluna B.
- A célula com problema continua em amarelo, e a planilha continua podendo ser corrigida e importada de novo: as três colunas novas são ignoradas na importação.
- A aba Resumo traz também "Do que se trata" e "O que fazer".

### Auditoria: todo registro diz quem fez

**O problema.** Cópia de conexos, estorno, rateio entre herdeiros, exclusão e o Ctrl+Z / Ctrl+Y de inclusões e exclusões gravavam o registro na Auditoria **sem o usuário**. A importação gravava o usuário informado pelo navegador, e o Desfazer de uma importação não guardava quem desfez.

**O que mudou.**

- O usuário passa a ser preenchido pelo servidor, a partir do login, em **todo** registro.
- O banco recusa registro sem usuário: se algum caminho novo esquecer, aparece como erro, e não como registro pela metade.
- O Desfazer de uma importação mostra "Desfeita em … por …".
- Novos filtros na aba Auditoria: **Quem**, **Tipo** e **Período**.
- Os registros anteriores a esta versão aparecem como **"Antes da 1.1.12 (sem registro)"**: o nome de quem fez não foi gravado na época e não tem como ser recuperado.

### Ctrl+Z logo depois de editar uma célula

**O problema.** Ao dar Ctrl+Z logo depois de editar uma célula (por exemplo, o CPF de um participante), antes de a gravação terminar, o sistema conferia a célula contra o valor antigo, mostrava o aviso "foram alteradas depois por outra pessoa" e não desfazia. Com a rede ou o servidor lentos, acontecia com frequência.

**O que mudou.** O Ctrl+Z espera a gravação terminar e a tela mostrar o valor gravado antes de conferir.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.12.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.11 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz o backup do banco, substitui os arquivos, aplica a migração 026 e sobe o serviço novamente. A migração leva segundos.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.12".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, por poucos minutos.

Quem ainda estiver na 1.1.10 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

**Depois de atualizar:** para corrigir a Variação dos conexos da carga de 09/09, reimporte a planilha com a coluna Variação preenchida em percentual. Como as linhas têm ID, a importação atualiza os conexos existentes.

---

## O que conferir depois de atualizar

- [ ] Exportar a grade e conferir que a Variação sai em percentual (o mesmo número da grade).
- [ ] Importar uma planilha e conferir a nova tela de confirmação: o resumo à esquerda e os pontos de atenção com filtro à direita.
- [ ] Baixar a planilha de inconsistências e conferir as colunas "O que está errado nesta linha" e "O que fazer".
- [ ] Copiar ou excluir um conexo de teste e conferir, na aba Auditoria, que o registro mostra o seu nome.
- [ ] Usar o filtro "Quem" da aba Auditoria.
- [ ] Editar o CPF de um participante e dar Ctrl+Z em seguida: o CPF anterior volta.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Variação em percentual: inclusão (número, texto, negativo, vazio), atualização, desfazer, valor na grade e na exportação, cálculo e aviso de fração: 24 verificações | Aprovado |
| Teste de navegador da tela de confirmação e da Auditoria (resumo, filtros, "O que fazer", importar, quem importou, filtro por pessoa, desfazer com quem desfez): 10 verificações | Aprovado |
| Planilha de inconsistências gerada da planilha real de 09/09 (19.128 linhas): 4.411 linhas marcadas, relidas pelo importador sem nenhuma diferença | Aprovado |
| Registros da Auditoria criados pela tela (cópia, Ctrl+Z e Ctrl+Y de inclusão, exclusão e exclusão desfeita): todos com o usuário | Aprovado |
| Banco recusa registro de Auditoria sem usuário; migração 026 pode rodar de novo sem erro; instalação nova conferida | Aprovado |
| Teste de navegador do desfazer (inclui Ctrl+Z 150 ms depois de editar o CPF): 25 verificações | Aprovado |
| Teste de navegador da grade em modo planilha | Aprovado |
| Paridade do cálculo (RF007) entre banco e tela: 1.707 conexos | Aprovado, zero diferenças |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, checagem de tipos, lint dos arquivos alterados e compilação de produção.
