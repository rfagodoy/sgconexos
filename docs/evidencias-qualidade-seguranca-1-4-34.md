# Evidências de qualidade e segurança

> Sistema de Gestão de Conexos, versão **1.4.34**, instalada no ambiente de homologação (QAS) em 28 de novembro de 2026.
> Público: infraestrutura, segurança da informação e gestão.

## 1. Resumo

Este documento reúne os cuidados tomados na construção do sistema, em cada frente: arquitetura, código-fonte, banco de dados, segurança, integridade dos dados, desempenho, instalação e operação. Cada item descreve o que foi feito e como foi verificado.

O sistema, até a versão 1.4.34, foi avaliado assim:

| Avaliação | Resultado |
|---|---|
| Testes automatizados | 503 testes unitários, aprovados na 1.4.34; 36 roteiros de teste com navegador real, aprovados até a 1.4.33 (a 1.4.34 não muda nenhuma tela) |
| Verificação automática a cada versão (CI) | 31 etapas em 2 trabalhos, incluindo instalação do zero e migrações num SQL Server de teste |
| Scanner OWASP ZAP, com login (sobre a 1.4.31) | Nenhuma falha; 138 testes aprovados |
| Busca de segredos no histórico do código (Gitleaks) | Nenhum segredo |
| Bibliotecas com vulnerabilidade conhecida (npm audit, repetido na 1.4.34) | Nenhuma |
| Testes de invasão (três rodadas, ambiente local) | Nenhuma vulnerabilidade explorável de gravidade média ou maior em aberto |
| Revisão dirigida das áreas de maior risco (importação e desfazer, instalador, login Microsoft) | 30 pontos, todos corrigidos na 1.4.33; as correções passaram por três revisões independentes |
| Prova por chamada direta ao servidor | 13 de 13 tentativas recusadas, com o banco conferido sem alteração; roteiro repetido e aprovado na 1.4.33 (não repetido na 1.4.34) |
| Instalação na homologação | Atualizações para a 1.4.33 e para a 1.4.34 concluídas e testadas; nas versões anteriores, login, importação, conferência da carga e exportação de 167.912 conexos validados |

Os limites desta avaliação e os riscos residuais aceitos estão na seção 11. O que depende da infraestrutura está na seção 12.

---

## 2. Arquitetura

- **Aplicação única e simples de operar.** O sistema é um serviço do Windows que atende a tela e as regras de negócio. Não há filas, serviços auxiliares nem componentes em nuvem. Menos peças significa menos pontos de falha e menos superfície de ataque.
- **Banco de dados relacional próprio** (Microsoft SQL Server), em servidor da empresa. Os dados não saem da rede interna.
- **Nada instalado nas estações.** Os usuários acessam pelo navegador (Chrome, Edge ou Firefox).
- **Publicação por HTTPS**, atrás do nginx ou do IIS que a TI já usa. O sistema não fica exposto diretamente à rede: só o proxy chega à porta dele.
- **Regras no servidor.** A tela é só uma forma de falar com o servidor. Toda permissão e toda regra de negócio são conferidas no servidor, em cada gravação (seção 5.3).
- **Código de servidor fora do navegador.** Uma verificação automática reprova a versão se algum código de servidor ou texto de consulta ao banco aparecer no pacote enviado ao navegador.
- **Tecnologias atuais e mantidas:** TypeScript, React, Node.js 24 (versão de segurança mais recente da linha, de 10/11/2026) e SQL Server. O Node.js vai dentro do instalador, com a soma de verificação oficial conferida na montagem.

---

## 3. Código-fonte e processo de desenvolvimento

- **Controle de versão.** Todo o código está em repositório Git privado, com o histórico completo de cada alteração.
- **Tipagem estrita.** O código é TypeScript em modo estrito, que barra na compilação uma classe inteira de erros.
- **Padrão de código automático.** ESLint e Prettier rodam em toda versão; código fora do padrão reprova a entrega.
- **Testes automatizados.**
  - 503 testes unitários cobrem as regras de cálculo, de validação, de permissão, de rateio, de leitura de planilhas e do login com a conta Microsoft.
  - 36 roteiros abrem o sistema num navegador real e exercitam login, grade, importação, exportação, conferência, administração e permissões.
