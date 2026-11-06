# Versão 1.4.13

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.13 |
| Data | 5 de novembro de 2026 |
| Substitui | 1.4.12 |
| Instalador | sgconexos-setup-1.4.13.exe |
| Migração de banco | **Sim** (044, 045 e 046). O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. Nenhum valor do cálculo é alterado. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz os ajustes pedidos na homologação: o rateio entre herdeiros passa a manter o Participante, as listas ganham a exportação para Excel, a inclusão de pessoas fica mais restrita onde o cliente pediu, Observações, Ordem, Data base e Orçamento passam a ser de cada conexo, e o Contratado e/ou favorecido ganha a cessão de direitos por conexo. Também corrige a ordem das linhas ao ordenar por colunas com valores repetidos.

---

## O que muda

### Rateio entre herdeiros

**O Participante é mantido.** As colunas Participante, CPF (Participante), Data de nascimento (Participante) e E-mail (Participante) continuam com os dados originais. Os dados do herdeiro vão para as colunas **Contratado e/ou favorecido**, **CPF do Contratado e/ou favorecido** e **Fornecedor SAP**. Os valores continuam divididos pelo percentual de cada herdeiro, como antes.

**O contrato não é alterado.** Essas três colunas costumam mostrar a contratada do contrato, que vale para todos os conexos dele. Na linha do rateio, elas mostram o herdeiro, só naquela linha.

**Participante falecido não é mais preenchido.** Ao cadastrar um herdeiro, o campo Participante falecido vem em branco. A coluna da grade mostra o que estiver no cadastro do participante: se o cadastro de quem faleceu já tiver esse campo preenchido, ele continua aparecendo.

**Aviso ao gerar.** Ao concluir o rateio, uma janela lembra de excluir o conexo que o originou. A exclusão continua sendo manual, e o Desfazer do rateio continua disponível.

**Só pessoa física.** A busca de herdeiro lista apenas pessoas físicas, e o servidor recusa herdeiro pessoa jurídica.

### Cadastrar herdeiro

Na janela "Incluir nova pessoa", aberta pelo botão de cadastrar herdeiro:

- só aparecem os cards **Pessoa Física Brasileira** e **Pessoa Física Estrangeira**;
- **Código SAP** e **E-mail** não são obrigatórios.

Nas demais inclusões, os dois campos continuam obrigatórios. Ao editar um cadastro em Cadastros › Pessoas, um desses campos que já esteja vazio pode continuar vazio. Assim, um herdeiro sem Código SAP pode ter outros dados alterados.

### Código SAP repetido

Ao incluir uma pessoa, se o Código SAP informado já existir, o sistema informa o nome de quem o utiliza e **não grava o registro**. Vale para toda inclusão pela tela: rateio, Cadastros › Pessoas, contratos e a grade de Conexos.

A verificação não bloqueia a edição de cadastros que já estejam duplicados nem a importação de planilha. Código SAP vazio não conta como repetido.

### Lista do Participante

Ao dar duplo clique na célula Participante da tela de Conexos, a lista mostra só **pessoas físicas brasileiras e estrangeiras**. O mesmo vale para os cards de "Incluir nova pessoa" abertos a partir dessa célula e da troca de participante. Cliente, Contratada e Interveniente continuam com a lista completa. Uma linha que já tenha pessoa jurídica como participante continua exibindo esse valor.

### Observações, Ordem, Data base e Orçamento são de cada conexo

Até aqui, essas quatro colunas da tela de Conexos ficavam gravadas no licenciamento ou na reexibição, que são compartilhados. Na homologação, editar as Observações de um conexo alterou os 383 conexos do mesmo licenciamento.

Agora cada conexo tem os próprios valores, e editar uma linha muda só aquela linha. A planilha de atualização segue a mesma regra. Conexos gerados a partir do produto nascem com os valores do licenciamento ou da reexibição. Ao regerar, o conexo novo recupera o que estava no conexo equivalente.

**Mudança de comportamento:** alterar esses campos na tela de Produtos não muda mais os conexos que já existem. Vale só para os que forem gerados depois.

### Cessão de direitos no Contratado e/ou favorecido

A coluna Contratado e/ou favorecido passa a funcionar como a coluna Participante:

