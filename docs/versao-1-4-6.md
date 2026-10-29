# Versão 1.4.6

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.6 |
| Data | 29 de outubro de 2026 |
| Substitui | 1.4.5 |
| Instalador | sgconexos-setup-1.4.6.exe |
| Migração de banco | **Sim** (040). O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. Nenhum valor calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão faz a **Venda Bruta** passar a ser de cada conexo, como já acontece com a Taxa de Conversão e as Deduções desde a 1.3.0. Ela resolve a divergência da Conferência com o SharePoint nos conexos 194094 e 194095 (Reis), explicada no documento "Venda Bruta numa reexibição sem contrato de venda".

---

## O que muda

### A Venda Bruta é de cada conexo

**Antes (até a 1.4.5).** A Venda Bruta ficava no **contrato de venda**: um valor só para todos os conexos daquela venda. Um conexo sem contrato de venda, como uma reexibição sem Instrumento de Licenciamento, não tinha onde guardá-la:

- na tela de Conexos, o valor digitado na coluna Venda bruta **sumia sem aviso**;
- na carga, a Venda Bruta da linha **era descartada**;
- o Valor Bruto - R$ e o Valor Líquido - Repasse desses conexos ficavam zerados, enquanto o SharePoint, que guarda a Venda Bruta por linha, os calculava.

**Agora.** Cada conexo tem a sua própria Venda Bruta, com ou sem contrato de venda.

- **Tela de Conexos.** A coluna Venda bruta grava no próprio conexo. Editar um conexo muda só aquela linha, e o Valor Bruto - R$ e o Valor Líquido - Repasse são recalculados na hora.
- **Carga.** A Venda Bruta da linha vai para o conexo, também quando a linha não tem Instrumento de Licenciamento. Na carga de atualização (linhas com ID), ela muda só aquele conexo.
- **Linhas do mesmo contrato com Venda Brutas diferentes** usam o mesmo contrato de venda, cada conexo com a sua Venda Bruta. Antes, o sistema criava um contrato de venda separado para cada valor diferente.
- **Conferência com o SharePoint.** Uma Venda Bruta diferente da do SharePoint passa a ter **planilha de correção**, como a Taxa de Conversão e as Deduções.
- **Desfazer.** O Desfazer da carga devolve a Venda Bruta anterior de cada conexo.

### Cadastro do contrato de venda

O cadastro do contrato de venda não tem mais os campos **Venda bruta** e **Valor bruto do contrato** (que era a própria venda bruta, em contrato em Real). Os percentuais continuam no contrato. A coluna "Valor bruto do contrato" também saiu da tela de Conexos.

### Aviso no lugar do valor que sumia

Na tela de Conexos, os campos que continuam sendo do contrato de venda (vigência, país, observações, % sobre venda parcial), quando editados num conexo sem contrato de venda, agora mostram um aviso explicando que o valor não foi gravado. Antes o valor sumia sem explicação.

---

## O que acontece com os dados na atualização

- A atualização **copia** a Venda Bruta de cada contrato de venda para todos os conexos dele. Cada conexo fica com exatamente o valor que usava antes, por isso **nenhum valor calculado muda** e não há recálculo.
- Conexos sem contrato de venda ficam com a Venda Bruta em branco, como estavam, até alguém informá-la pela tela ou pela carga.
- Os campos Venda bruta e Valor bruto do contrato são apagados do contrato de venda. O backup que o instalador faz antes os guarda.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.6.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.6".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.6".
- [ ] Na tela de Conexos, os conexos de venda mostram a mesma Venda bruta e o mesmo Valor Bruto - R$ de antes.
- [ ] No conexo 194094, digitar a Venda bruta na tela grava o valor e atualiza o Valor Bruto - R$ e o Valor Líquido - Repasse.
- [ ] Uma carga com reexibição sem Instrumento de Licenciamento e com Venda Bruta deixa o valor no conexo.

---

## Pessoas que sobraram depois do Desfazer

Na manhã de 29/10/2026, depois de desfazer a carga importada com a 1.4.5, ficaram pessoas cadastradas que a carga deveria ter levado embora. **O Desfazer não mudou**: ele apaga as pessoas que a carga registrou como criadas por ela, e a verificação desta versão confirma isso (carga completa seguida do Desfazer: as pessoas criadas pela carga saem e o cadastro volta ao número de antes).

As pessoas que sobraram vêm, muito provavelmente, das tentativas que caíram na 1.4.3 e na 1.4.4. Nelas, a verificação automática desfez a carga enquanto ela ainda rodava. A aplicação continuou, inseriu pessoas e não conseguiu mais registrá-las como criadas pela carga. A carga seguinte encontrou essas pessoas já cadastradas e as tratou como existentes, então o Desfazer dela não as apaga. A causa foi corrigida na 1.4.5.

Para confirmar e limpar essas pessoas, é preciso olhar o banco do cliente: a consulta foi enviada à parte. Nada é apagado sem essa conferência.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Migração sobre a base de desenvolvimento: 1.707 conexos, 352 com Venda Bruta, **nenhuma diferença** entre a Venda Bruta copiada e a do contrato | Aprovado |
| Paridade do cálculo (SQL da tela × cálculo do sistema) depois da migração: 1.707 conexos × 19 colunas, zero diferenças | Aprovado |
| Migração aplicada duas vezes (não muda nada na segunda) e instalação do zero (schema novo mais todas as migrações) | Aprovado |
| Tela de Conexos no navegador: Venda bruta editada num conexo recalcula o Valor Bruto dele, e o do vizinho do mesmo contrato não muda | Aprovado |
| Carga completa: reexibição sem Instrumento fica com a Venda Bruta; duas linhas do mesmo contrato com Venda Brutas diferentes ficam no mesmo contrato, cada uma com a sua; o Desfazer apaga tudo, pessoas inclusive | Aprovado |
| Carga de atualização: a Venda Bruta vai para o conexo e o Desfazer a devolve | Aprovado |
| Testes automáticos, checagem de tipos, lint e compilação de produção | Aprovado |
