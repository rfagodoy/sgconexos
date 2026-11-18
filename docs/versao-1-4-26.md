# Versão 1.4.26

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.26 |
| Data | 18 de novembro de 2026 |
| Substitui | 1.4.25 |
| Instalador | sgconexos-setup-1.4.26.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige um defeito introduzido na 1.4.24 e ajusta dois pontos que só apareceram ao medir o sistema com a carga inteira (167.912 conexos). **Quem ainda não instalou a 1.4.24 ou a 1.4.25 deve instalar direto esta.**

---

## O que muda

### Requisição abandonada deixa de ser gravada como erro

**O defeito.** Na 1.4.24 o servidor passou a perceber quando o navegador desiste de uma requisição (a pessoa troca de tela, fecha a aba, muda o filtro), para cancelar no banco a consulta que estava rodando. O efeito colateral: cada uma dessas desistências passou a ser gravada como erro, no arquivo de log e em **Administração › Erros** ("This operation was aborted"). Nenhum dado era afetado e nenhuma tela mudava, mas o registro de erros enchia de linhas que não eram erro, escondendo os de verdade.

**A correção.** O aviso de desistência agora chega só a quem precisa dele, a consulta da grade. O resto do sistema não o vê mais, e nada é gravado quando alguém simplesmente sai de uma tela. O cancelamento da consulta no banco continua funcionando.

As linhas "This operation was aborted" que já estiverem em Administração › Erros podem ser ignoradas; elas saem sozinhas em 90 dias.

### Tempo máximo da consulta da grade: de 60 para 120 segundos

Medido com a carga inteira, o uso normal mais pesado da grade levou 40 segundos numa máquina de desenvolvimento: um bloco do fim do modo "Todos", com filtro e ordenação por uma coluna calculada. Com o limite em 60 segundos, um servidor um pouco mais lento cortaria essa consulta. O limite passa a 120 segundos e continua ajustável em `SG_CONSULTA_TELA_SEG`, no `.env`.

### Exportação: blocos menores e aviso quando falha

**O problema.** Para exportar, a tela busca as linhas em blocos. Com a carga de 168 mil conexos e as 77 colunas da visão padrão, um bloco de 20 mil linhas passa dos 32 MB que o servidor aceita por resposta: a exportação parava no primeiro bloco, com erro, **sem nenhum aviso na tela**.

**O que foi feito.**

- Os blocos passam a ter 5 mil linhas. Com isso todas as linhas chegam ao navegador.
- Se a exportação falhar, a tela avisa: "Não foi possível exportar a planilha."

**O que continua sem solução nesta versão.** Com todas as linhas no navegador, falta montar o arquivo, e isso custa cerca de 39 MB de memória por mil linhas. Para a base inteira são uns 6,5 GB, mais do que uma aba de navegador consegue usar: a exportação de **todos os 168 mil conexos com 77 colunas não termina**. Exportações menores (um filtro, uma obra, um período) funcionam. A exportação completa passa a funcionar com a geração da planilha no servidor, prevista para a 1.4.27.

### Roteiros de verificação atualizados

Sete roteiros de teste que reprovavam foram corrigidos e um foi removido. Nenhum apontava defeito do sistema: estavam desatualizados em relação a regras que mudaram (participante só pessoa física, janela de troca refeita, colunas de usuário padrão), dependiam de um arquivo no computador de quem os escreveu, ou contavam errado. Isso não muda nada para quem usa o sistema.

---

## O que as medições mostraram

Feitas no ambiente de desenvolvimento, com a carga de 167.912 conexos, 6.204 pessoas, 7.791 contratos e 109 obras.

| O que | Tempo |
|---|---|
| Primeira página da grade, sem filtro | 0,1 s |
| Filtro de texto, busca global, totais do rodapé, listas de valores do filtro | 0,2 a 4 s |
| Filtro numa coluna calculada com ordenação por outra | 1 s |
| Ordenar a grade inteira por uma coluna calculada | 17 s |
| Modo "Todos": bloco do fim, com filtro e ordenação por calculada | 40 s |
| Importação de atualização: aplicar 20.000 linhas (62.415 campos) | 62 s |
| Desfazer essas 20.000 linhas | 49 s |
| Desfazer a carga inteira (167.912 conexos, 6.204 pessoas, 7.791 contratos, 109 obras) | 92 s |

Pelo ritmo medido, uma planilha de atualização com as 168 mil linhas leva cerca de 9 minutos para aplicar. A estimativa da auditoria, com o código anterior à 1.4.24, era de 2,5 a 3 horas.

Dois pontos ficam para acompanhar na homologação: ordenar por coluna calculada (17 s) e o modo "Todos" com ordenação por calculada (40 s) são lentos. Funcionam, mas é onde um servidor mais fraco pode incomodar.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.26.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.26".
6. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for de uma versão anterior à 1.4.25, valem também as orientações das notas das versões intermediárias, em especial a da 1.4.23 (guardar uma cópia do `.env`) e a da 1.4.22 (logs com mais de 90 dias são apagados). As migrações delas rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.26".
- [ ] Depois de alguns minutos de uso normal (abrir a grade, trocar de tela, fechar uma aba), Administração › Erros **não** ganha linhas novas de "This operation was aborted".
- [ ] A grade de Conexos abre, filtra e ordena, inclusive no modo "Todos".
- [ ] Exportar "Dados atuais" com um filtro aplicado (por exemplo, uma obra) baixa a planilha.

---

## Verificação feita antes da entrega

- **Requisições abandonadas.** No servidor de produção montado no ambiente de desenvolvimento, três execuções do roteiro de abas de trabalho gravavam 30 erros na 1.4.24 e 33 na 1.4.25. Com a correção, nenhuma linha entrou no arquivo de log nem em Administração › Erros, em cinco execuções. O teste que prova o cancelamento da consulta no banco continua aprovado.
- **Exportação.** Na base inteira, pela tela: antes, erro 500 no primeiro bloco e nenhum aviso; depois, as 38 chamadas terminam sem erro. O download da base inteira não saiu em 20 minutos, pelo motivo de memória descrito acima; a montagem do arquivo foi medida à parte com 10, 20 e 40 mil linhas e cresce em linha reta.
- **Roteiros corrigidos.** Os sete passam na base com a carga inteira: `verificar-atualizacao` (61 verificações), `verificar-carimbo-importacao` (8), `verificar-participante-e2e` (9), `verificar-colunas-usuario-e2e` (17), `verificar-grade-planilha-e2e` (22), `verificar-campos-recusados` (11) e `verificar-abas-e2e` (23, em cinco execuções seguidas). `verificar-correcao-compartilhada` (13) também passa, com 8 GB de memória para o Node neste volume.
- Os testes automatizados foram aprovados (221).
- As medições foram feitas numa máquina de desenvolvimento, com o banco na mesma máquina. Num servidor com o banco em outra máquina os tempos mudam.
- A atualização não foi exercitada num servidor real.
