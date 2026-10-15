# Versão 1.1.15

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.15 |
| Data | 15 de outubro de 2026 |
| Substitui | 1.1.14 |
| Instalador | sgconexos-setup-1.1.15.exe |
| Migração de banco | Sim: 030 (planilha guardada no envio) e 031 (Conferência com o SharePoint). O instalador aplica as duas sozinho. |
| Recálculo depois da atualização | Não. |
| Permissão nova | "Conferir com o SharePoint", concedida só ao perfil Administrador. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz a **Conferência com o SharePoint**: o sistema compara a planilha do SharePoint com os conexos e explica o motivo de cada diferença. Ela também resolve os cinco pedidos de 15/10: a planilha grande na Auditoria, as iniciais com uma pessoa só na tela, a tela de conferir o layout, o acompanhamento de quem importa e o total da coluna ID.

---

## O que mudou

### Conferência com o SharePoint (novo)

**O problema.** Para saber por que os valores do sistema diferiam do SharePoint, a comparação era feita fora do sistema, com as duas planilhas e uma análise manual, como as de 09/10 e 12/10.

**O que mudou.** A tela de Conexos ganhou a aba **Conferências**.

- **Começar:** envie a planilha exportada do SharePoint e escolha com o que comparar: **os conexos do sistema** ou **uma importação**. O envio mostra o percentual que já subiu.
- **Colunas:** o sistema reconhece as colunas pelo nome. Se o SharePoint mudar o nome de uma coluna, o sistema pergunta qual coluna é e lembra a escolha nas próximas conferências.
- **Conferindo:** a conferência roda no servidor e pode levar alguns minutos numa planilha grande. Pode continuar usando o sistema enquanto ela roda.
- **Resultado:**
  - no topo, a resposta: os números batem ou não, em quantas das 19 colunas calculadas e quantos motivos explicam a diferença;
  - os valores da coluna mais diferente no sistema e no SharePoint, e a lista das outras colunas que diferem;
  - **um cartão por motivo**, com o que é, as colunas que ele afeta e quanto, um conexo real de exemplo, o passo a passo para corrigir e o botão para baixar só aqueles conexos.
- **Como o motivo é encontrado:** para cada conexo diferente, o sistema refaz o cálculo trocando os dados do sistema pelos do SharePoint, um de cada vez, até a conta fechar. É o mesmo método das análises manuais. Os motivos aparecem com nome, por exemplo:
  - "A Variação está em branco no sistema" ou "está 100 vezes maior que no SharePoint";
  - "O Total/Média está diferente do SharePoint";
  - "Os capítulos estão arredondados no sistema";
  - **regras que só o SharePoint tem:** "Pagamento não compensado" e "Pago com repasse ainda previsto". O cálculo do sistema não muda; a conferência reconhece e explica;
  - conexos que estão só no SharePoint (por exemplo, excluídos no sistema) ou só no sistema.
- **Comparando com uma importação:** a conferência diz também onde corrigir: **na planilha** (o valor está assim desde a importação) ou **no sistema** (foi alterado depois).
- **Diferenças abaixo de um centavo:** o sistema guarda os valores com 10 casas decimais, e o SharePoint com todas. Essas diferenças aparecem num grupo à parte, "Diferenças abaixo de um centavo", depois do que precisa de correção. Nada é escondido.
- **Planilhas:** "Baixar todas as diferenças" gera a planilha de ajustes, com um resumo e uma aba por motivo. Nos motivos que se corrigem pela planilha, há também **"Baixar já corrigida com o SharePoint"**: os conexos no formato da importação, com o valor do SharePoint já colocado, prontos para conferir e importar como atualização.
- **PDF:** "Gerar PDF" abre a impressão do navegador só com o relatório. Escolha "Salvar como PDF".
- **Histórico:** as conferências ficam guardadas. Cada uma diz quantos motivos a anterior tinha e quantos foram resolvidos.

A planilha do SharePoint **não é guardada** no sistema. Fica o resultado, o nome do arquivo e a impressão digital (SHA-256). A conferência só lê: nenhum conexo é alterado.

**Quem pode usar.** A permissão "Conferir com o SharePoint" nasce só no perfil **Administrador**. Para liberar a outro perfil: Administração › Perfis › editar o perfil › marcar "Conferir com o SharePoint".

### Planilha grande disponível na Auditoria

**Antes.** Uma planilha acima de 25 MB não ficava guardada, e a linha da Auditoria aparecia sem o link de download. Era o caso da carga de 35,2 MB de 15/10. Uma planilha de qualquer tamanho também se perdia se a aba do navegador fosse fechada antes do fim da importação.

**Agora.**