- **Verificação automática a cada versão (CI).** Antes de qualquer versão ser aceita, 31 etapas rodam sozinhas, entre elas:
  - tipos, padrão de código e testes;
  - conferência de que cada uma das 147 funções do servidor declara a permissão que exige;
  - instalação do zero e aplicação das migrações num SQL Server de teste, duas vezes (a segunda não pode mudar nada);
  - importação, desfazer, numeração e recálculo, inclusive com falhas provocadas no meio da carga e do desfazer;
  - comparação do cálculo feito pela tela com o feito pelo banco.
- **Revisão independente.** As versões de segurança e a 1.4.33 passaram por revisão de código feita por um revisor separado, que não conhecia as conclusões de quem escreveu. Os pontos apontados foram corrigidos antes da entrega.
- **Homologação antes da publicação.** Cada versão é instalada primeiro no ambiente de homologação e só é publicada depois de validada lá.
- **Notas de versão.** Cada versão tem um documento com o que mudou, o que acontece com os dados, como atualizar, o que conferir depois e as limitações conhecidas.
- **Desenvolvimento com apoio de inteligência artificial**, sob condução e homologação da área de negócio, com as verificações acima aplicadas a todo o código.

---

## 4. Banco de dados

- **Integridade garantida pelo banco.** As tabelas são ligadas por chaves estrangeiras: não existe conexo apontando para pessoa, contrato ou produto inexistente. Um cadastro em uso não pode ser apagado, e a mensagem diz onde ele é usado.
- **Consultas parametrizadas.** Todos os valores vindos da tela chegam ao banco como parâmetros, nunca concatenados no texto da consulta. Onde a consulta depende de uma coluna escolhida pelo usuário (ordenação, filtros, colunas criadas pelo usuário), o nome passa por uma lista de colunas conhecidas e por validação de formato.
- **Valores com precisão fixa.** Os valores monetários são guardados com 10 casas decimais, sem arredondar etapas intermediárias.
- **Evolução controlada.** O esquema muda só por migrações numeradas (54 até esta versão). Cada migração roda dentro de uma transação: ou aplica inteira, ou não aplica nada. O instalador faz backup do banco antes de aplicá-las, com verificação de integridade do arquivo.
- **Login próprio, com privilégio mínimo.** O sistema acessa o banco com um login dedicado, sem permissão de administrador do SQL Server.
- **Conexão cifrada** entre o sistema e o SQL Server, por padrão.
- **Histórico que não pode ser alterado.** O registro de quem alterou cada cadastro (seção 5.5) é protegido por um gatilho do próprio banco, que recusa alterar ou apagar qualquer linha dele.
- **Proteção contra sobrecarga.** O número de conexões é limitado, as consultas de tela têm tempo máximo (120 segundos) e são canceladas no banco quando o usuário desiste da tela.
- **Índices medidos.** Os índices foram criados a partir de medições com o volume real (167.912 conexos).

---

## 5. Segurança

### 5.1 Autenticação

- **Login com a conta Microsoft** (Entra ID ou ADFS, padrão OpenID Connect), com o perfil definido pelo grupo do AD, ou com usuário e senha próprios.
  - A assinatura do token devolvido pelo provedor é conferida a cada login.
  - Cada usuário tem o perfil do cadastro e o perfil em vigor: quem sai do grupo do AD perde o perfil que o grupo dava no login seguinte.
  - Quem não consegue entrar recebe uma mensagem genérica; o motivo fica só no registro interno.
- **Senhas** guardadas apenas como hash bcrypt (custo 12). Mínimo de 8 caracteres. A senha inicial e toda senha definida por um administrador exigem troca no primeiro acesso.
- **Bloqueio por tentativas:** 5 erros em 15 minutos bloqueiam o login por 15 minutos. Há também um limite por endereço de origem.
- **E-mail de boas-vindas** gerado pelo servidor e enviado só ao e-mail do cadastro. A tela não escolhe o destinatário.

