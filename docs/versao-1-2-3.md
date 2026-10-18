# Versão 1.2.3

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.2.3 |
| Data | 18 de outubro de 2026 |
| Substitui | 1.2.2 |
| Instalador | sgconexos-setup-1.2.3.exe |
| Migração de banco | Não. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão redesenha a **Conferência com o SharePoint**: a tela do resultado e a de espera ficam mais densas, no padrão da Consulta, e ganham o seletor **Compacta · Média · Alta**. A **planilha de correção** passa a corrigir também os **Capítulos reexibidos**, que são da reexibição e valem para todo o elenco.

---

## O que muda

### Conferência: a tela do resultado

**Antes.** Uma faixa vermelha com a resposta ocupava a largura toda, seguida de três caixas com a coluna mais diferente, a tabela das outras colunas e os cartões dos motivos, dois por linha e altos. As ações da conferência inteira ficavam no rodapé.

**Agora.**

- **Números e resposta lado a lado.**
  - À esquerda, a tabela das colunas que diferem. A coluna mais diferente é a primeira linha, em destaque, e "N batem ›" mostra as que batem.
  - À direita, a resposta (vermelha ou verde), a comparação com a conferência anterior, com "Ver a anterior", e quem conferiu, quando e com qual arquivo.
- **Abaixo de um centavo, em cinza.** A coluna cuja diferença total fica abaixo de um centavo mostra "menos de R$ 0,01", em cinza, e não mais "R$ 0,00 a mais" em vermelho. Ao parar o mouse em cima, a tela diz quantos conexos diferem nela.
- **Motivos em cartões compactos, três por linha.** Cada cartão traz:
  - o título e o valor;
  - a explicação, em até duas linhas (o texto inteiro aparece ao parar o mouse);
  - onde corrigir e em que coluna o valor pesa;
  - o conexo de exemplo.
- **"Afeta N colunas ›" e "Como corrigir ›" ficam recolhidos** e abrem no clique. No PDF saem abertos.
- **Botões menores no cartão.** "Comparação" e "N já corrigidos", ou "Baixar os N conexos".
- **Ações na barra.** Gerar PDF, Baixar todas as diferenças e Baixar todas para corrigir saíram do rodapé e ficam na barra de ações, ao lado do histórico.

### Conferência: a tela de espera

- Uma linha diz o que está sendo conferido: o arquivo, o alcance, a hora de início e quem iniciou.
- A barra mostra o percentual. Antes, ela começava em 0% e nem aparecia.
- As quatro fases ficam lado a lado, cada uma com a sua situação: "Pronto", o contador de linhas ou "A seguir".
- Embaixo, um esboço cinza mostra onde o resultado vai aparecer.

### Densidade: Compacta, Média e Alta

Na barra das Conferências há o seletor **Compacta · Média · Alta**, nos mesmos degraus da grade de Conexos: linhas de 20, 24 e 32 px, com texto e espaçamento que acompanham. A escolha é de cada usuário e fica gravada: vale em qualquer computador. O padrão é a Compacta.

### Planilha de correção: Capítulos reexibidos

**Antes.** O cartão de uma divergência de Capítulos reexibidos, sozinho ou junto de outro campo (por exemplo, "Capítulos reexibidos e Variação estão diferentes do SharePoint"), oferecia só a comparação. Era preciso corrigir cada reexibição à mão.

**Agora.** Esses cartões também oferecem **"N já corrigidos"**. Capítulos reexibidos é um dado da **reexibição**, compartilhado pelos conexos de todo o elenco daquela exibição. Por isso o valor importado vale para todos eles, e a planilha só faz a troca quando o SharePoint é unânime:

- **Verde:** todos os conexos da reexibição estão entre os que diferem, e o SharePoint dá o mesmo valor para todos. A célula já vem com o valor do SharePoint, e o comentário diz para quantos conexos ele vale.
- **Amarelo:** a reexibição tem outros conexos, que batem com o valor de hoje ou não estão no SharePoint, ou então o SharePoint dá valores diferentes para conexos da mesma reexibição. A célula fica com o valor do sistema, para você decidir. O comentário diz qual é o caso, quantos conexos a reexibição tem e os valores do SharePoint.

Na importação, o sistema recalcula todos os conexos da reexibição alterada, inclusive os que não estavam na planilha. O cartão avisa que a correção vale para a reexibição inteira.

Os campos do **produto** e do **contrato** (capítulos do produto, percentuais e valores do contrato) continuam só com a comparação.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.2.3.exe para o servidor.
2. Confirme que ninguém está com uma importação em conferência ou sendo aplicada.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. O instalador para o serviço, faz o backup do banco, substitui os arquivos e sobe o serviço novamente. Não há migração nesta versão.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.2.3".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.2.3".
- [ ] Na aba Conferências, abrir a conferência mais recente:
  - a tabela das colunas fica à esquerda e a resposta à direita;
  - os motivos aparecem em cartões, três por linha;
  - Gerar PDF e os botões de baixar ficam na barra.
- [ ] Trocar para Alta e depois para Compacta: as linhas crescem e voltam. Sair da tela e voltar: a escolha continua.
- [ ] Num cartão que envolve Capítulos reexibidos, baixar os conexos já corrigidos. A célula vem em verde ou em amarelo, e o comentário explica o caso.
- [ ] Fazer uma conferência nova e acompanhar a tela de espera: o percentual e as fases avançam.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Testes automáticos, checagem de tipos, lint, versão, Node do instalador e compilação de produção | Aprovado |
| Conferência, pela tela: o resultado no novo layout, com os motivos, o exemplo e o como corrigir; o PDF; a planilha de correção de um cartão e a de todos; importar de volta; a segunda conferência dá as divergências como resolvidas | Aprovado |
| Densidade, pela tela: a linha da tabela tem 20 px na Compacta e 32 px na Alta, e a escolha fica gravada nas preferências do usuário | Aprovado |
| Capítulos reexibidos, no banco: a reexibição em que todo o elenco difere com o mesmo valor vem em verde, já trocada; a que tem outros conexos vem em amarelo, com o valor do sistema e o comentário; importar a planilha muda só a reexibição verde, a conferência seguinte dá o elenco dela como resolvido e a amarela continua; o desfazer devolve o valor original | Aprovado |
| Bateria completa de testes pelo navegador no código final: 22 testes, 17 no build de produção e 5 no servidor de desenvolvimento | Aprovado |
| Instalador: o Node do pacote carrega o driver do banco e o servidor compilado antes de compilar | Aprovado |
