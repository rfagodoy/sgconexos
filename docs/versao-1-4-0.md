# Versão 1.4.0

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.0 |
| Data | 25 de outubro de 2026 |
| Substitui | 1.3.2 |
| Instalador | sgconexos-setup-1.4.0.exe |
| Migração de banco | Sim: 039 (a tabela das cargas corrigidas). O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

O que a versão traz:

- a **Planilha de carga corrigida**: a Conferência gera a planilha da carga já com as correções, pronta para importar sem nenhum ajuste;
- dois **motivos novos** na Conferência, que explicam os cartões de Sansão e Dalila e de Reis da conferência de 25/10;
- um **aviso novo na importação**: dados de contrato que a carga descartava sem avisar;
- a **célula Participante** no padrão das telas, com a opção **Incluir nova pessoa** para a cessão de direitos.

---

## O que muda

### Planilha de carga corrigida

Na Conferência de uma importação, um painel novo, **"Planilha de carga corrigida"**, lista as correções que o sistema sabe aplicar. Cada uma aparece com a cor que terá na planilha, a coluna que muda, o antes e o depois, e quantos conexos ela alcança.

| Cor | Correção | O que muda na planilha |
|---|---|---|
| F · Amarelo | A função que o SharePoint calcula com outro *Considerar* | A Forma de Participação, por uma função cadastrada com o *Considerar* certo. Quando há mais de uma, escolha na tela. |
| C · Azul | Venda sem Instrumento de Licenciamento | O Instrumento de Licenciamento, com “s/n” ou o número real, digitado na tela. |
| V · Verde | Valor usado no cálculo diferente do SharePoint (Variação, Situação, Deduções, Taxa de conversão…) | O valor do SharePoint, conexo a conexo. |
| P · Cinza | Sem correção segura | Nada. O conexo só aparece listado como pendente. |

Marque as correções que quer usar e clique em **Gerar planilha corrigida**. O sistema faz quatro coisas, em segundo plano:

1. Copia a planilha da carga, que fica guardada na Auditoria. **Só as células corrigidas mudam**: abas, formatação, datas e comentários ficam iguais.
2. Pinta cada célula corrigida com a cor da correção, pinta também o cabeçalho da coluna e deixa em cada célula um comentário com o valor antigo e o motivo.
3. Acrescenta as abas **Correções**, com uma linha por célula alterada e os conexos pendentes, e **Legenda**. Elas ficam depois da aba Conexos, e a importação lê só a primeira aba.
4. **Testa a importação** da planilha gerada, sem gravar nada: a mesma leitura e a mesma conferência da tela de importação, e a releitura de cada célula trocada. Se o teste não passa, o arquivo não é liberado.

O que **não** é corrigido sozinho, porque não há resposta segura: "Diferença sem motivo identificado", as regras do SharePoint, os valores de cadastro compartilhado (obra ou contrato) e o que está em branco no SharePoint. Esses casos vão para a aba Correções como pendentes, com o motivo.

**Para usar:** baixe a planilha, confira as células coloridas, desfaça a carga atual na Auditoria, importe a planilha corrigida e faça uma conferência nova. Leve as mesmas correções ao SharePoint, senão a próxima extração traz os mesmos erros de volta. A planilha gerada fica guardada junto da conferência, para baixar de novo.

### Conferência: os cartões de Sansão e Dalila e de Reis

**Sansão e Dalila (62 conexos), que caíam em "Diferença sem motivo identificado".** As 62 linhas da venda para a YSU TV vieram sem **Instrumento de Licenciamento**. Sem ele, a importação não cria o contrato de venda: o conexo fica sem Venda Bruta e o Valor Bruto sai zero. A conferência antiga não achava o motivo por causa da Origem Unificada. O SharePoint escreve "…, Ctr. " (o instrumento em branco) e o sistema escreve "…, Ctr. s/n". Essa diferença de texto nenhuma troca de valor explica.

Na mesma época, o exemplo do cartão mostrava a **Variação** com o mesmo valor dos dois lados. Ela difere só depois da 10ª casa decimal, o que não é a causa e só confundia.

Agora:

- os conexos entram no cartão **"Venda sem Instrumento de Licenciamento"**, e o exemplo mostra a Venda Bruta, em branco no sistema;
- a Origem Unificada com "Ctr. " em branco conta como igual a "Ctr. s/n";
- no cartão "sem motivo", o exemplo mostra um valor que difere de verdade.

A correção é preencher o instrumento, o que a Planilha de carga corrigida faz.

**Reis (conexos 194094 e 194095), "A Venda Bruta está em branco no sistema".** São linhas de **Reexibição** com Venda Bruta no SharePoint (−323,50 e −329,58) e sem contrato de venda. O sistema guarda a Venda Bruta no contrato de venda, então ela não entra. Só o Valor Bruto e o Valor Líquido mudam; o valor a pagar da reexibição é o mesmo nos dois lados. O cartão antigo mandava corrigir a Venda Bruta na planilha, o que não dá sem contrato. O cartão novo, **"Venda Bruta numa reexibição, sem contrato de venda"**, explica isso e orienta a conferir no SharePoint, onde numa reexibição a Venda Bruta normalmente fica em branco.

