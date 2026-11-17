# Versão 1.4.21

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.21 |
| Data | 17 de novembro de 2026 |
| Substitui | 1.4.20 |
| Instalador | sgconexos-setup-1.4.21.exe |
| Migração de banco | Sim: 050, que cria cinco índices na tabela de conexos. Nenhuma tabela muda de estrutura e nenhum dado é alterado. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão trata os itens de segurança e a segunda leva de melhorias da auditoria de 10 de novembro. Ela **pede uma providência depois de instalada: trocar a senha do login do banco** (ver "Depois de atualizar: trocar a senha do banco").

Para quem usa o sistema no dia a dia, as telas e os cálculos continuam iguais.

---

## Segurança

### O servidor só entrega arquivos da pasta pública

**O problema.** O servidor do sistema entrega ao navegador os arquivos da tela (imagens, ícones, scripts), que ficam numa pasta própria. O endereço pedido não era conferido: um endereço montado com `..` saía dessa pasta e chegava à pasta da instalação. Assim era possível baixar, sem entrar no sistema, o arquivo de configuração `.env`, que guarda o servidor, o usuário e a **senha do banco de dados**.

**A correção.** O servidor agora resolve o endereço e recusa tudo o que cair fora da pasta pública. O pedido recusado recebe "página não encontrada".

### A troca da senha inicial passa a ser exigida pelo servidor

**O problema.** Um usuário novo, ou com a senha redefinida, entra com uma senha inicial e é levado à tela de troca. Só a tela fazia essa exigência. Quem conhecesse a senha inicial podia chamar as operações do sistema diretamente, sem passar pela tela e sem trocar a senha.

**A correção.** Enquanto a senha inicial não for trocada, o servidor recusa todas as operações, com a mensagem "Troque a senha inicial antes de usar o sistema." Ficam liberadas apenas a própria troca de senha e a saída do sistema.

### Limite de tamanho para arquivos enviados

**O problema.** O servidor lia para a memória qualquer arquivo enviado, de qualquer tamanho, antes mesmo de conferir se quem enviava estava logado. Um envio de vários gigabytes podia derrubar o serviço.

**A correção.** Há dois limites, com mensagem própria para cada um:

| Limite | Valor | O que acontece acima dele |
|---|---|---|
| Tamanho do arquivo enviado | 200 MB | O envio é recusado sem ser lido |
| Tamanho da planilha depois de aberta | 4 GB | A planilha é recusada antes da leitura |

A maior planilha de carga conhecida tem 48 MB. Uma planilha acima do limite precisa ser dividida em arquivos menores.

---

## Importar e desfazer

### Desfazer uma carga recalcula só o que ela alterou

**Como era.** Ao desfazer uma carga, o sistema recalculava **todos** os conexos da base, mesmo quando a carga só tinha incluído linhas novas. Numa base grande, isso era a maior parte do tempo do desfazer.

**Como fica.** O desfazer recalcula apenas os conexos que usam um registro que a carga tinha alterado: o próprio conexo, a obra, o contrato, o licenciamento, a reexibição, a função ou a pessoa. Se a carga só incluiu linhas, nada é recalculado.

O resultado é o mesmo de antes; muda o tempo.

### Exclusões do desfazer em lotes

Ao desfazer, os conexos criados pela carga e as linhas de trabalho dela eram apagados de uma vez. Numa carga de 168 mil linhas, isso prendia a tabela e fazia o arquivo de log do banco crescer. A exclusão agora é feita em lotes de 20 mil linhas.

### Leitura da planilha em lotes sem reler o que já passou

Na criação de obras e de contratos, o sistema lê as linhas da carga em lotes de 20 mil. Para chegar a cada lote, o banco relia e descartava todos os anteriores. Agora cada lote começa onde o anterior terminou.

### Índices que faltavam na tabela de conexos

A migração 050 cria índices em cinco colunas de conexos: índice de reajuste, origem da despesa, situação de pagamento, território de exibição e tipo de solicitação. Sem eles, apagar um item desses cadastros obrigava o banco a ler a tabela de conexos inteira para conferir que ninguém o usava. Isso acontece nas telas de cadastro e ao desfazer uma carga que tenha criado países ou índices de reajuste.

---

## Backups

### Limpeza dos backups de antes das atualizações

**Como era.** O instalador faz um backup do banco antes de cada atualização que altera o banco (`<banco>_antes_de_<versão>_<data>.bak`). Esses arquivos nunca eram apagados, cada um tem o tamanho do banco inteiro, e o disco do SQL Server enchia aos poucos.

**Como fica.** A rotina diária de backup passa a apagar os mais antigos, com uma regra conservadora:

- os **3 mais recentes ficam sempre**, por mais velhos que sejam;
- os demais só são apagados depois de **90 dias**.

Os backups diários, os de outros bancos e os feitos pelo DBA não são tocados. Como antes, a limpeza só acontece quando a pasta de backup é visível do servidor do sistema; com o SQL Server em outra máquina, os arquivos antigos continuam sendo apagados por lá.

**Se a empresa precisa guardar esses backups por mais tempo**, copie-os para outra pasta antes de atualizar.

### Roteiro de restauração

O documento de Instalação em Produção ganhou o **Anexo E — Restaurar um backup**, com os comandos para testar um backup num banco separado e para restaurar de verdade, incluindo o caso de um backup de versão mais antiga que o sistema instalado.

---

## Nos bastidores

