# Versão 1.1.13

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.13 |
| Data | 14 de outubro de 2026 |
| Substitui | 1.1.12 |
| Instalador | sgconexos-setup-1.1.13.exe |
| Migração de banco | Sim: 027, 028 e 029. A 027 apaga a área temporária de importações já aplicadas (pode levar alguns minutos numa base com muitas cargas); a 028 muda o modo de leitura do banco; a 029 cria índices. O instalador faz backup do banco antes. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige a importação que gravava só parte de uma planilha grande com ID, o erro "Invalid string length" ao baixar a planilha de inconsistências, e a lentidão do sistema depois de uma carga grande. A importação passa a rodar em segundo plano, com o andamento na tela.

---

## O que mudou

### Importação de planilha grande com ID gravava só parte das linhas

**O problema.** Uma planilha com mais de 20 mil linhas **com o ID preenchido** (a carga histórica, que preserva a numeração do sistema anterior) era gravada pela metade. Uma planilha de 145 mil linhas criou exatamente 80 mil conexos. A importação terminava como **sucesso**, e as linhas que faltavam apareciam como "ID inexistente que não pôde ser criado", um motivo que não era o verdadeiro.

**A causa.** A gravação lia as linhas em lotes de 20 mil, contando pela posição. Cada lote gravado saía da lista das linhas que faltavam, mas a contagem continuava avançando 20 mil. Assim, o lote seguinte era pulado.

**O que mudou.**

- A lista das linhas a gravar é fixada antes de começar. Toda linha passa pela gravação exatamente uma vez.
- No fim, o sistema confere: linhas gravadas mais linhas recusadas têm de dar o total. Se não derem, a importação termina com **erro**, nunca com uma mensagem de sucesso.
- Uma linha que repete o ID de outra linha da mesma planilha é recusada com esse motivo, mesmo que as duas estejam em lotes diferentes.
- Não há limite de linhas: uma planilha de 150 mil linhas pode ser importada de uma vez.

**Para quem já importou uma planilha grande com ID:** importe a mesma planilha de novo. Os conexos que já entraram viram atualização sem alteração, e os que faltaram são criados.

### Importação em segundo plano, com o andamento na tela

**Antes.** Ao clicar em Importar, a tela ficava parada até o fim, sem dizer o que acontecia. Uma planilha de 150 mil linhas leva cerca de 20 minutos. Uma carga de atualização desse tamanho passava de uma hora, e o servidor web cortava a resposta: a gravação continuava, mas a tela dizia que tinha falhado.

**Agora.**

- A importação roda no servidor, em segundo plano. A tela mostra a etapa (Pessoas, Contratos, Obras, Criando conexos…) e, na criação dos conexos, quantas linhas já foram gravadas.
- A carga aparece na Auditoria desde o início. Se a importação for interrompida no meio, o **Desfazer** está disponível para reverter o que entrou.
- O Desfazer é recusado enquanto a carga ainda está sendo gravada.

### Planilha de inconsistências: "Invalid string length"

**O problema.** Na conferência de uma planilha grande, o botão "Baixar planilha com as linhas a corrigir" mostrava "Não foi possível gerar a planilha: Invalid string length". A planilha era montada inteira na memória do navegador, e uma planilha de 148 mil linhas passava do tamanho máximo.

**O que mudou.**

- A planilha é gerada no servidor, por partes, e baixada pronta. Não há mais limite de tamanho. A planilha de 148.784 linhas tem cerca de 80 MB e leva alguns minutos para ser gerada.
- A planilha traz só o que pede correção:
  - quando a mesma pessoa aparece com dois e-mails (ou outro dado) diferentes, entram só as linhas com o valor que será **descartado**;
  - os pontos "Nada a fazer" (nome com maiúsculas diferentes, coluna calculada preenchida) ficam só na aba Resumo.
- Cada problema diz o número do item correspondente na aba Resumo, que passou a ser numerada.

### Lentidão depois de uma carga grande

**O problema.** Depois de importar dezenas de milhares de conexos, todas as telas ficavam lentas.

**As causas e o que mudou.**

- **Telas de cadastro.** As listas de Pessoas, Produtos e Contratos baixavam a tabela inteira a cada visita, e o detalhe de **um** produto baixava todas as pessoas e todos os contratos. Agora a lista traz só a página que aparece na tela; a busca, os filtros, a ordenação e os totais são feitos no servidor. O detalhe busca só os registros que usa.

  | Medido com 20 mil pessoas, 5 mil obras e 3 mil contratos | Antes | Agora |
  |---|---|---|
  | Lista de pessoas | 3,2 s, 13 MB | 0,07 s, 0,03 MB |
  | Lista de produtos | 2,3 s, 11,5 MB | 0,19 s, 0,04 MB |
  | Lista de contratos | 1,0 s, 4,8 MB (mais 13 MB de pessoas) | 0,09 s, 0,03 MB |
  | Detalhe de um produto | cerca de 29 MB | menos de 0,1 MB |

