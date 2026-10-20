# Versão 1.2.4

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.2.4 |
| Data | 20 de outubro de 2026 |
| Substitui | 1.2.3 |
| Instalador | sgconexos-setup-1.2.4.exe |
| Migração de banco | Não. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige a **importação de planilhas grandes**. Uma carga de cerca de 167 mil linhas, e também uma de 80 mil, parava na etapa **Pessoas** com a mensagem "Timeout: Request failed to complete in 300000ms". Agora as duas etapas que preparam os cadastros, **Pessoas** e **Obras**, ficam muitas vezes mais rápidas, e a mesma planilha de 167.912 linhas importa do começo ao fim.

---

## O que muda

### Importação: etapa Pessoas

**Antes.** Para montar as pessoas da carga, o sistema fazia duas coisas caras:

- procurava cada pessoa da planilha no cadastro inteiro, uma de cada vez. O tempo crescia com a planilha **e** com o cadastro, por isso piorava a cada carga;
- para escolher o valor de cada campo (CPF, e-mail, data de nascimento, Fornecedor SAP…), ordenava todas as linhas da planilha cerca de vinte vezes, levando junto o conteúdo inteiro de cada linha.

Com 80 mil linhas ou mais, a consulta passava dos 5 minutos que o sistema permite e a importação parava.

**Agora.**

- O cadastro é consultado **uma vez só** e cruzado com a planilha de uma vez.
- O valor de cada campo é escolhido num **único agrupamento** das linhas, sem as ordenações repetidas.

**A regra não mudou.** Fica, para cada campo, o valor preenchido (no CPF e no CNPJ, diferente de "0") que aparece em mais linhas da pessoa; no empate, o da primeira linha. Os avisos de "aparece com 2 valores diferentes" continuam os mesmos.

**Um detalhe.** Quando a mesma pessoa é, na mesma linha, o participante **e** a empresa contratada, o sistema passa a ler sempre a parte do participante primeiro. Antes a escolha entre as duas variava. Isso não muda o cadastro gravado: os valores escolhidos são os mesmos.

### Importação: etapa Obras

A busca das obras da planilha no cadastro tinha o mesmo padrão e recebeu a mesma correção.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.2.4.exe para o servidor.
2. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. O instalador para o serviço, faz o backup do banco, substitui os arquivos e sobe o serviço novamente. Não há migração nesta versão.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.2.4".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.2.4".
- [ ] **Antes de importar de novo, desfaça as cargas interrompidas.** Uma carga que para no meio já gravou o que veio antes da etapa Pessoas (cadastros auxiliares novos, como funções e situações), e o sistema bloqueia as importações seguintes até ela ser resolvida. Para cada tentativa que parou com o erro de 300000ms:
  1. na **Auditoria**, localize a linha "Importação INTERROMPIDA na fase "Pessoas"" e use **Desfazer**;
  2. se a tela de Conexos ainda disser que há uma importação bloqueada, um administrador libera em **Administração › Importação › Liberar importação**. Libere só depois do Desfazer.
- [ ] Importar de novo a planilha grande. O cartão de importação passa por **Pessoas** e segue pelas etapas seguintes até **Concluindo**.
- [ ] Ao final, a Auditoria mostra a linha da carga com o número de conexos criados.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| A planilha do cliente, de 167.912 linhas, importada inteira numa base de teste, com o mesmo limite de 5 minutos por consulta: todas as etapas terminaram (a mais longa levou 3 min 42 s), e a carga completa levou 17,9 minutos; depois, a carga foi desfeita | Aprovado |
| Etapa Pessoas sobre a mesma planilha: de mais de 5 minutos para 34 segundos | Aprovado |
| Mesmo resultado: nas primeiras 20 mil linhas, a versão anterior e a nova geram exatamente os mesmos 2.710 cadastros, inclusive o casamento com as pessoas já cadastradas (83 s antes, 7,5 s agora) | Aprovado |
| Verificações de importação no banco: pessoas, ID informado, cadastros auxiliares novos, obras e a carga de 45 mil linhas com ID | Aprovado |
| Testes automáticos, checagem de tipos, lint, versão, Node do instalador e compilação de produção | Aprovado |
| Bateria completa de testes pelo navegador no código final: 22 testes, 17 no build de produção e 5 no servidor de desenvolvimento | Aprovado |
| Instalador: o Node do pacote carrega o driver do banco e o servidor compilado antes de compilar | Aprovado |
