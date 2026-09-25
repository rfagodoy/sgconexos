# Versão 1.0.9

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.0.9 |
| Data | 24 de setembro de 2026 |
| Versão anterior | 1.0.8 |
| Instalador | sgconexos-setup-1.0.9.exe — 31,8 MB |
| SHA-256 | D0C383B0B6A6C5295D73FA5A95AB7A1359F532666FCF0552D3EBFA1293C47E08 |
| Commit | 75d49e22f8d7e796cccd00ff270287cbf28ba1f6 |
| Migração de banco | 016 — sim, há migração nesta versão |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

---

## Por que esta versão existe

Durante a homologação, toda tentativa de importar uma planilha falhava com a mensagem "Falha ao enviar a planilha para o servidor. Verifique o arquivo e tente novamente."

A planilha estava correta. O problema era do sistema, e esta versão o corrige. As demais melhorias entraram junto porque já estavam prontas.

---

## O que mudou

### 1. A importação voltou a funcionar (correção)

**O sintoma.** Nenhuma planilha era aceita. A mensagem de erro falava do arquivo, o que levava a suspeitar da planilha — mas o arquivo nunca chegava a ser enviado.

**A causa.** Antes de enviar a planilha, o sistema calculava uma "impressão digital" dela usando um recurso de segurança do navegador. Esse recurso só existe quando a página é acessada por HTTPS ou diretamente na máquina do servidor. Como o sistema é acessado pela rede em HTTP simples, o recurso não existia ali e a operação falhava antes do envio.

**Por que não apareceu antes.** No ambiente de desenvolvimento o acesso é feito pela própria máquina, onde o recurso existe. A falha era, por construção, invisível fora da instalação real.

**A correção.** O cálculo foi removido do navegador. Ele era dispensável: quem registra a impressão digital da carga é o servidor, e sempre foi.

**Dois ajustes que vieram junto:**

- A janela de escolha de arquivo não oferece mais o formato .xls antigo, que o sistema não sabe ler. Quem escolher um arquivo nesse formato recebe agora uma mensagem clara, com a instrução de salvar como .xlsx no Excel.
- A mensagem de erro passou a mostrar a causa real. Antes, qualquer falha — arquivo, rede, permissão ou banco de dados — produzia a mesma frase genérica, e era preciso abrir o log do servidor para descobrir o que havia acontecido.

### 2. Visões: de quem é, e como desfazer

**O problema.** Uma visão só pode ser alterada por quem a criou (ou por um administrador). Essa regra já existia, e o servidor já a aplicava. A tela, porém, apenas escondia o botão "Salvar alterações", sem dizer nada. Quem ajustava a visão de um colega via a marca "(alterada)" e nenhum lugar para salvar — parecia defeito.

**O que mudou.** O menu de Visões agora explica a situação:

> Esta visão é de Mariana Alves. Você pode usá-la e ajustá-la na tela, mas não gravar por cima. Para guardar seus ajustes, salve como uma visão nova.

**Novidade: "Descartar alterações".** Quem mexeu numa visão e se arrependeu pode voltar ao estado salvo com um clique, sem precisar reaplicar a visão. A opção está disponível para qualquer usuário, inclusive quem não pode gravar — é justamente quem mais precisa dela.

**Atenção:** o descarte devolve filtros, colunas, ordem, fixação e larguras. Ele não devolve totalizadores, densidade da grade nem a ordenação por coluna, porque esses três não fazem parte da visão.

### 3. Gerenciar colunas: uma ordenação só

Duas limitações caíram de uma vez, porque eram a mesma regra interna:

- Uma coluna criada por usuário não podia ser posicionada no meio das colunas do sistema. Agora pode.
- Uma coluna oculta não podia ser posicionada. Agora pode, e a posição fica guardada para quando ela for exibida.

As duas abas do gerenciador — "Colunas nativas" e "Colunas do usuário" — foram fundidas numa lista única, com uma coluna "Origem" indicando a procedência de cada uma.

**Mudança de comportamento a comunicar aos usuários.** O número da coluna "Ordem" passou a contar todas as colunas, e não apenas as visíveis. Havendo uma coluna oculta antes dela, a coluna de número 5 não será a quinta da grade. Essa é a contrapartida de se poder posicionar colunas ocultas, e está explicada no texto do próprio diálogo.

### 4. Planilha exportada com filtro

As planilhas geradas pelo sistema — tanto "Dados atuais" quanto "Modelo em branco" — agora saem com o filtro do Excel ativado no cabeçalho.

**Filtrar funciona. Classificar é recusado, de propósito.**

A segunda linha da planilha, oculta, guarda os identificadores técnicos das colunas. É por ela que o sistema reconhece cada coluna na reimportação. O Excel trata essa linha como a primeira linha de dados: se alguém usasse o menu do filtro para classificar, ela sairia do lugar e o arquivo deixaria de ser importável.

Por isso a classificação está bloqueada nos dois modos. Na prática, ela não funcionaria mesmo: o Excel exige que todas as células da área estejam desbloqueadas para classificar, e as colunas calculadas não estão.

### 5. Uma importação por vez

**O problema.** Nada impedia duas pessoas de importarem ao mesmo tempo. O caso ruim era este:

| Hora | O que acontecia |
|---|---|
| 14:30 | Ana envia a planilha dela e vai conferir |
| 14:31 | Bruno envia a dele e também vai conferir |
| 14:33 | Ana confirma e o sistema grava 1.700 conexos |
| 14:35 | Bruno confirma sobre um resumo calculado antes da carga da Ana |

