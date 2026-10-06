# Versão 1.1.9

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.9 |
| Data | 6 de outubro de 2026 |
| Substitui | 1.1.8 |
| Instalador | sgconexos-setup-1.1.9.exe |
| Migração de banco | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz a aba **Numeração** na Administração: um painel que mostra o estado da numeração dos conexos, para conferir com certeza onde a próxima importação vai começar, sem precisar de uma importação de teste.

---

## O que mudou

### Administração › Numeração

**Por que existe.** A numeração dos conexos foi corrigida na 1.1.7: a importação sem ID continua do maior ID + 1, o número de um conexo excluído nunca volta e o de uma carga desfeita volta. Faltava um jeito de conferir isso na instalação do cliente sem fazer uma importação de teste.

**O que o painel mostra.**

- **Conexos cadastrados**, com o menor e o maior ID.
- **Maior ID em uso.**
- **Números reservados por exclusão**: os números de conexos excluídos, que não voltam.
- **Próximo ID da importação**: o maior entre o maior ID e o maior número excluído, mais 1.
- **Números que não existem na sequência**: as faixas de números, de 1 até o próximo ID, que não pertencem a nenhum conexo, com o motivo de cada uma.
- **Conferências** automáticas, descritas abaixo.

Os motivos de um número não existir:

| Motivo | O que significa |
|---|---|
| Excluídos na tela | O conexo foi excluído. A tabela mostra quando e por quem. |
| Conexos gerados de novo (obra) | Os conexos de uma obra foram gerados de novo, e os antigos saíram. |
| Sem registro | Número anterior à 1.1.7, de carga desfeita no meio da numeração ou de importação que falhou. |

As conferências:

- o contador do banco está no lugar;
- nenhum ID aparece ao mesmo tempo como conexo e como excluído;
- nenhum ID que não seja número;
- nenhuma importação em andamento.

O painel só mostra: ler a numeração não muda nenhum ID.

**Realinhar contador.** O banco tem um contador próprio, usado pela inclusão manual de conexos na tela. A importação já o corrige sozinha antes de numerar. Quando o painel acusa que ele está fora do lugar, o botão **Realinhar contador** o corrige na hora.

| Situação do contador | O que acontece sem corrigir |
|---|---|
| À frente | Uma inclusão manual pularia números. |
| Atrás | Uma inclusão manual esbarraria num ID que já existe. |

O realinhamento:

- pede confirmação;
- não muda nenhum ID existente;
- fica registrado na Auditoria, com o tipo NUMERACAO.

**Reiniciar a numeração do 1.** Só aparece quando a base não tem nenhum conexo, para começar uma homologação limpa. Ele:

- apaga o registro dos números excluídos;
- faz a próxima importação começar em 1;
- desliga, nas importações antigas, o vínculo com os números dos conexos que elas criaram. Assim o "Desfazer" de uma carga antiga não apaga conexos novos que tenham recebido os mesmos números. O desfazer dessas cargas continua valendo para obras, contratos e pessoas.

Para usar, é preciso digitar REINICIAR. Não tem volta: o backup do banco é o único caminho para desfazer. Fica registrado na Auditoria.

**Quem usa.** A aba aparece para quem tem acesso à Administração. Os botões Realinhar e Reiniciar exigem a permissão de configurações do sistema. Os dois ficam bloqueados enquanto houver uma importação em andamento.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.9.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.8 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, substitui os arquivos e sobe o serviço novamente. Esta versão não tem migração de banco.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.9".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, por poucos minutos.

Quem ainda estiver na 1.1.7 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma. Na 1.1.8 há um recálculo automático das colunas calculadas no primeiro acesso.

---

## O que conferir depois de atualizar

- [ ] Abrir Administração › Numeração e conferir que o próximo ID da importação é o maior ID da grade de Conexos + 1 (ou o maior número excluído + 1, se for maior).
- [ ] Ler as conferências. Se o contador do banco aparecer fora do lugar, usar Realinhar contador e conferir que o painel passa a "Numeração em ordem".
- [ ] Conferir, na Auditoria, o registro do realinhamento.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Lógica do painel com conexos na base: conta do próximo ID, soma das faixas, contador à frente e atrás, Realinhar com registro na Auditoria, Reiniciar recusado | 9 conferências aprovadas |
| Lógica do painel com a base vazia (base nova, criada pelo instalador): Reiniciar libera os excluídos, desliga o vínculo das cargas antigas sem tocar no resto e devolve a numeração para 1 | 5 conferências aprovadas |
| Teste de navegador da aba: números iguais aos do servidor, faixas, conferências, Reiniciar escondido com conexos, Realinhar com confirmação e registro | 11 conferências aprovadas |
| Testes de navegador das versões anteriores (grade, filtros, copiar e colar, desfazer, telas, presença, autorização, gerenciador de colunas) | Aprovados |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, paridade do cálculo, checagem de tipos, lint e compilação de produção.