### 5.2 Sessão

- O cookie de sessão é um código aleatório de 64 bytes, marcado como `HttpOnly`, `SameSite=Lax` e `Secure` em HTTPS. O banco guarda só o hash (SHA-256) dele: quem ler a tabela de sessões não consegue se passar por ninguém.
- A sessão expira em 8 horas e é conferida no banco a cada requisição: usuário inativado ou perfil alterado vale na hora.

### 5.3 Autorização

- **Perfis de acesso com permissões por módulo** (consultar, incluir, alterar, excluir, importar, exportar).
- **Conferência no servidor em toda chamada.** Uma verificação automática garante que as 147 funções do servidor declaram a permissão exigida.
- **O servidor aplica as mesmas regras das telas.** Chamadas feitas por fora da tela, mesmo com perfil de administrador, não gravam campos que a tela não edita nem valores que o formulário recusaria.
- **Proteções da administração:**
  - o perfil de sistema não pode ser alterado nem excluído;
  - o sistema nunca fica sem um administrador ativo;
  - ninguém concede uma permissão que não tem, nem altera um usuário mais poderoso;
  - o mapeamento de grupos do AD segue a mesma regra;
  - só quem tem todas as permissões altera o provedor de login Microsoft e os mapeamentos de grupo;
  - ninguém amplia o próprio perfil.
- **Dados pessoais restritos.** CPF, CNPJ e número de identificação só aparecem para quem tem permissão de consultar o cadastro de pessoas, na grade, na exportação e no histórico.

### 5.4 Entrada do servidor

- **Cabeçalhos de segurança** em toda resposta: política de segurança de conteúdo (CSP) com código aleatório por página, sem liberar script embutido; HSTS; proteção contra enquadramento por outros sites; `nosniff`; `Cross-Origin-Resource-Policy`.
- **Gravações vindas de outro site são recusadas** antes de chegar a qualquer função (proteção contra CSRF), além do `SameSite` do cookie.
- **Só os métodos HTTP usados** (GET, HEAD, POST, OPTIONS). Os demais recebem recusa imediata.
- **Limites de tamanho:** 1 MB sem sessão válida, 64 MB com sessão e 200 MB só nas rotas de envio de planilha.
- **Mensagens de erro genéricas** para o usuário, com um código de referência. O detalhe técnico fica só no registro interno.
- **Nenhuma divulgação de versão** para a rede.

### 5.5 Rastreabilidade

- **Histórico de alterações:** toda inclusão, alteração e exclusão nos cadastros grava usuário, data, e o valor antes e depois, na mesma transação da gravação. Não existe alteração sem rastro, e o histórico não pode ser apagado.
- **Auditoria das cargas:** cada importação registra quem fez, quando, quanto tempo levou, e guarda a planilha enviada.
- **Senhas e segredos nunca entram no histórico.**

### 5.6 Arquivos enviados

- Só planilhas `.xlsx`, conferidas pela estrutura interna antes da leitura.
- **Proteção contra arquivos montados para derrubar o servidor:** estrutura adulterada é recusada, e a leitura tem teto de tamanho depois de descompactada.
- **Fotos** só em PNG, JPEG, WebP ou GIF, com limite de tamanho e de quantidade.

### 5.7 Segredos

- A senha do servidor de e-mail e o segredo do login Microsoft ficam **cifrados no banco** (AES-256-GCM). A chave fica no arquivo de configuração do servidor, legível só por administradores e pela conta do serviço. Se a chave faltar, o sistema recusa guardar uma senha ou um segredo novo e informa o motivo; não grava sem cifrar (1.4.34).
- **Nenhum segredo no código-fonte:** a busca em todo o histórico do repositório (669 alterações) não encontrou nenhum.

---

## 6. Avaliações de segurança realizadas