- **Verificação automática com banco de dados.** A cada alteração no código, um SQL Server é criado do zero e o sistema passa por: instalação nova, todas as migrações (duas vezes), importação de obras e contratos, desfazer, trava de importação, numeração e a comparação das fórmulas do RF007 entre as duas implementações. Antes, essas conferências eram feitas à mão no fechamento de cada versão.
- **Ferramenta de desenvolvimento atualizada** por causa de um alerta de segurança numa dependência dela (`minimatch`). Ela não faz parte do sistema instalado. Um segundo alerta (`picomatch`) continua aberto: ainda não existe versão corrigida publicada, e o sistema não passa nada digitado pelo usuário a esse componente.

### O que ficou de fora

- **Exclusão em lotes ao cancelar uma carga antes de aplicar.** O cancelamento continua apagando as linhas de trabalho de uma vez. Fazer isso em lotes abre uma janela em que a carga poderia ser aplicada pela metade, e a mudança pede um estado novo da carga.
- **Medição em volume.** As melhorias de tempo não foram medidas numa base grande. O ambiente de desenvolvimento tem 1.707 conexos.

---

## Depois de atualizar: trocar a senha do banco

O arquivo `.env` pôde ser lido por qualquer pessoa com acesso de rede à porta do sistema enquanto a falha existiu. Não há como saber se isso aconteceu. Por isso a senha do banco deve ser considerada exposta.

1. No SQL Server, troque a senha do login usado pelo sistema (o que está em `SQLSERVER_USER` no `.env`).
2. Na pasta da instalação, edite o `.env` e ponha a senha nova em `SQLSERVER_PASSWORD`.
3. Reinicie o serviço **SGConexos**.
4. Entre no sistema e abra a tela de Conexos para confirmar que o banco responde.

Faça isso **depois** de instalar a 1.4.21. Antes, a senha nova ficaria exposta do mesmo jeito.

---

## O que acontece com os dados na atualização

- A migração 050 cria cinco índices na tabela de conexos. Nenhuma tabela muda de estrutura e nenhum valor gravado é alterado.
- O instalador faz o backup do banco antes de aplicar a migração, como em toda atualização que altera o banco.
- A configuração da instalação (.env) é mantida como está.
- A partir da primeira execução do backup diário depois da atualização, os backups de antes das atualizações com mais de 90 dias, fora os 3 mais recentes, são apagados.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.21.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Se a empresa precisa guardar os backups antigos de antes das atualizações, copie-os para outra pasta.
4. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.21".
7. Troque a senha do banco, como descrito acima.

Se a instalação atual for de uma versão anterior à 1.4.20, valem também as orientações das notas das versões intermediárias. As migrações delas rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.21".
- [ ] No navegador, o endereço do sistema seguido de `/health` responde com a versão 1.4.21.
- [ ] As telas abrem com as imagens e o logotipo, como antes.
- [ ] No servidor, o comando `curl --path-as-is http://localhost:3000/../../.env` devolve a página de "não encontrada", e não o conteúdo do arquivo. Ajuste a porta se a instalação usar outra.
- [ ] A senha do banco foi trocada e o sistema voltou a abrir a tela de Conexos.
- [ ] O arquivo `logs\instalacao-banco.log` registra a migração 050 como aplicada.
- [ ] Uma importação pequena de teste é aceita, aplicada e desfeita pela tela de Auditoria.

---

## Verificação feita antes da entrega

- **Arquivos fora da pasta pública.** No servidor de produção montado no ambiente de desenvolvimento, o pedido de `/../../.env` devolvia o arquivo antes da correção e passou a devolver "não encontrada" depois. Foram testadas seis variações do endereço, entre elas com barra invertida e com os caracteres codificados. As imagens, o ícone, os scripts, a tela de login e o `/health` continuaram respondendo.
- **Senha inicial.** Com um usuário de teste de senha inicial: a tela de troca abre e fica parada; uma operação chamada diretamente e o download de planilha são recusados; depois da troca pela tela, os dois passam a responder.
- **Limite de envio.** No mesmo servidor, um arquivo de 220 MB foi recusado com a mensagem nos três modos de envio testados, e o serviço continuou respondendo. Uma planilha de verdade, enviada pela rota do sistema, foi aceita.
- **Desfazer.** Um teste novo (`scripts/verificar-escopo-desfazer.ts`) estraga os valores calculados de todos os conexos e desfaz uma carga que alterou um registro de cada tipo: só os conexos que usam o registro voltam ao valor certo, e nenhum outro é recalculado. As verificações de desfazer que já existiam foram aprovadas, e a base terminou igual ao recálculo completo.
- **Leitura em lotes.** As verificações de importação de obras e contratos foram aprovadas também com o lote reduzido a 2 linhas, para forçar vários lotes.
- **Migração 050.** Aplicada duas vezes no banco de desenvolvimento e numa instalação nova, sem erro.
- **Restauração.** Os comandos do Anexo E foram executados num SQL Server de desenvolvimento, nos dois casos: banco separado e por cima do original.
- **Verificação automática com banco.** A sequência foi ensaiada num banco novo no ambiente de desenvolvimento.
- Os testes automatizados foram aprovados (200).
- `scripts/verificar-atualizacao.ts` reprova em cinco pontos da troca de participante pela importação. As mesmas cinco reprovações acontecem sem as alterações desta versão; não foram tratadas aqui.
- A limpeza dos backups foi testada pela regra (quais arquivos saem), e não apagando arquivos num servidor.
- A atualização não foi exercitada num servidor real.
