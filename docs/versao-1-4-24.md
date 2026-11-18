# Versão 1.4.24

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.24 |
| Data | 17 de novembro de 2026 |
| Substitui | 1.4.23 |
| Instalador | sgconexos-setup-1.4.24.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão trata de desempenho, itens da auditoria de 10 de novembro. Os resultados das importações e os valores calculados são os mesmos; mudam os tempos e o que acontece com consultas que a tela abandona.

**Recomendação:** instalar primeiro na homologação e importar ali uma planilha de atualização grande, antes de levar para a produção. As medições desta versão foram feitas numa base de 1.707 conexos.

---

## O que muda

### Importação que atualiza conexos: muito menos idas ao banco

**Como era.** Na planilha com o ID preenchido, cada linha vira até oito gravações, uma por cadastro tocado (o conexo, a obra, os contratos, o licenciamento, a reexibição, a pessoa, a função). Cada gravação era uma ida ao banco. Numa atualização de 168 mil linhas, quase um milhão de idas: a estimativa da auditoria era de 2,5 a 3 horas.

**Como fica.** As gravações são as mesmas, na mesma ordem, mas viajam em pacotes de até 200. Cada pacote é gravado por inteiro ou não é gravado. O **Desfazer** das atualizações passou a funcionar do mesmo jeito.

Medido no ambiente de desenvolvimento, com 1.683 linhas e 5.797 campos alterados, banco na mesma máquina:

| Etapa | Antes | Agora |
|---|---|---|
| Aplicar as atualizações | 11,7 s | 1,0 s |
| Desfazer as atualizações | 11,1 s | 0,8 s |

Com o banco em outro servidor, onde cada ida custa mais, a diferença tende a ser maior. O que foi gravado é idêntico: o registro de quais campos mudaram, de quanto para quanto, saiu igual nas duas versões, e depois do desfazer as tabelas voltaram ao que eram.

### Cancelar uma carga apaga as linhas de trabalho em lotes

**Como era.** Ao cancelar uma carga antes de aplicar, as linhas de trabalho dela eram apagadas num comando só: centenas de milhares de linhas numa carga grande, segurando as tabelas e fazendo o arquivo de log do banco crescer.

**Como fica.** O cancelamento marca a carga, solta a trava na hora (quem estava esperando para importar já pode) e apaga as linhas em lotes de 20 mil. Enquanto isso a carga fica num estado novo, "em cancelamento", em que não pode mais ser aplicada nem retomada. Se o serviço parar no meio, o sistema termina o cancelamento sozinho na subida seguinte.

### Consulta da grade que a tela abandonou é cancelada no banco

**Como era.** Ao trocar o filtro, a ordenação ou a página, ou ao rolar depressa no modo "Todos", a tela descartava a resposta da consulta anterior, mas o SQL Server continuava a executá-la até o fim. Rolar a grade com um filtro pesado deixava uma fila de consultas trabalhando para ninguém.

**Como fica.** Quando a tela pede outra coisa, ou a pessoa fecha a página, a consulta anterior é cancelada no banco.

### Tempo máximo de 60 segundos para a consulta da grade

A consulta que traz as linhas da grade de Conexos, a contagem e os totais passa a ter tempo máximo de **60 segundos**. Antes valia o tempo geral do sistema, de 5 minutos. Passado o tempo, a tela mostra:

> A operação passou do tempo máximo e foi interrompida. Tente de novo; se voltar a acontecer, avise o administrador do sistema.

O erro vai para Administração › Erros, com a consulta que estourou. Se uma consulta legítima for cortada numa base muito grande, o tempo pode ser aumentado em `SG_CONSULTA_TELA_SEG`, no `.env`. As importações, o recálculo e a conferência continuam com o tempo de antes.

### A biblioteca de planilhas só é carregada quando alguém exporta

A biblioteca que monta os arquivos do Excel (937 KB) era baixada pelo navegador junto com a tela de Conexos. Agora ela só é baixada no primeiro clique em exportar. A planilha gerada é a mesma.