| Data | Avaliação | Resultado |
|---|---|---|
| 10/11/2026 | Auditoria geral do código (segurança, desempenho, operação) | Itens escolhidos corrigidos nas versões 1.4.21 a 1.4.27 |
| 24/11/2026 | Teste do analista de segurança da empresa na homologação | Pontos apontados corrigidos na 1.4.28 |
| 24/11/2026 | Auditoria do ponto de vista de um atacante | 3 pontos altos e 7 médios, todos corrigidos na 1.4.28 |
| 26/11/2026 | Novo teste do analista (chamada direta ao servidor) | Originou o histórico de alterações (1.4.30) e a validação completa no servidor (1.4.31) |
| 27/11/2026 | Teste de invasão no ambiente local | Nenhum ponto alto; 5 médios e 3 baixos, todos corrigidos na 1.4.31 |
| 27/11/2026 | Revisão independente das correções | 8 pontos adicionais, todos corrigidos na 1.4.31 |
| 27/11/2026 | Varredura OWASP ZAP (com login), Semgrep, Gitleaks e revisão de componentes | Nenhuma falha no scanner; 7 pontos de melhoria, todos tratados na 1.4.32 |
| 27/11/2026 | Teste de invasão de caixa-branca sobre a 1.4.32 | Nenhuma vulnerabilidade explorável de gravidade média ou maior; 2 pontos baixos e 1 informativo, avaliados e aceitos (seção 11) |
| 27/11/2026 | Revisão dirigida da importação e desfazer, do instalador e do login Microsoft | 4 pontos altos, 14 médios e 12 baixos, que só apareciam em falhas ou em sequências incomuns; todos corrigidos na 1.4.33 |
| 27/11/2026 | Três revisões independentes das correções da 1.4.33 | Um ponto alto e pontos menores nas próprias correções, todos corrigidos antes da entrega |
| 27/11/2026 | Levantamento das práticas do sistema, área por área, sobre a 1.4.33 | 4 pontos pequenos, todos corrigidos na 1.4.34 |

O teste de invasão de caixa-branca verificou, sem encontrar falha: acesso a dados de outro usuário, elevação de privilégio, gravação de campos indevidos, injeção de SQL, XSS, entidades externas em planilhas (XXE), injeção de fórmula na exportação, lógica financeira do rateio, sessão e CSRF.

Os relatórios completos acompanham este documento (seção 13).

---

## 7. Integridade dos dados e do cálculo

- **Cálculo único.** As 19 colunas calculadas seguem uma regra só, a mesma para todos os conexos, no lugar de fórmulas espalhadas em planilhas.
- **Cálculo verificado.** O cálculo existe em duas implementações (a da tela e a do banco), e um teste automático confere, linha a linha, que as duas dão o mesmo resultado. Na base completa, nenhuma diferença chega a um centavo.
- **Conferência com a base de origem.** O sistema compara a própria base com a planilha do SharePoint e aponta cada diferença e o motivo. É assim que se comprova que a carga ficou igual à origem.
- **Cargas reversíveis.** Cada importação pode ser desfeita por inteiro, inclusive os cadastros que ela alterou.
  - O registro do que a carga alterou é gravado na mesma transação da alteração: uma carga interrompida no meio continua podendo ser desfeita.
  - Só a carga mais recente pode ser desfeita, para o desfazer nunca devolver um valor intermediário.
  - O cadastro que a carga criou e outro registro passou a usar é mantido, e o sistema informa o que ficou.
  - Durante a carga e o desfazer, o sistema fica só para consulta. Se o servidor cair no meio, o desfazer é retomado sozinho.
- **Validação em toda entrada.** Tela, grade, colar do Excel e importação passam pelas mesmas regras. Os dados antigos continuam editáveis: a regra vale para o campo que o usuário alterar.
- **Rateio que conserva o valor.** No rateio entre herdeiros, os percentuais precisam somar exatamente 100%, e a soma das partes é sempre igual ao valor original.
- **Proteção contra edição simultânea.** Duas pessoas alterando o mesmo registro não sobrescrevem uma à outra sem aviso.

---

## 8. Desempenho e capacidade

Medições com a base completa (167.912 conexos, 6.204 pessoas, 7.791 contratos):