- **Área temporária da importação.** Cada carga guardava a planilha inteira no banco para sempre, cerca de 15 MB a cada 10 mil linhas. Agora ela é apagada ao fim da importação, e a migração 027 apaga a das cargas antigas. O Desfazer continua funcionando.
- **Leitura esperando gravação.** Enquanto uma importação recalculava os conexos, as telas que liam conexos esperavam. Agora a leitura usa a última versão gravada e não espera (migração 028).
- **Conexões com o banco:** de 10 para 25.

**O que muda no uso das listas de cadastro.**

- A busca e os filtros respondem um instante depois de digitar, com "carregando…" no rodapé.
- A busca não procura mais pelo telefone da pessoa.
- Depois de ativar, inativar ou excluir, a linha muda quando a página recarrega, uma fração de segundo depois.

### Ferramentas para o servidor

Dois arquivos novos na pasta `scripts` do kit de instalação, para o SQL Server Management Studio:

- **diagnostico-desempenho.sql:** só leitura. Mostra a memória do SQL Server, o tamanho das tabelas, as cargas e a área temporária de cada uma, as consultas mais demoradas e o que está esperando no momento. Para enviar ao suporte quando o sistema estiver lento.
- **limitar-memoria-sql.sql:** limita a memória do SQL Server quando ele e o sistema rodam na mesma máquina. Por padrão, o SQL Server ocupa quase toda a memória depois de uma carga grande, e o resto da máquina fica lento.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.13.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.12 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz o backup do banco, substitui os arquivos, aplica as migrações 027, 028 e 029 e sobe o serviço novamente. A 027 pode levar alguns minutos se houver muitas cargas antigas no banco.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.13".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

Quem ainda estiver na 1.1.11 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

**Se o SQL Server roda na mesma máquina do sistema:** depois de atualizar, ajuste e execute `scripts\limitar-memoria-sql.sql` (o próprio arquivo explica que valor usar).

---

## O que conferir depois de atualizar

- [ ] Abrir Pessoas, Produtos e Contratos: a lista aparece rápido; buscar, filtrar e ordenar uma coluna.
- [ ] Abrir o detalhe de um produto e de um contrato.
- [ ] Importar uma planilha pequena: a tela mostra as etapas e, no fim, o resumo; a carga aparece na Auditoria.
- [ ] Na conferência de uma importação com pontos de atenção, baixar a planilha com as linhas a corrigir.
- [ ] Se uma planilha grande com ID foi importada pela metade numa versão anterior, importá-la de novo e conferir o total de conexos.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Carga de 45.000 linhas, todas com ID, em três lotes, com um ID repetido entre o primeiro e o terceiro lote: 44.999 criadas, a repetida recusada com o motivo, nenhuma como "ID inexistente" | Aprovado |
| Planilha de inconsistências da carga real do cliente (148.784 linhas): gerada no servidor (cerca de 80 MB, pico de 1,2 GB de memória) e relida pelo importador com as 148.784 linhas | Aprovado |
| Teste de navegador da importação de 25.000 linhas com ID, no servidor de desenvolvimento e no build de produção: conferência, planilha com as linhas a corrigir (50 linhas, com o item do Resumo), importação em segundo plano com as etapas e a contagem na tela, todas as linhas gravadas, área temporária apagada, carga na Auditoria e Desfazer | Aprovado |
| Teste de navegador das listas de Pessoas, Produtos e Contratos, no servidor de desenvolvimento e no build de produção: cada coluna ordenada, filtrada e totalizada; busca, inativar, ativar e excluir pela tela, conferidos no banco | Aprovado |
| Conferência da importação, planilha de inconsistências, ID informado, Variação em percentual e Desfazer pela Auditoria (testes das versões anteriores) | Aprovado |
| Testes de navegador das telas, da grade, da grade em modo planilha, da administração, do login, de permissões, da numeração, do desfazer, do colar, da concorrência, da presença e dos capítulos | Aprovado |
| Paridade do cálculo (RF007) entre banco e tela: 1.707 conexos | Aprovado, zero diferenças |
| Migrações 027, 028 e 029 aplicadas nas bases de desenvolvimento e de teste | Aprovado |

O teste de navegador do gerenciador de colunas falha da mesma forma na 1.1.12; não é efeito desta versão e será revisto à parte.

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, checagem de tipos, lint dos arquivos alterados e compilação de produção.
