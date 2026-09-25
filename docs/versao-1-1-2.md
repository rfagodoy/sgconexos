# Versão 1.1.2

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.2 |
| Data | 25 de setembro de 2026 |
| Substitui | 1.1.1 |
| Instalador | sgconexos-setup-1.1.2.exe |
| Migração de banco | Não há migração nesta versão |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige um defeito de tela e redesenha a janela de Gerenciar colunas.

---

## O que mudou

### 1. A janela de colunas não vaza mais para fora

**O problema.** Com muitas colunas na grade e uma tela estreita — o caso de um notebook com o zoom do Windows em 125% —, a lista da direita e o botão "Nova coluna" passavam da borda da janela e ficavam por cima da tela de fundo. O botão "Tirar todas" chegava a aparecer cortado.

**A causa.** Um rótulo longo na lista da direita (os de contrato passam de 60 caracteres) fazia a janela calcular a sua largura mínima pelo texto inteiro, em vez de encurtá-lo com reticências. Numa tela larga isso nunca aparecia, porque sobrava espaço.

**O que mudou.** Os dois painéis passaram a respeitar a largura da janela em qualquer tamanho de tela: o rótulo longo é encurtado com reticências e aparece inteiro ao parar o mouse sobre ele. A janela também passou a ter altura fixa, limitada ao tamanho da tela, e não pula mais de tamanho quando a busca esvazia uma das listas.

### 2. A janela foi redesenhada

- **Título e ações na mesma faixa.** "Como funciona" e "Nova coluna" subiram para o cabeçalho, ao lado do título. Antes ocupavam uma faixa só deles.
- **Dois cartões, lado a lado.** "Disponíveis" e "Na grade" têm cada um o seu cabeçalho, com a contagem numa pílula. Em telas estreitas, eles se empilham.
- **Ações só onde o mouse está.** Na lista da direita, as setas, o lápis e o alfinete aparecem ao passar o mouse sobre a linha. Com setenta colunas, cinco ícones acesos em cada linha formavam um paredão. O alfinete de uma coluna **fixada** continua sempre visível, e a linha ganha uma marca azul à esquerda — é um estado, e precisa ser visto sem procurar.
- **A linha inteira traz a coluna.** Na lista da esquerda, clicar em qualquer ponto da linha traz a coluna para a grade; o "+" acende junto. O tipo da coluna virou uma etiqueta discreta.
- **O grupo não se perde ao rolar.** O nome do cadastro (Produto, Contrato…) fica preso no topo da lista enquanto se rola por ele.
- **Rodapé com o placar.** A frase que repetia, palavra por palavra, a descrição do topo deu lugar à contagem ("72 de 98 colunas na grade") e a um botão **Concluir**. Não há "Salvar": cada alteração já vale na hora, como antes.

Nenhum comportamento mudou: mostrar, esconder, ordenar, fixar, renomear e criar colunas funcionam exatamente como na 1.1.1.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.2.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.1 (ou a 1.1.0).
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente. São três cliques.
5. O instalador para o serviço, faz backup do banco de dados, substitui os arquivos e sobe o serviço novamente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.2".

Quem ainda estiver na 1.1.0 recebe, nesta mesma atualização, as mudanças da 1.1.1 — incluindo a migração 017 —, descritas nas notas daquela versão.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

---

## O que conferir depois de atualizar

- [ ] Abrir Conexos → Gerenciar colunas **na mesma máquina e com o mesmo zoom** em que o defeito apareceu, e conferir que nada passa da borda da janela.
- [ ] Rolar a lista da direita até o fim e conferir que as colunas de nome longo aparecem com reticências.
- [ ] Passar o mouse sobre uma linha da direita e conferir que as setas, o lápis e o alfinete aparecem.
- [ ] Clicar numa linha da esquerda e conferir que a coluna vai para a grade.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Gerenciador de colunas, visões e permissões, pela tela | 34 conferências aprovadas, no build de produção |
| Fotografia da janela na tela do cliente (1366×768, zoom de 125%, 72 colunas na grade) | Antes: vazava 64 pixels para fora. Depois: dentro da janela |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, checagem de tipos, análise estática e compilação de produção.