| Operação | Medição |
|---|---|
| Primeira página da grade | Cerca de 0,1 segundo |
| Exportação da base inteira para Excel | Cerca de 40 segundos, arquivo de 81 MB |
| Memória no pico da exportação | Cerca de 630 MB |
| Carga completa de dados | Cerca de 5 minutos |
| Desfazer a carga completa | Cerca de 1 minuto e meio |

- A exportação grande roda em segundo plano no servidor, uma por vez, sem travar os demais usuários.
- O banco ocupa cerca de 1,6 GB, e o backup diário compactado, cerca de 0,3 GB.
- O sistema foi dimensionado para até 10 usuários, com folga.

---

## 9. Instalação, atualização e operação

- **Instalador próprio.** Um único arquivo instala e atualiza: cria as tabelas, registra o serviço, libera a porta, agenda o backup e confere a configuração do proxy.
- **Integridade do instalador.** A soma de verificação (SHA-256) de cada instalador é publicada junto com a versão e conferida antes da instalação.
- **Privilégio mínimo no servidor.**
  - O serviço roda com a conta Serviço Local do Windows, e não como administrador.
  - A pasta do sistema só pode ser alterada por administradores.
  - O arquivo de configuração, que guarda a conexão com o banco e a chave dos segredos, é legível só por administradores e pela conta do serviço.
- **Atualização segura.**
  - O instalador faz backup do banco antes de alterá-lo e aplica as migrações em transação.
  - Depois de iniciar o serviço, espera o sistema responder com a versão nova antes de dar a atualização por concluída.
  - Se o banco falhar ou o serviço não subir, oferece voltar à versão anterior e mostra onde está o backup.
- **Verificação da instalação.** Um comando confere serviço, permissões de pasta, configuração e banco, e termina com "TUDO OK" ou com a lista do que falhou.
- **Backup diário automático**, às 02:00, com verificação de integridade do arquivo e retenção de 14 dias. O roteiro de restauração está no guia de instalação.
- **Registros.** O sistema grava registros diários, guardados por 90 dias, e mantém a tela Administração › Erros, com cada erro e seu código de referência.
- **Monitoramento.** Um endereço de verificação informa à TI se o sistema está no ar.
- **Documentação.** Guia de instalação em produção, com pré-requisitos, passo a passo, problemas comuns e anexos para o DBA, o IIS, o nginx e o login Microsoft.

---

## 10. Validação na homologação (QAS)

A versão 1.4.34 foi instalada no ambiente de homologação em 28/11/2026, por atualização sobre a 1.4.33, e testada pelo responsável pelo sistema.

A versão 1.4.33 foi instalada no mesmo ambiente em 27/11/2026, por atualização sobre a 1.4.32, e testada pelo responsável pelo sistema.

A versão 1.4.32 foi instalada no mesmo ambiente em 27/11/2026, sobre a 1.4.31. Nela foram conferidos:

- instalação sem erros e versão correta no rodapé;
- login e troca de tema;
- desfazer uma importação e importar de novo;
- conferência da importação;
- exportação da base inteira (167.912 conexos), com download pelo nginx e abertura no Excel;
- console do navegador em cinco telas, sem nenhum bloqueio da política de segurança;
- cabeçalhos de segurança recebidos pelo navegador: CSP com código por página, HSTS e `Cross-Origin-Resource-Policy`; o nginx não divulga a própria versão.

Em versões anteriores, no mesmo ambiente, foram conferidos o serviço rodando com a conta Serviço Local, as permissões da pasta e do arquivo de configuração e o cookie de sessão com `Secure` e `HttpOnly`.

---

## 11. Riscos residuais e limites desta avaliação

Nenhum dos itens abaixo permite ler ou alterar dados sem a permissão correspondente. Eles foram avaliados e aceitos.

