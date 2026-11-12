# Versão 1.4.19

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.19 |
| Data | 12 de novembro de 2026 |
| Substitui | 1.4.18 |
| Instalador | sgconexos-setup-1.4.19.exe |
| Migração de banco | Sim: 048 (visão padrão "Todos os itens") e 049 (colunas de usuário da homologação). Nenhuma tabela muda de estrutura. |
| Recálculo depois da atualização | Só da busca global, e só se a base já tiver valores nas colunas de usuário criadas pela 049. É feito sozinho, em segundo plano, no primeiro acesso. Nenhum valor do RF007 muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz as **abas de trabalho**: consultar outras telas sem sair da tela de Conexos. A grade passa a abrir com a **visão "Todos os itens"** montada na homologação. Há também ajustes no rateio para herdeiros e na inclusão de pessoas.

---

## O que muda

### Abas de trabalho: várias telas abertas ao mesmo tempo

Até aqui o sistema mostrava uma tela por vez. Para conferir um cadastro no meio do trabalho em Conexos, era preciso sair da grade e perder o filtro, a página e a linha em que se estava.

Agora qualquer tela pode ser aberta numa **aba**, dentro do próprio sistema:

- **Ctrl + clique** (ou o botão do meio do mouse) num item do menu lateral abre a tela numa aba nova. O mesmo faz o ícone que aparece ao passar o mouse sobre cada item do menu.
- **Botão direito numa célula da grade de Conexos** abre, numa aba nova, o cadastro daquela linha: o participante, o contratado e/ou favorecido, o contrato, o produto, ou o cadastro da coluna clicada (Moedas, Funções, Países, Situações de pagamento…).
- O **+** da barra de abas lista todas as telas.

A barra de abas aparece entre o cabeçalho e a tela só quando há alguma aba aberta. Sem abas, a tela fica exatamente como era.

- A aba **principal** é a tela de sempre. Ao voltar para ela, a grade de Conexos está como foi deixada: mesmo filtro, mesma página, mesma linha selecionada.
- Com uma aba à frente, um clique normal no menu lateral troca a tela **dentro dessa aba**, como num navegador.
- O **X** (ou o botão do meio do mouse) fecha a aba.
- **"Janela do navegador"**, na ponta direita da barra, abre a tela da aba numa janela separada do navegador.
- As abas sobrevivem ao F5 e são fechadas ao sair do sistema. Podem ser abertas até 8 abas além da principal.

Cada aba é o sistema completo, carregado de novo. Por isso:

- **cabeçalho de segurança:** o sistema passou a aceitar ser aberto dentro de uma página **do próprio sistema** (`frame-ancestors 'self'` e `X-Frame-Options: SAMEORIGIN`; antes era `'none'` e `DENY`). Um site de fora continua sem conseguir fazer isso.
- **um canal de avisos por janela:** antes, a autenticação e a presença na grade abriam cada uma a sua conexão de avisos com o servidor. Agora a janela principal e todas as abas compartilham uma só. Sem isso, três ou quatro abas esgotariam as 6 conexões que o navegador permite por servidor em HTTP/1.1, e o sistema pararia de responder. Mesmo sem abas, cada janela agora usa uma conexão a menos.

### A grade abre com a visão "Todos os itens"

A visão **"Todos os itens"**, montada na homologação, passa a ser a visão padrão do sistema:

- 77 colunas à mostra, na ordem da homologação;
- 27 colunas ocultas, que continuam disponíveis em "Gerenciar colunas";
- **ID**, **Obra** e **Participante** fixas à esquerda.

Ela vale em dois lugares:

- **Na instalação (migração 048):** a visão é criada e marcada como padrão.
  - Se já existir uma visão padrão escolhida por um administrador, ela continua a padrão, e "Todos os itens" entra no menu como mais uma opção.
  - Se já existir uma visão com esse nome (caso da homologação), o layout dela não é tocado; ela só passa a ser a padrão se nenhuma outra for.
  - A visão nasce sem dono, então só administradores podem alterá-la.
- **Na tela, quando não há visão nenhuma:** a grade usa esse mesmo layout. Antes, mostrava só a coluna ID.

Quem já escolheu uma visão continua com a sua.

### Colunas de usuário da homologação

A migração 049 cria as 6 colunas de usuário que a visão "Todos os itens" usa, com a mesma definição da homologação. Todas são de "Manutenção de Conexos":

| Coluna | Nome técnico | Tipo | Tamanho |
|---|---|---|---|
| Data de Solicitação | id_data_de_solicitacao | Data | — |
| Doc de pagamento/Compensação | doc_de_pagamento_compensacao | Texto | 20 |
| Ñ Considerar linha para novas entradas | n_considerar_linha_para_novas_entradas | Texto | 255 |
| Base de cálculo correta para reprise | base_de_calculo_correta_para_reprise | Texto | 255 |
| % correta de D.C. que deve ser considerada para futuros eventos | correta_de_d_c_que_deve_ser_considerada_para_futuros_eventos | Texto | 255 |
| ID_:Número AP | id_numero_ap | Numérico | 255 |

Só são criadas as que faltam. Uma coluna que já exista com o mesmo nome técnico fica como está.

