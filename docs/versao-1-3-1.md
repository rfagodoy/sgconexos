# Versão 1.3.1

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.3.1 |
| Data | 25 de outubro de 2026 |
| Substitui | 1.3.0 |
| Instalador | sgconexos-setup-1.3.1.exe |
| Migração de banco | Não. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão nasce da análise dos **110 conexos** que a Conferência com o SharePoint mostrava como **"Diferença sem motivo identificado"**. Nenhum deles era erro de cálculo do sistema. As causas eram três:

| Conexos | Obra | Causa | Onde se corrige |
|---|---|---|---|
| 36 | Jesus e Bela Ventura | A função "Direção - Base Elenco" está classificada como direção simples no cadastro de Funções | No sistema, em Cadastros › Funções (veja "O que fazer depois de atualizar") |
| 12 | Os Dez Mandamentos - Filme | O SharePoint calcula estes diretores como base elenco; nas outras 3.121 linhas de diretor, não | Trocar a função destes conexos na grade |
| 62 | Sansão e Dalila | O Instrumento de Licenciamento está em branco no SharePoint, e o sistema não ligou os conexos ao contrato de venda | No SharePoint, preenchendo o instrumento e reimportando |

A versão traz duas mudanças: a Conferência passa a apontar a primeira causa pelo nome, e a importação deixa de criar a função duplicada que a provocou.

---

## O que muda

### Conferência: a classificação da função vira motivo

**Antes.** Quando a diferença vinha do *Considerar* da função (Elenco artístico, Direção/criação ou Direção/criação – Base elenco), a Conferência não achava o motivo. Ela lê a classificação no próprio cadastro do sistema, então os dois lados pareciam iguais, e os conexos caíam em "Diferença sem motivo identificado".

**Agora.** A Conferência também tenta calcular cada conexo com as outras classificações. Se uma delas fecha a conta com o SharePoint, o cartão diz qual é, com o nome da função. Por exemplo:

> **"Direção - Base Elenco": o SharePoint calcula como Direção/criação – Base elenco**
> 36 conexos. No sistema, a função "Direção - Base Elenco" está com o Considerar "Direção/criação". Calculando como "Direção/criação – Base elenco", a conta bate com o SharePoint.

O cartão explica os dois caminhos de correção:

- se **todos** os conexos da função devem ser calculados assim, mudar o *Considerar* da função em Cadastros › Funções;
- se só **aqueles** conexos são exceção, trocar a função deles na grade, ou corrigir o cálculo no SharePoint.

Os cartões ficam separados por função. Assim, a função com a classificação errada (que se corrige no cadastro) não se mistura com uma exceção do SharePoint.

### Importação: o nome da função com hífen ou travessão

**Antes.** A importação procurava a função pelo nome exato. O cadastro vem com **"Direção – Base elenco"** (travessão) e o SharePoint escreve **"Direção - Base Elenco"** (hífen). Por isso, uma importação de 28/09/2026 criou uma segunda função, "Direção - Base Elenco", com a classificação "Direção/criação". Desde então, os conexos dessa função são calculados como direção simples.

**Agora.** Na falta do nome exato, a importação procura o mesmo nome com hífen e travessão trocados e sem diferenciar maiúsculas de minúsculas. Vale para todos os cadastros da importação, não só para funções. Quando o nome exato existe, ele continua tendo prioridade, por isso **a função duplicada que já existe continua sendo usada**: corrija a classificação dela, como no passo abaixo.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.3.1.exe para o servidor.
2. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. O instalador para o serviço, faz o backup do banco, substitui os arquivos e sobe o serviço novamente. Não há migração nesta versão.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.3.1".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que fazer depois de atualizar

1. **Corrigir a função duplicada.** Em **Cadastros › Funções**, abra **"Direção - Base Elenco"** (com hífen) e mude o *Considerar* para **"Direção/criação – Base elenco"**. Ao salvar, o sistema recalcula todos os conexos da função. Isso resolve os 36 conexos de Jesus e Bela Ventura.
2. **Os 12 conexos de Os Dez Mandamentos - Filme.** Na grade de Conexos, troque a Função deles para "Direção - Base Elenco", já corrigida no passo 1.
3. **Os 62 conexos de Sansão e Dalila.** No SharePoint, preencha o Instrumento de Licenciamento da venda para a YSU TV CANAL CUATRO (o número do contrato, ou "s/n") e reimporte essas linhas.
4. **Conferir de novo.** Faça uma conferência nova com o SharePoint. Os 48 conexos dos passos 1 e 2 devem sair da lista. Os 62 de Sansão e Dalila saem depois da correção no SharePoint.

A lista dos 110 conexos, separada pelos três grupos, está na planilha "divergencias - 110 conexos por grupo.xlsx".

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.3.1".
- [ ] **Antes** do passo 1 acima, faça uma conferência: os 36 conexos de Jesus e Bela Ventura aparecem no cartão "“Direção - Base Elenco”: o SharePoint calcula como Direção/criação – Base elenco", e os 12 de Os Dez Mandamentos - Filme no cartão de "Diretor" e "Diretora".
- [ ] Depois dos passos 1 e 2, a conferência seguinte não mostra mais esses cartões.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Análise dos 110 conexos do cartão "sem motivo", cruzados com as 167.912 linhas da planilha do SharePoint de 09/10/2026: as três causas cobrem os 110 | Aprovado |
| Regra do SharePoint para Direção: "Direção - Base Elenco" é calculada como base elenco nas 36 linhas; Diretor e Diretora pela conta simples em 3.121 linhas, com 12 exceções, todas de Os Dez Mandamentos - Filme | Aprovado |
| Conferência, com os números reais dos conexos 105571 (grupo B) e 47295 (grupo C): o motivo é a classificação da função; o conexo 105042 (sem contrato) não é atribuído à função | Aprovado |
| Importação, no banco: "DIREÇÃO – BASE ELENCO" casa com a função de fábrica; o nome exato continua tendo prioridade; função inexistente continua sendo nova | Aprovado |
| Verificações de importação no banco: cadastros novos, pessoas, produtos e atualização | Aprovado |
| Testes automáticos (100), checagem de tipos, lint, versão, permissões das 144 funções do servidor, paridade das colunas calculadas e compilação de produção | Aprovado |
| Instalador: o Node do pacote carrega o driver do banco e o servidor compilado antes de compilar | Aprovado |