**Mais rápida.** A etapa "Procurando os conexos que faltam" calculava as 19 colunas de todos os conexos da carga antes de separar os que faltam, e numa carga de 168 mil linhas passava dos 5 minutos de limite do banco. Agora ela acha os conexos que faltam primeiro e calcula só esses. No teste, a conferência inteira levou 4 minutos.

### Importação: dados de contrato sem o contrato

Os dados que moram num contrato só são gravados quando a linha traz a chave dele:

- o **contrato de venda** precisa do Instrumento de Licenciamento, para gravar Venda Bruta, Cliente, Cadastro sUse, vigência, país, observações e % sobre venda parcial;
- o **contrato de serviços artísticos** precisa do número do contrato, para gravar Cadastro sUse, vigência, índice, país e observações.

Sem a chave, esses valores eram **descartados sem aviso**. Na carga de 21/10/2026, isso aconteceu em 303 linhas de venda: 64 com Venda Bruta (as 62 da YSU TV e as 2 de Reis), 298 com Cliente e 65 com Cadastro sUse. Também aconteceu em 18 linhas de serviços artísticos, com o Índice.

A conferência da importação agora mostra o item **"Dados do contrato … sem …"**, com as linhas e as colunas descartadas. O item também entra na planilha de inconsistências. Os percentuais não entram nesse aviso, porque cada linha já guarda o seu no conexo.

### Célula Participante e Incluir nova pessoa

**A lista da célula.** Ao apagar o nome e digitar outro, aparecia a lista do próprio navegador, fora do padrão das telas. Agora é a lista do sistema:

- filtra enquanto se digita, sem diferenciar acentos;
- mostra até 50 nomes por vez;
- as setas e o Enter escolhem.

Vale também para Cliente, Contratada e Interveniente.

**Incluir nova pessoa.** Quem recebe os direitos numa cessão quase nunca está cadastrado. Agora dá para cadastrar sem sair da tela, por dois caminhos:

- **na célula:** digite o nome e use **Incluir nova pessoa**, no rodapé da lista;
- **na janela da troca:** use **Não está na lista? Incluir nova pessoa**.

Os dois abrem o mesmo cadastro de Cadastros › Pessoas, já com o nome digitado. Ao salvar, a troca do participante abre com a pessoa nova escolhida. O resto da troca não muda: motivo, conexos pagos, conexos futuros e histórico.

A opção aparece para quem pode editar conexos **e** incluir pessoas.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.0.exe para o servidor.
2. Confirme que ninguém está com uma importação ou uma conferência em andamento.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. O instalador para o serviço, faz o backup do banco, aplica a migração 039, substitui os arquivos e sobe o serviço novamente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.0".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que fazer depois de atualizar

1. **Conferir de novo** a carga atual com o SharePoint. Os cartões de Sansão e Dalila e de Reis passam a aparecer com os nomes novos.
2. No painel **Planilha de carga corrigida**, confira as correções sugeridas, ajuste a função ou o instrumento se for o caso, e clique em **Gerar planilha corrigida**.
3. Quando aparecer "Pronta para importar", baixe a planilha e confira as células coloridas.
4. **Desfaça** a carga atual na Auditoria, **importe** a planilha corrigida e **confira** de novo.
5. Leve as mesmas correções ao **SharePoint**: o instrumento da YSU TV, a função dos diretores e a Venda Bruta das reexibições de Reis.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.0".
- [ ] Na Conferência de uma importação, o painel "Planilha de carga corrigida" aparece com as correções e os pendentes.
- [ ] A geração termina com "Pronta para importar sem nenhum ajuste" e o arquivo abre no Excel com as abas Correções e Legenda.
- [ ] Na grade de Conexos, a célula Participante mostra a lista nova e, para um nome que não existe, "Incluir nova pessoa".

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Carga real de 21/10/2026 (167.912 linhas) e conferência com o backup do SharePoint de 09/10/2026, no banco de testes: os 62 de Sansão e Dalila caem em "Venda sem Instrumento de Licenciamento" e os 2 de Reis em "Venda Bruta numa reexibição" | Aprovado |
| Conferência inteira em 4 minutos; antes, a etapa "conexos que faltam" passava de 9 minutos no banco de testes e estourava o limite de 5 minutos por comando | Aprovado |
| Planilha de carga corrigida gerada a partir dessa conferência: 110 células corrigidas, 339 conexos pendentes; teste de importação com as 167.912 linhas lidas, nenhum bloqueio e 110 de 110 células conferidas | Aprovado |
| A planilha gerada aberta no Excel: abre sem reparo, com as quatro abas, as células e cabeçalhos coloridos, os comentários novos e os 22 originais | Aprovado |
| Aviso da importação, na carga de 21/10: 303 linhas com dados do contrato de venda sem instrumento (64 com Venda Bruta, 298 com Cliente, 65 com Cadastro sUse) | Aprovado |
| Célula Participante e Incluir nova pessoa, pelo navegador: a lista do sistema, a busca sem acento, seta e Enter, o cadastro com o nome digitado, a pessoa gravada e a troca aberta com ela | Aprovado |
| Testes automáticos (113), checagem de tipos, lint, motor da conferência, permissões das 147 funções do servidor, paridade das colunas calculadas e compilação de produção | Aprovado |
| Instalador: o Node do pacote carrega o driver do banco e o servidor compilado antes de compilar | Aprovado |
