# Versão 1.4.13

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.13 |
| Data | 5 de novembro de 2026 |
| Substitui | 1.4.12 |
| Instalador | sgconexos-setup-1.4.13.exe |
| Migração de banco | **Sim** (044). O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. Nenhum valor é alterado. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz os ajustes pedidos na homologação: o rateio entre herdeiros passa a manter o Participante, as listas ganham a exportação para Excel e a inclusão de pessoas fica mais restrita onde o cliente pediu.

---

## O que muda

### Rateio entre herdeiros

**O Participante é mantido.** As colunas Participante, CPF (Participante), Data de nascimento (Participante) e E-mail (Participante) continuam com os dados originais. Os dados do herdeiro vão para as colunas **Contratado e/ou favorecido**, **CPF do Contratado e/ou favorecido** e **Fornecedor SAP**. Os valores continuam divididos pelo percentual de cada herdeiro, como antes.

**O contrato não é alterado.** Essas três colunas costumam mostrar a contratada do contrato, que vale para todos os conexos dele. Na linha do rateio, elas mostram o herdeiro, só naquela linha. Trocar o Contratado numa linha de rateio também vale só para ela. Nas demais linhas, a troca continua valendo para o contrato inteiro.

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

### Exportar para Excel

As telas de **Cadastros** (Pessoas, Funções, Índices, Moedas, Orçamento, Origem da despesa, Países, Situações de pagamento, Tipos de obra e Tipos de solicitação), **Contratos** e **Produtos** ganharam o botão **Exportar**.

- Sem filtro, a planilha leva **todos os registros**, e não só a página aberta.
- Com busca ou filtro, leva **só os registros encontrados**, na ordem da tela.
- As colunas são as da tela, na ordem da tela.

Quem pode visualizar a tela pode exportar: não há permissão nova. Essas planilhas não têm reimportação, por isso não têm células protegidas.

---

## O que acontece com os dados na atualização

- A tabela de conexos ganha a coluna do favorecido do rateio.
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

---

## Verificação feita antes da entrega

- Testes automatizados, 170 no total, todos aprovados, incluindo os novos do rateio, da validação do cadastro e do conteúdo da planilha.
- Verificação de ponta a ponta no ambiente de desenvolvimento, com telas e banco de verdade (`scripts/verificar-rateio-herdeiros-e2e.ts`), toda aprovada:
    - rateio: Participante mantido, herdeiro nas colunas do Contratado, partes do contrato intactas, valores divididos e herdeiro pessoa jurídica recusado;
    - troca do Contratado na linha do rateio: vale para um conexo, e o contrato não muda;
    - migração 044: linha antiga convertida, busca atualizada, linha sem origem mantida e listada no log, e segunda execução sem efeito;
    - inclusão de herdeiro: dois cards, Participante falecido vazio, Código SAP repetido recusado na tela e sem gravar, gravação sem Código SAP e sem e-mail;
    - célula Participante oferece pessoa física e não oferece pessoa jurídica;
    - aviso de excluir a origem exibido;
    - exportação em Pessoas, Contratos, Produtos e Moedas: todos os registros e as colunas da tela. Em Pessoas, com busca, só os encontrados.
- Os outros cadastros simples usam o mesmo componente de Moedas e não foram exportados um a um. A exportação com filtro de coluna também não foi exercitada: ela usa a mesma consulta da busca.
- A atualização ainda não foi exercitada num servidor real; a primeira atualização recomendada é a de homologação.