- O servidor guarda a planilha no momento em que ela chega, sem limite de tamanho.
- O link de download aparece já durante a importação, e continua lá se a carga for interrompida.
- O download vem como arquivo direto, mais leve que antes.

A planilha de 35,2 MB de 15/10 não volta, porque o conteúdo dela nunca foi gravado. As cargas daqui em diante ficam todas guardadas.

### Iniciais com uma só pessoa na tela

As iniciais aparecem também quando só uma pessoa está com a tela de Conexos aberta. O seu avatar tem um contorno azul e, na lista ao passar o mouse, aparece como "Você".

### Conferir o layout da planilha: uma tela mais limpa

**Antes.** A tela mostrava uma caixa vermelha com um parágrafo longo para cada trecho deslocado e, embaixo, uma tabela com todas as colunas vizinhas.

**Agora.**

- Uma frase diz quantos trechos estão fora do lugar.
- Cada trecho é um **cartão** com as colunas desenhadas como no Excel. A coluna que ficou vazia aparece marcada, junto com o conteúdo que foi parar ao lado e a instrução exata. Exemplo: "Na planilha, mova as colunas J a N uma posição para a esquerda, de volta para I em diante".
- O primeiro cartão já vem aberto; os outros abrem com um clique.
- A tabela coluna a coluna continua disponível, recolhida em "Ver o detalhe coluna a coluna".

### Quem importa também acompanha o progresso

**Antes.** Quem importava ficava preso no diálogo de conferência, com uma barra fina no rodapé, durante toda a aplicação.

**Agora.**

- Quem importa vê o mesmo cartão que os outros usuários veem, no canto da tela. Ele acompanha o **envio** da planilha (com o percentual), a **leitura** (com as linhas lidas) e as etapas da aplicação.
- O diálogo fecha ao aplicar, e a tela de Conexos fica livre durante a carga.
- No fim, o cartão mostra o resultado (conexos criados, atualizados, obras e pessoas novas) e o botão **Ver na Auditoria**.

### Coluna ID: quantidade de registros

- No menu da coluna ID, "Totalizar no rodapé" oferece **Quantidade de registros**, que segue o filtro aplicado.
- A palavra "Totais" saiu da coluna ID e foi para a faixa do número da linha. Antes, ela escondia o total da primeira coluna.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.15.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.14 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz o backup do banco, aplica as migrações 030 e 031, substitui os arquivos e sobe o serviço novamente.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.15".
8. Se outros perfis além do Administrador forem usar a conferência, conceda a permissão "Conferir com o SharePoint" em Administração › Perfis.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

Quem ainda estiver na 1.1.13 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

---

## O que conferir depois de atualizar

- [ ] Abrir Conexos › Conferências com um usuário Administrador e enviar a planilha atual do SharePoint. O resultado mostra os motivos com exemplo e "Como corrigir".
- [ ] Baixar a planilha de ajustes e gerar o PDF da conferência.
- [ ] Importar uma planilha e acompanhar pelo cartão no canto da tela: envio, leitura, aplicação e resultado.
- [ ] Na Auditoria, a importação feita tem o link da planilha desde o início da aplicação.
- [ ] Com só uma pessoa na tela de Conexos, as iniciais aparecem com o contorno azul.
- [ ] No menu da coluna ID, "Quantidade de registros" mostra o total no rodapé.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Teste automático do motor da conferência: Variação em branco, 100 vezes maior e com mais casas decimais; capítulos arredondados; Situação; combinação de dois dados; "Pagamento não compensado"; "Repasse previsto"; diferença sem motivo; datas e traços escritos de outro jeito; os motivos somam a diferença total | Aprovado |
| Conferência contra o banco com uma planilha no layout do SharePoint e divergências plantadas: cada motivo encontrado com o número certo de conexos, os efeitos somam a diferença de cada coluna, planilhas de ajustes e corrigida no formato certo, nenhum conexo alterado | Aprovado |
| Conferência sobre os dados reais de 09/10 (19.128 conexos), comparada com a análise feita à mão: "Repasse previsto" 334 de 334; "Pagamento não compensado" 152 de 155; capítulos fracionados do José do Egito 37 de 39; o Total/Média do ID 36949 encontrado | Aprovado |
| Teste de navegador da conferência: permissão, coluna com outro nome, resultado, downloads, PDF e histórico | Aprovado |
| Teste de navegador dos cinco pedidos: iniciais com uma pessoa só, total do ID, cartões do layout, cartão de progresso de quem importa e planilha baixada da Auditoria idêntica à enviada | Aprovado |
| Paridade do cálculo das 19 colunas calculadas (o sistema contra o próprio cálculo, em todos os conexos) | Aprovado, nenhuma diferença |
| Testes da importação, da trava de importação e da Auditoria | Aprovado |