O resumo que Bruno aprovou já não descrevia o banco: o que a tela dele prometeu como inclusão podia já existir.

**O que mudou.** Enquanto uma importação está em andamento, o botão "Importar XLS" fica desabilitado para os demais usuários, com o motivo visível ao lado:

> Importação em andamento — Mariana Alves

O aviso é ao vivo: o botão volta a funcionar sozinho assim que a carga do colega termina, sem ninguém precisar atualizar a página. O servidor recusa o envio de qualquer forma, mesmo que alguém contorne a tela.

**Quando a trava se solta sozinha.** Ela acompanha a carga e cai quando a importação termina ou é cancelada. Se a pessoa que estava conferindo fechar a aba ou desligar o computador, a trava cai sozinha em 15 minutos.

**Quando é preciso liberar à mão.** Em dois casos a trava não expira, porque ambos deixam dados gravados pela metade: uma aplicação que falhou no meio, e uma aplicação interrompida por queda do servidor. Nesses casos a liberação é feita em Administração, na nova aba Importação.

**Importante:** liberar devolve o sistema a quem precisa importar, mas não desfaz a carga parcial. O conserto é o botão "Desfazer" na tela de Auditoria, que deve ser usado antes.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.0.9.exe para o servidor.
2. Confirme que a versão instalada é a 1.0.8. O instalador recusa instalar uma versão anterior por cima de uma mais nova.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente. São três cliques.
5. O instalador para o serviço, faz backup do banco de dados, aplica a migração 016, substitui os arquivos e sobe o serviço novamente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.0.9".

**Se algo der errado**, o instalador reverte os arquivos e o backup do banco fica guardado para restauração manual.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

---

## O que conferir depois de atualizar

Esta lista prioriza o que não pôde ser exercitado por teste automático antes da entrega.

**Importação (o motivo da versão)**

- [ ] Importar a planilha que falhava na homologação. Ela deve ser aceita e chegar ao diálogo de conferência.
- [ ] Escolher um arquivo que não seja .xlsx e conferir que a mensagem explica o formato.

**Trava de importação**

- [ ] Com duas máquinas abertas, iniciar uma importação numa delas e conferir que a outra mostra o botão desabilitado com o nome de quem está importando.
- [ ] Concluir a importação e conferir que o botão da segunda máquina volta a funcionar sozinho, sem atualizar a página.
- [ ] Abrir Administração e a aba Importação.

**Planilha**

- [ ] Exportar "Dados atuais", abrir no Excel e conferir que as setas de filtro aparecem e filtram.
- [ ] Conferir que "Classificar" é recusado pelo Excel. Esse comportamento é intencional.

**Visões**

- [ ] Com dois usuários, ajustar a visão criada pelo outro e conferir que a tela explica de quem ela é.
- [ ] Alterar a própria visão e usar "Descartar alterações".

**Gerenciar colunas**

- [ ] Posicionar uma coluna criada por usuário no meio das colunas do sistema.
- [ ] Digitar uma posição no campo "Ordem" e conferir que a grade obedece.
- [ ] Posicionar uma coluna oculta, exibi-la em seguida e conferir que ela apareceu no lugar escolhido.

---

## Detalhes técnicos

**Migração de banco 016.** Acrescenta a coluna trava_ate à tabela conexos_import e um índice filtrado sobre ela. É a trava de importação simultânea.

**Importações antigas não travam o sistema.** A coluna nasce vazia. Numa base que já rodou, existem cargas antigas paradas em estados intermediários — alguém fechou a aba sem cancelar, ou uma aplicação falhou meses atrás. Todas são anteriores a esta regra, e o sistema não se tranca por causa delas após a atualização.

**Compatibilidade das planilhas.** As planilhas exportadas por versões anteriores continuam sendo importadas normalmente. O formato não mudou: apenas ganhou o filtro.

**Visões e colunas.** Nada mudou na estrutura do banco. A ordem das colunas sempre foi gravada num único conjunto, cobrindo tanto as colunas do sistema quanto as criadas por usuários — a restrição que caiu era apenas da tela.

---

## Verificação feita antes da entrega

| Verificação | Resultado | Onde rodou |
|---|---|---|
| Gerenciador de colunas e visões, pela tela | 30 conferências aprovadas | Build de produção |
| Navegação por todas as telas do sistema | 19 telas aprovadas | Build de produção |
| Edição colaborativa e presença na grade | 16 conferências aprovadas | Desenvolvimento |
| Trava de importação simultânea | 11 conferências aprovadas | Banco de dados |
| Estrutura e proteção da planilha exportada | 25 conferências aprovadas | Arquivo gerado |
| Reimportação da planilha gerada | 20 conferências aprovadas | Banco de dados |

A trava de importação foi exercitada com oito envios disparados no mesmo instante, confirmando que exatamente um é aceito.

Também foram executados: conferência de versão nos três arquivos que a declaram, conferência das variáveis de ambiente, conferência dos cadastros básicos, checagem de tipos, análise estática e compilação de produção.

**O que não foi coberto por teste automático.** Três itens desta versão não foram exercitados manualmente em navegador antes da entrega: a trava de importação na tela, a nova aba de Administração e o filtro aberto no Excel. São eles que a lista de conferência acima prioriza.
