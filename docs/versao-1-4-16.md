# Versão 1.4.16

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.16 |
| Data | 10 de novembro de 2026 |
| Substitui | 1.4.15 |
| Instalador | sgconexos-setup-1.4.16.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão leva para a importação por planilha a regra da 1.4.15: o Participante é sempre pessoa física. O restante é o mesmo da 1.4.15.

---

## O que muda

### Participante novo sem tipo nem documento entra como pessoa física

Quando a planilha traz um participante que ainda não existe no Cadastro de Pessoas, sem "Tipo de cadastro", CPF ou CNPJ, a importação criava a pessoa como **PJ Brasileira**. Era o padrão do cadastro, e é a origem dos participantes pessoa jurídica sem documento que existem hoje na base.

Agora essa pessoa é criada como **PF Brasileira**. A coluna Contratada não muda: a pessoa nova sem tipo nem documento continua sendo criada como PJ Brasileira.

Quando a planilha traz o tipo ou o documento, nada muda: CPF continua criando pessoa física, e CNPJ, pessoa jurídica.

### Linha nova com Participante pessoa jurídica fica de fora

A importação considera o participante pessoa jurídica quando a planilha diz isso de uma destas formas:

- a coluna "Tipo de cadastro" do participante é PJ Brasileira ou PJ Estrangeira;
- não há tipo, e a linha traz CNPJ sem CPF.

Nesse caso, a linha de inclusão **não vira conexo** e a pessoa não é cadastrada:

- a conferência mostra o item **"Participante pessoa jurídica"**, entre as linhas que ficam de fora;
- a planilha de inconsistências marca essas linhas com o que fazer: informar o CPF e o tipo PF, ou passar a empresa para a coluna Contratada;
- depois de aplicar, cada linha fica nas pendências da importação, com o motivo.

### A planilha de atualização não troca o Participante para pessoa jurídica

Esse era o ponto que a 1.4.15 deixou em aberto. A linha de atualização **não troca** o participante do conexo quando:

- a planilha descreve o participante como pessoa jurídica (mesmas regras acima); ou
- a pessoa indicada já está cadastrada como pessoa jurídica.

Os outros campos da linha são atualizados normalmente. A troca recusada vira a pendência "Participante não trocado", e a conferência já avisa as linhas do primeiro caso no item **"Participante pessoa jurídica (atualização)"**.

A linha que apenas repete o participante que o conexo já tem não gera aviso.

### O que continua igual

- Os conexos que já têm pessoa jurídica como participante continuam como estão, e o cadastro dessas pessoas não muda.
- A troca do Participante pela tela continua oferecendo pessoas físicas brasileiras e estrangeiras.
- A troca do Contratado e/ou favorecido continua aceitando todos os tipos de cadastro.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.
- As regras novas valem para as importações feitas depois da atualização.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.16.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.16".

Se a instalação atual for de uma versão anterior à 1.4.13, valem também as orientações das notas da 1.4.13, como não excluir as linhas de origem dos rateios antigos antes de atualizar. As migrações dela rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.16".
- [ ] Importar uma planilha com um participante novo sem tipo e sem documento: depois de aplicar, a pessoa aparece no Cadastro de Pessoas como PF Brasileira.
- [ ] Importar uma linha nova com participante "PJ Brasileira" (ou só com CNPJ): a conferência mostra "Participante pessoa jurídica", e a linha fica de fora.
- [ ] Na planilha de atualização, indicar uma pessoa jurídica como participante de um conexo: o participante não muda, e a pendência "Participante não trocado" aparece.

---

## Verificação feita antes da entrega

- A regra que decide se o participante é pessoa jurídica existe em duas versões, uma para a tela de conferência e outra para a gravação. As duas foram comparadas nos mesmos 12 casos, no SQL Server, e deram o mesmo resultado.
- Uma importação de ponta a ponta na base de teste, depois desfeita, confirmou cada caso:
  - o participante sem documento foi criado como pessoa física, e a linha virou conexo;
  - as duas linhas novas com pessoa jurídica ficaram de fora, sem criar cadastro;
  - as duas linhas de atualização não trocaram o participante e geraram a pendência.
- Os testes automatizados foram aprovados.
- A atualização não foi exercitada num servidor real.