---

## O que não foi feito

- **Gerar a planilha exportada no servidor.** Estava no escopo e ficou de fora de propósito. Montar um arquivo do Excel com centenas de milhares de linhas é um trabalho pesado de processador, e o servidor do sistema atende a todos num processo só: uma exportação grande deixaria o sistema parado para os demais usuários enquanto durasse. Hoje esse trabalho acontece no computador de quem exporta. Fazer isso direito pede um processo separado para a exportação, o que é uma mudança maior.
- **Reaproveitar o resultado do filtro entre os blocos do modo "Todos".** Cada bloco de 500 linhas continua refazendo o filtro e a ordenação. O que esta versão resolve é o desperdício: os blocos que a tela já não quer deixam de ser executados.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.24.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.24".
6. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for de uma versão anterior à 1.4.23, valem também as orientações das notas das versões intermediárias. As migrações delas rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.24".
- [ ] A grade de Conexos abre, filtra, ordena e pagina normalmente, inclusive no modo "Todos".
- [ ] Exportar "Dados atuais" baixa a planilha.
- [ ] **Na homologação:** importar uma planilha de atualização (com o ID preenchido), conferir alguns valores, desfazer pela Auditoria e conferir de novo. Anotar o tempo.
- [ ] Enviar uma planilha, cancelar antes de aplicar e conferir que a importação fica liberada em seguida.
- [ ] Administração › Erros não mostra erros de "tempo máximo" na grade em uso normal. Se mostrar, avise antes de aumentar `SG_CONSULTA_TELA_SEG`.

---

## Verificação feita antes da entrega

- **Atualização em massa.** O roteiro de medição (`scripts/medir-atualizacao.ts`) foi rodado duas vezes com o código novo e duas com o anterior, sobre a mesma base: mesmas contagens, mesma impressão digital do registro de alterações, e tabelas iguais às originais depois do desfazer. Os tempos são os da tabela acima. Um pacote que falha no meio não deixa nada gravado, e uma gravação que não encontra o registro não desalinha as demais.
- **Verificações de importação.** Catorze roteiros foram rodados com o código novo e, os que reprovam, também com o anterior: os resultados são iguais, linha a linha. Quatro deles já reprovavam nesta base antes desta versão (`verificar-atualizacao`, `verificar-carimbo-importacao`, `verificar-correcao-compartilhada` e `verificar-campos-recusados`) e não foram tratados aqui.
- **Cancelamento de carga.** `scripts/verificar-trava-importacao.ts` ganhou os casos novos: a dona cancela e a trava sai; cabeçalho e linhas são apagados; carga em cancelamento não segura a trava nem pode ser aplicada; a varredura termina um cancelamento deixado pela metade.
- **Cancelamento de consulta.** Um teste novo (`scripts/verificar-cancelamento-de-consulta-e2e.ts`), no servidor de produção montado no ambiente de desenvolvimento: com a tabela de conexos travada, a consulta da grade fica esperando; fechada a página, ela some do banco com a trava ainda de pé.
- **Tempo máximo.** Direto no banco: uma consulta de 10 segundos com o limite em 2 foi interrompida em 2,1 segundos e não continuou rodando.
- **Exportação.** No servidor de produção local, a biblioteca de planilhas não foi pedida ao abrir a grade e foi pedida uma vez no clique; a planilha foi baixada.
- **Telas.** As verificações de grade, telas, desfazer de linhas, colar, ordem estável, colunas fixas, cadastros paginados, concorrência e gerenciador de colunas foram aprovadas.
- Os testes automatizados foram aprovados (214).
- **Não foi medido em volume.** A base de desenvolvimento tem 1.707 conexos. O ganho numa planilha de 168 mil linhas e o comportamento do tempo máximo de 60 segundos numa base desse tamanho não foram exercitados.
- A atualização não foi exercitada num servidor real.