| Item | Situação |
|---|---|
| Backup do banco não é cifrado | O arquivo fica na pasta de backup do SQL Server. A proteção é a restrição de acesso a essa pasta. Os segredos dentro do banco já estão cifrados. |
| Teste de conexão do servidor de e-mail | Um administrador pode apontá-lo para um servidor interno. Restrito a quem tem a permissão de configurações e às portas de e-mail. |
| Exportação sem neutralizar fórmulas | Não se aplica: o arquivo é `.xlsx` com texto tipado, e o Excel não executa o conteúdo como fórmula. |
| Desfazer na grade | Quem já pode editar conexos pode restaurar um valor de cadastro inativo. Tipo, tamanho e campos continuam conferidos. |
| Instalador sem assinatura digital | O Windows mostra o aviso do SmartScreen. A integridade é conferida pela soma SHA-256 publicada. |
| Servidor único | Não há redundância: reiniciar o serviço causa indisponibilidade de poucos minutos. Adequado ao porte (até 10 usuários). |

Limites da avaliação:

- Os testes de invasão e a varredura foram feitos internamente e no ambiente local. Não substituem um teste feito por terceiros. O ambiente de homologação pode ser disponibilizado para isso.
- O servidor, o proxy e a rede da homologação não foram testados, porque dependem de autorização da infraestrutura. A seção 12 lista o que conferir.
- O login com a conta Microsoft e o envio de e-mail por um servidor real ainda precisam ser exercitados na homologação.
- A varredura OWASP ZAP, a busca de segredos e os testes de invasão foram feitos sobre as versões 1.4.31 e 1.4.32 e não foram repetidos na 1.4.33 nem na 1.4.34. A 1.4.33 passou pelos testes automatizados, pela prova por chamada direta, pela conferência de bibliotecas e pelas revisões independentes.
- A 1.4.34 tem quatro ajustes pequenos sobre a 1.4.33, sem mudança de tela, de banco ou de instalador. Passou pelos testes unitários, pela verificação automática (CI) e pela conferência de bibliotecas. Os roteiros com navegador, a prova por chamada direta e a revisão independente não foram repetidos nela. A recusa de guardar segredo sem a chave foi verificada por teste automatizado, e não pela tela.
- O instalador foi bastante alterado na 1.4.33 e é o mesmo na 1.4.34. A atualização foi validada na homologação nas duas versões. A instalação do zero com ele foi verificada por compilação, por testes das rotinas e por revisão independente, mas ainda não foi executada num servidor.
- O ambiente de produção ainda não existe. A instalação nele seguirá o mesmo guia usado na homologação.

---

## 12. O que depende da infraestrutura

Estes itens não dependem do código do sistema. Em produção, precisam estar garantidos:

- [ ] Acesso só por HTTPS, com TLS 1.2 ou superior e certificado válido.
- [ ] O proxy repassa `X-Forwarded-Proto: https` (o sistema então envia o HSTS).
- [ ] A porta do sistema (3000) acessível só pelo proxy.
- [ ] Windows Server e SQL Server com as atualizações de segurança em dia.
- [ ] Login do banco próprio do sistema, sem permissão de administrador do SQL Server.
- [ ] Porta do SQL Server acessível só pelo servidor do sistema e pela TI.
- [ ] Pasta de backup do banco acessível só a administradores.
- [ ] Acesso remoto ao servidor restrito à TI.
- [ ] Um teste de restauração de backup realizado.

Na homologação já foram confirmados: HTTPS com HSTS, o proxy sem divulgar a versão, o serviço com conta de baixo privilégio e as permissões de pasta.

---

## 13. Documentos de apoio

| Documento | Conteúdo |
|---|---|
| Guia de instalação em produção | Pré-requisitos, passo a passo, verificação, backup e restauração |
| Notas das versões 1.4.21 a 1.4.34 | O que mudou em cada versão, como atualizar e o que conferir |
| Prova da versão 1.4.31 | Resultado das chamadas diretas ao servidor |
| Varredura de segurança de 27/11/2026 | OWASP ZAP, Semgrep, Gitleaks e componentes, com o checklist do servidor |
| Teste de invasão de 27/11/2026 | Achados, o que foi testado sem falha e a disposição de cada item |