- o duplo clique abre a troca **só naquele conexo**, com motivo obrigatório; o contrato não muda;
- a lista traz todas as pessoas, inclusive pessoas jurídicas, e "Incluir nova pessoa" mostra os quatro tipos de cadastro;
- o rodapé da lista tem **Corrigir o nome**, que corrige a grafia no Cadastro de Pessoas, com a confirmação de onde o nome aparece. Vale para todos os conexos e contratos da pessoa, e o contratado do conexo continua o mesmo;
- a célula mostra o selo "trocado", e a nova coluna **Contratado original** diz quem estava antes;
- os botões **Trocar contratado…** e **Histórico do contratado** aparecem ao selecionar linhas;
- conexo Pago fica de fora, salvo se marcado, e existe a opção de valer também para os conexos futuros da obra;
- na regeração, o conexo novo recupera a troca do conexo equivalente;
- na planilha de atualização, um Contratado diferente troca só naquele conexo, com motivo "Importação". Se o conexo já teve o contratado trocado, vale a troca registrada e a linha vira um aviso.

**Mudança de comportamento:** a célula não troca mais a contratada do contrato inteiro. Isso passa a ser feito só na tela de Contratos. Colar e desfazer também não trocam o Contratado, como já acontece com o Participante.

### Ordem das linhas ao ordenar

Ao ordenar por uma coluna com valores repetidos, como Participante, a mesma consulta podia devolver os empatados em ordem diferente. Com isso, entre uma página e outra, um conexo podia aparecer duas vezes e outro não aparecer. No modo "Todos", linhas da consulta anterior podiam continuar na tela depois de aplicar um filtro. A exportação de Conexos, que baixa em blocos, também estava sujeita a isso.

Agora o ID desempata toda ordenação, e a grade não deixa mais linhas repetidas na tela.

### Desfazer limpa o que foi copiado

Qualquer desfazer, pelo Ctrl+Z ou pelo botão, limpa o que estava copiado e zera a quantidade do botão Colar. Se não houver nada para desfazer, a cópia continua.

### Exportar para Excel

As telas de **Cadastros** (Pessoas, Funções, Índices, Moedas, Orçamento, Origem da despesa, Países, Situações de pagamento, Tipos de obra e Tipos de solicitação), **Contratos** e **Produtos** ganharam o botão **Exportar**.

- Sem filtro, a planilha leva **todos os registros**, e não só a página aberta.
- Com busca ou filtro, leva **só os registros encontrados**, na ordem da tela.
- As colunas são as da tela, na ordem da tela.

Quem pode visualizar a tela pode exportar: não há permissão nova. Essas planilhas não têm reimportação, por isso não têm células protegidas.

---

## O que acontece com os dados na atualização

- A tabela de conexos ganha a coluna do favorecido e a da data base. O histórico e as regras de troca passam a indicar se a troca é do Participante ou do Contratado.
- **Observações, Ordem, Data base e Orçamento são copiados para cada conexo**, com o que a tela mostra hoje. O licenciamento e a reexibição guardam os próprios valores. Na homologação, o texto de teste gravado nos 383 conexos do licenciamento de "A Terra Prometida" também é copiado e precisa ser corrigido à mão.
- **Os rateios gerados pelas versões 1.4.11 e 1.4.12 são convertidos:** o herdeiro passa para Contratado e/ou favorecido, e o Participante volta a ser o do conexo de origem. Nenhum valor é alterado.
- **A conversão depende da linha de origem.** Se ela já tiver sido excluída, não há como saber quem era o participante: a linha fica como está e o ID sai em `logs\instalacao-banco.log`, na pasta do sistema.
- **Por isso, não exclua as linhas de origem dos rateios antigos antes de atualizar.**
- Os cadastros de herdeiros já criados com o campo Participante falecido preenchido não são alterados.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.13.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente. O instalador faz o backup do banco antes da migração.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.13".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.13".
- [ ] Em `logs\instalacao-banco.log`, a linha "Rateios convertidos para a regra nova" mostra a quantidade convertida, e nenhuma linha "Rateio NÃO convertido" aparece. Se aparecer, ela informa o ID do conexo.
- [ ] Um rateio novo mantém o Participante, preenche Contratado e/ou favorecido, CPF e Fornecedor SAP, e exibe o aviso de excluir a origem.
- [ ] Outro conexo do mesmo contrato continua com a contratada de antes.
- [ ] A célula Participante lista só pessoas físicas.
- [ ] Exportar uma lista sem filtro e depois com filtro: a quantidade de linhas bate com o total exibido na tela.
- [ ] Em `logs\instalacao-banco.log`, a linha "Atributos copiados para os conexos" mostra o total de conexos.
- [ ] Editar as Observações de um conexo: o outro conexo do mesmo licenciamento não muda.
- [ ] Trocar o Contratado de um conexo: outro conexo do mesmo contrato não muda, e a tela de Contratos continua com a contratada de antes.
- [ ] Na célula Contratado, usar "Corrigir o nome": o nome novo aparece no Cadastro de Pessoas e em todos os conexos da pessoa.
- [ ] Em "Todos", filtrar, ordenar por Participante, rolar até perto da linha 1.000 e aplicar outro filtro: só aparecem as linhas do filtro.
- [ ] Copiar, colar e desfazer: o botão Colar fica sem a quantidade.

