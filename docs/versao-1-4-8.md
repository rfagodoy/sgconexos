# Versão 1.4.8

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.8 |
| Data | 30 de outubro de 2026 |
| Substitui | 1.4.7 |
| Instalador | sgconexos-setup-1.4.8.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta é uma versão **de segurança**: ela zera os 20 alertas de vulnerabilidade que o GitHub apontava nos componentes do sistema. Nada muda no uso do sistema.

As notas também trazem, no fim, o **diagnóstico** de duas diferenças encontradas na Conferência com o SharePoint (os centavos do Valor Bruto e o Cliente em branco). As correções delas mudam a forma como os dados são guardados e ficam para a próxima versão, depois de decididas.

---

## O que muda

### Correção de segurança: componente das telas e do servidor (crítica)

O componente que faz as telas conversarem com o servidor (TanStack Start) tinha uma falha classificada como **crítica**: alguém, mesmo sem login, podia montar um link para o sistema e mandá-lo a um usuário, por exemplo por e-mail. Se esse usuário abrisse o link estando logado, um código do atacante rodaria no endereço do próprio sistema, com as permissões dele. O componente foi atualizado para a versão corrigida.

### Demais componentes atualizados

| Componente | Para que serve no sistema | Situação antes |
|---|---|---|
| nodemailer | Envio de e-mail configurado pelo administrador | 7 alertas moderados (risco baixo) |
| seroval | Conversão dos dados entre servidor e tela | 2 alertas moderados (sem efeito no sistema) |
| zod | Validação dos dados que chegam ao servidor | alerta alto (sem efeito no sistema; atualizado assim mesmo) |
| @azure/msal-node | Vem com o driver do SQL Server | alerta alto (sem efeito: o sistema entra no SQL Server com usuário e senha) |
| uuid | Vem com o leitor de planilhas | alerta moderado (sem efeito no sistema) |
| vitest, tinypool | Testes automáticos, só no ambiente de desenvolvimento | 5 alertas (não vão para o instalador) |

Depois da atualização, a verificação de segurança dos componentes (`npm audit`) não aponta nenhuma vulnerabilidade.

### Como foi conferido

Além dos testes automáticos de sempre, o sistema com os componentes novos foi exercitado de ponta a ponta no navegador: entrada no sistema, recusa de chamadas sem sessão (todas as protegidas recusadas), grade de Conexos (edição, totalizador, auditoria e exclusão), cadastros paginados, desfazer de linhas, colunas de usuário, telas de erro e uma **importação completa de 21 mil linhas da carga do cliente**, com o Desfazer no fim.

---

## Diagnóstico: os centavos da Conferência com o SharePoint

Na Conferência da carga de 21/10, o sistema ficou **R$ 0,89 acima** no Valor Bruto - R$ e **R$ 0,88 acima** no Valor Líquido - Repasse, num total de R$ 308,9 bilhões.

**A causa é a Taxa de Conversão.** No SharePoint ela tem até 14 casas decimais (por exemplo, 4,17961224375275 no conexo 109584). O sistema guarda os números com até 10 casas, e a taxa entra como 4,1796122438. Num conexo de Venda Bruta alta isso dá até R$ 0,0004 de diferença; somado em 52.202 conexos, dá os R$ 0,89. O Valor Líquido herda a mesma diferença.

Foi conferido que:

- a Venda Bruta, a Taxa e as Deduções da planilha de carga são **idênticas** às do SharePoint, conexo a conexo;
- no SharePoint, o Valor Bruto - R$ é exatamente Venda Bruta × Taxa;
- refazendo a conta com a taxa cortada em 10 casas, a diferença calculada é de R$ 0,892.

**Correção proposta (próxima versão):** guardar a Taxa de Conversão com mais casas decimais e, depois de instalar, recarregar a taxa com uma carga de atualização (as mesmas linhas, com ID). Nenhum outro valor é afetado.

## Diagnóstico: Cliente em branco nos conexos 104986 a 105047

**A causa é a falta do Instrumento de licenciamento.** Nessas linhas, a planilha traz o Cliente (13044 - YSU TV CANAL CUATRO, S.A DE C.V.), mas não o Instrumento de licenciamento. No sistema, o Cliente é uma parte do **contrato de venda**, e sem instrumento não há contrato de venda: o Cliente da linha não tem onde ser guardado. É o mesmo caso que a 1.4.6 resolveu para a Venda Bruta.

Na carga de 21/10 isso atinge **298 linhas**:

- 62 de Venda: 13044 - YSU TV CANAL CUATRO, S.A DE C.V. (os conexos 104986 a 105047);
- 236 de Reexibição: Grade nacional - Programação IURD das 06h30 as 07h15.

**Correção proposta (próxima versão):** o conexo passa a guardar o seu próprio Cliente quando não tem contrato de venda, como já acontece com a Venda Bruta. Depois de instalar, uma carga de atualização traz o Cliente dessas linhas.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.8.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.8".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.8".
- [ ] Entrar no sistema e abrir a tela de Conexos, a grade carrega normalmente.
- [ ] Editar uma célula e conferir que gravou.
- [ ] Abrir Administração › Importação.