### Rateio para herdeiros

- **Percentual com até 10 casas decimais**, as mesmas dos demais valores do sistema. Antes, o campo só deixava digitar 2. O campo aceita vírgula, e a soma de 100% é conferida de forma exata.
- **Situação "Em aberto"**: cada linha criada para um herdeiro nasce com a Situação do pagamento "Em aberto", porque é um valor a pagar novo. Antes ficava vazia. Se a situação "Em aberto" não existir no cadastro, o rateio é recusado com uma mensagem que explica como resolver.

### Inclusão de pessoa

- **CPF e CNPJ repetidos são recusados.** Ao incluir uma pessoa com CPF ou CNPJ que já é de outro cadastro, o sistema não grava e mostra, no próprio campo, quem já tem o documento. Por exemplo: "Já existe um cadastro com o CNPJ 14.183.981/0001-64: …". A comparação ignora pontos, traços e barras. Vale para toda inclusão: em Cadastros › Pessoas, no herdeiro do rateio e no "Incluir nova pessoa" da grade. A **edição** de um cadastro existente não é bloqueada, porque a base tem duplicados antigos.
- **Código SAP repetido** continua recusado na inclusão, como desde a 1.4.13, com o nome de quem já tem o código.
- **Contratado e/ou favorecido:** no "Incluir nova pessoa" dessa coluna, Código SAP e E-mail deixam de ser obrigatórios, como já era no herdeiro. Preenchidos, valem as mesmas regras.

### O que continua igual

- Os valores calculados (RF007) e os dados gravados.
- As visões e as colunas já existentes de cada instalação.
- Os nomes das colunas nativas: são de cada instalação e não foram copiados da homologação.

---

## O que acontece com os dados na atualização

- **Migração 048:** cria a visão "Todos os itens" (ou só a marca como padrão), conforme descrito acima.
- **Migração 049:** cria as colunas de usuário que faltarem. Se a base já tiver valores de texto nessas colunas, vindos de cargas anteriores, deixa o pedido para o servidor refazer a busca global em segundo plano no primeiro acesso.
- As duas são idempotentes: rodar de novo não duplica nada.
- Nenhuma tabela muda de estrutura e nenhum valor de conexo é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.19.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.19".

Se a instalação atual for de uma versão anterior à 1.4.17, a migração 047 dela roda nesta atualização. Se for anterior à 1.4.13, valem também as orientações das notas da 1.4.13.

**Proxy (nginx ou IIS):** as abas dependem do cabeçalho `frame-ancestors 'self'` que o sistema envia. Se o proxy acrescentar o seu próprio `Content-Security-Policy` com `frame-ancestors 'none'`, as abas abrem em branco. O `X-Frame-Options: SAMEORIGIN` dos modelos de nginx do guia de instalação não atrapalha.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.19".
- [ ] Em Conexos, o menu "Visões" mostra "Todos os itens" como padrão, e a grade abre com as colunas na ordem combinada.
- [ ] Em "Gerenciar colunas", as 6 colunas de usuário da tabela acima aparecem.
- [ ] Com a grade de Conexos aberta, Ctrl + clique em "Moedas" no menu: abre uma aba de Moedas, e ao voltar para a aba principal a grade está como foi deixada.
- [ ] Botão direito numa célula da grade › "Abrir o participante numa nova aba": abre o cadastro dele.
- [ ] Com três ou quatro abas abertas, o sistema continua respondendo normalmente.
- [ ] Rateio para herdeiros: um percentual como 33,3333333333 é aceito, e as linhas criadas aparecem com a Situação "Em aberto".
- [ ] Cadastros › Pessoas › Incluir, com o CPF de uma pessoa já cadastrada: o cadastro é recusado e o campo mostra quem já tem o CPF.

---

## Verificação feita antes da entrega

- Um teste no navegador (`scripts/verificar-abas-e2e.ts`) foi aprovado nas 22 verificações. Ele:
  - abre uma aba pelo menu lateral e confere que a principal continua em Conexos;
  - abre o participante pelo botão direito na grade e troca a tela da aba ativa pelo menu;
  - confere que existe uma única conexão de avisos com Conexos e mais duas abas abertas;
  - confere que o F5 reabre as abas e que o X as fecha;
  - tenta incluir pessoas com CPF, CNPJ e Código SAP já cadastrados, e confere a recusa com o nome do dono.
- A visão "Todos os itens" foi lida na homologação sem nenhuma alteração. As migrações 048 e 049 foram aplicadas no banco de desenvolvimento e executadas de novo sem duplicar nada.
- Com elas aplicadas, um usuário novo abre a grade com as 77 colunas na mesma ordem e com os mesmos nomes da homologação.
- Um teste automatizado confere que o layout da tela, a migração 048 e a 049 descrevem a mesma visão.
- O cálculo do rateio com 10 casas foi conferido por testes automatizados: a soma das partes dos herdeiros é sempre igual ao original.
- Os demais testes automatizados foram aprovados (190).
- A gravação do rateio (percentual com 10 casas e Situação "Em aberto") não foi exercitada pela tela, porque criaria conexos no banco.
- A atualização não foi exercitada num servidor real.
