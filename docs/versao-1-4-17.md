# Versão 1.4.17

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.17 |
| Data | 10 de novembro de 2026 |
| Substitui | 1.4.16 |
| Instalador | sgconexos-setup-1.4.17.exe |
| Migração de banco | Sim: 047, um índice novo. Roda sozinha na atualização, em segundos. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão trata o tempo esgotado na fase "Atualizando conexos existentes" da importação. O restante é o mesmo da 1.4.16.

---

## O que muda

### A fase "Atualizando conexos existentes" não repete a consulta pesada

Em 10/11/2026, a importação da "Carga 167912 - 21.10.2026.xlsx" parou duas vezes nessa fase, com "Timeout: Request failed to complete in 300000ms". O sistema desfez sozinho o que tinha entrado, como previsto. O mesmo erro já tinha aparecido em outubro.

Nessa fase, o sistema separa as linhas que atualizam um conexo que já existia das linhas que a própria carga acabou de incluir. Para isso, procura o ID de cada linha na lista do que a carga criou. Havia dois problemas:

- essa procura não tinha índice, e cada linha podia percorrer a lista inteira;
- ela era refeita a cada lote de 5.000 linhas.

Agora:

- **Índice novo (migração 047):** a procura vira uma busca direta.
- **Lista apurada uma vez só:** a fase apura uma única vez quais linhas são de atualização, e os lotes seguem essa lista, como a fase "Criando conexos" já fazia.
- **Estatísticas atualizadas:** antes de gravar, e de novo antes das atualizações, o sistema atualiza as estatísticas das tabelas de trabalho da importação. Assim o SQL Server planeja as consultas sabendo que elas acabaram de receber a planilha inteira. Se o login do sistema não tiver permissão para isso, a importação segue normalmente e só fica um aviso no log.

### O erro de tempo esgotado diz qual instrução estourou

Até aqui, Administração › Erros mostrava só "Request failed to complete in 300000ms", sem dizer o que o banco estava fazendo. Agora, no tempo esgotado, o detalhe da ocorrência traz o começo da instrução SQL. Se o problema voltar em qualquer tela, dá para saber exatamente onde.

### O que continua igual

- O desfazer automático da carga interrompida, que existe desde a 1.4.3.
- As regras de importação da 1.4.16 (Participante sempre pessoa física).

---

## O que acontece com os dados na atualização

- A migração 047 cria um índice em `conexos_import_mapa`. Nenhum dado muda.
- A configuração da instalação (.env) é mantida como está.

---

## Antes de importar de novo a carga completa

Os cadastros de pessoas, contratos e obras que hoje estão na base vieram da importação de **30/10/2026, 09:43**, que nunca foi desfeita. Os conexos dela foram excluídos pela grade em 10/11, mas excluir conexos não remove cadastros.

Para começar a carga do zero, desfaça essa importação na **Auditoria** antes de importar de novo. Se o Desfazer recusar, anote a mensagem.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.17.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.17".

Se a instalação atual for de uma versão anterior à 1.4.13, valem também as orientações das notas da 1.4.13, como não excluir as linhas de origem dos rateios antigos antes de atualizar. As migrações dela rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.17".
- [ ] Importar a carga completa: a fase "Atualizando conexos existentes" termina sem erro.
- [ ] Se ainda houver tempo esgotado, abrir a ocorrência em Administração › Erros e enviar o campo "instrucao" do detalhe.

---

## Verificação feita antes da entrega

- Uma importação completa de **168.000 linhas, todas com ID**, o mesmo cenário da carga do cliente, rodou de ponta a ponta na base de teste e depois foi desfeita:

  | Fase | Tempo |
  |---|---|
  | Cadastros auxiliares | 8,6 s |
  | Pessoas (4.500 criadas) | 6,7 s |
  | Contratos | 4,5 s |
  | Obras | 11,6 s |
  | Criando conexos (168.000) | 59,3 s |
  | **Atualizando conexos existentes** | **0,1 s** |
  | Estatísticas (duas vezes) | 1,5 s |
  | Desfazer da carga inteira | 19,5 s |

  O desfazer removeu os 168.000 conexos e as 4.500 pessoas, e a base voltou ao que era.

- Um tempo esgotado forçado (instrução de 5 s com limite de 2 s) chegou a Administração › Erros com a instrução no detalhe.
- Os testes automatizados foram aprovados.
- O tempo esgotado do servidor do cliente **não** foi reproduzido aqui: a consulta antiga já rodava em cerca de 1 s com 168 mil linhas nesta base. A correção ataca a causa mais provável, uma procura sem índice repetida a cada lote sobre estatísticas desatualizadas, e o diagnóstico novo mostra a instrução se o problema voltar.
- A atualização não foi exercitada num servidor real.