---

## Verificação feita antes da entrega

- Testes automatizados, 173 no total, todos aprovados, incluindo os novos do rateio, da validação do cadastro, do conteúdo da planilha e da ordem da grade.
- Paridade do cálculo (RF007) entre o sistema e o banco: sem nenhuma diferença nas 1.707 linhas do ambiente de desenvolvimento.
- A importação de atualização foi conferida com os quatro atributos e o Contratado: grava no conexo, não muda o licenciamento nem o contrato, e o desfazer da carga restaura tudo. Nesse teste, as linhas chegam com a pessoa já resolvida. A leitura da coluna a partir de uma planilha real não foi exercitada com o Contratado.
- A troca do Contratado foi conferida na tela, no servidor, na importação e na regeração: não toca o contrato nem o participante, aceita pessoa jurídica, deixa o conexo Pago de fora, e o histórico não se mistura com o do Participante.
- "Corrigir o nome" pela coluna do Contratado foi conferido na tela: mostra o impacto, recusa nome de outro cadastro, grava o nome novo e não muda o contratado do conexo nem o contrato.
- Verificação de ponta a ponta no ambiente de desenvolvimento, com telas e banco de verdade (`scripts/verificar-rateio-herdeiros-e2e.ts`), toda aprovada:
    - rateio: Participante mantido, herdeiro nas colunas do Contratado, partes do contrato intactas, valores divididos e herdeiro pessoa jurídica recusado;
    - troca do Contratado na linha do rateio: vale para um conexo, e o contrato não muda;
    - migração 044: linha antiga convertida, busca atualizada, linha sem origem mantida e listada no log, e segunda execução sem efeito;
    - Observações editadas na tela: gravam no conexo, sem mudar o conexo do mesmo licenciamento nem o licenciamento;
    - copiar, colar e desfazer: o botão Colar fica sem a quantidade e desabilitado;
    - inclusão de herdeiro: dois cards, Participante falecido vazio, Código SAP repetido recusado na tela e sem gravar, gravação sem Código SAP e sem e-mail;
    - célula Participante oferece pessoa física e não oferece pessoa jurídica;
    - aviso de excluir a origem exibido;
    - exportação em Pessoas, Contratos, Produtos e Moedas: todos os registros e as colunas da tela. Em Pessoas, com busca, só os encontrados.
- Os outros cadastros simples usam o mesmo componente de Moedas e não foram exportados um a um. A exportação com filtro de coluna também não foi exercitada: ela usa a mesma consulta da busca.
- A correção da ordem é coberta por um teste do texto da consulta. O defeito depende do plano escolhido pelo banco: ele apareceu no ambiente de desenvolvimento em parte das execuções anteriores à correção, com até 380 de 1.707 linhas fora da paginação. As linhas órfãs do print da homologação não foram reproduzidas na tela. A causa foi deduzida do print, dos 32 conexos repetidos medidos na homologação e do comportamento do React com chaves repetidas.
- A cópia da migração 045 foi executada só nas 1.707 linhas do ambiente de desenvolvimento, não no volume da homologação.
- A atualização ainda não foi exercitada num servidor real; a primeira atualização recomendada é a de homologação.
