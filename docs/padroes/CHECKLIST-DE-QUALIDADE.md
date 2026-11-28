# Checklist de qualidade antes da produção

> Para conferir qualquer sistema novo antes de ele entrar em produção.
> Cada item remete à prática correspondente em `PADRAO-DE-DESENVOLVIMENTO.md` (número entre parênteses).

## Como usar

- **[O] obrigatório:** o sistema não entra em produção sem isso. Se um item obrigatório não puder ser cumprido, a exceção é registrada por escrito, com o risco e quem aceitou.
- **[R] recomendado:** deve ter prazo ou justificativa para ficar de fora.
- **△** marca os itens que o sistema de referência (Gestão de Conexos 1.4.34) ainda não cumpre, cumpre em parte ou não teve conferidos. Estão aqui porque um sistema novo deve nascer com eles.
- Marque só o que foi **verificado**, e não o que "deve estar certo". Onde couber, anote ao lado a evidência (comando, arquivo, relatório).

---

## 1. Arquitetura e organização

- [ ] **[O]** As pastas seguem os assuntos do negócio, com regras, funções de servidor e testes de cada assunto juntos. (1.1)
- [ ] **[O]** Código de servidor (consultas, segredos, lógica interna) fica em módulos que o navegador não recebe. (1.2)
- [ ] **[O]** Uma verificação automática reprova o build se código de servidor aparecer no pacote do navegador. (1.2)
- [ ] **[O]** Regras de negócio e validações estão em funções puras, e a mesma função é usada pela tela e pelo servidor. (1.3)
- [ ] **[O]** Versão e variáveis de ambiente têm fonte única, com verificação de que os derivados estão em dia. (1.4)
- [ ] **[O]** Existe um módulo único para acesso ao banco, um para conferência de permissão e um para registro de erros. (1.5)
- [ ] **[R]** As convenções de nomes (arquivos, banco, código) estão escritas e são seguidas. (1.6)
- [ ] **[R]** △ Um idioma só para nomes de arquivos, tabelas e identificadores.
- [ ] **[R]** △ O lint proíbe importar módulo de servidor a partir de componente de tela.
- [ ] **[R]** △ Nenhum arquivo de código passa de um tamanho combinado (por exemplo, 800 linhas).
- [ ] **[R]** △ As decisões de arquitetura estão registradas, uma por arquivo.

## 2. Segurança

### Autenticação

- [ ] **[O]** Senhas guardadas só como hash lento com sal (bcrypt, scrypt ou Argon2). (2.1)
- [ ] **[O]** O login devolve a mesma mensagem, no mesmo tempo, para usuário inexistente e senha errada. (2.1)
- [ ] **[O]** Há limite de tentativas por conta, gravado no banco, e por endereço de origem. (2.2)
- [ ] **[O]** O endereço de origem informado por cabeçalho só é aceito quando vem do proxy local. (2.2)
- [ ] **[O]** Senha inicial e senha definida por administrador exigem troca, e o servidor recusa outras operações até a troca. (2.3)
- [ ] **[O]** Nenhuma senha padrão conhecida funciona depois da instalação.
- [ ] **[O]** Login federado, quando existe: PKCE, `state`, `nonce`, assinatura do token e diretório conferidos; endereço de retorno fixo. (2.17)
- [ ] **[R]** △ Segundo fator de autenticação para login local, ao menos para administradores.
- [ ] **[R]** △ Senhas conferidas contra lista de senhas vazadas.
- [ ] **[R]** △ Senha inicial gerada na instalação, única por ambiente.

### Sessão

- [ ] **[O]** Identificador de sessão aleatório, gerado por fonte criptográfica, com pelo menos 128 bits. (2.4)
- [ ] **[O]** O banco guarda só o hash do identificador da sessão. (2.4)
- [ ] **[O]** Cookie com `HttpOnly`, `SameSite` e `Secure` em HTTPS. (2.4)
- [ ] **[O]** A sessão expira, e é conferida no servidor a cada requisição. (2.4)
- [ ] **[O]** Inativar um usuário ou trocar a senha encerra as sessões abertas dele. (2.4)
- [ ] **[O]** Mudança de perfil ou de permissão vale na requisição seguinte. (2.4)
- [ ] **[R]** △ Expiração por inatividade, além da validade máxima.

### Autorização

- [ ] **[O]** Toda função do servidor declara a permissão que exige; as públicas declaram que são públicas. (2.5)
- [ ] **[O]** Uma verificação no CI reprova função de servidor sem declaração de permissão. (2.5)
- [ ] **[O]** A sessão é exigida antes de a entrada ser lida, exceto numa lista explícita de funções públicas. (2.5)
- [ ] **[O]** O servidor aceita só os campos que cada operação pode alterar (lista branca). (2.6)
- [ ] **[O]** O servidor valida os valores com as mesmas regras do formulário. (2.6)
- [ ] **[O]** Ninguém concede permissão que não tem, nem altera usuário mais poderoso, nem amplia o próprio perfil. (2.7)
- [ ] **[O]** O sistema não pode ficar sem administrador ativo, e o perfil de sistema não pode ser alterado nem excluído. (2.7)
- [ ] **[O]** Em operações sobre o próprio usuário, o identificador vem da sessão. (2.8)
- [ ] **[O]** Trocar um identificador no pedido não dá acesso a registro de outro usuário (testado). (2.8)
- [ ] **[O]** Existe uma prova por chamada direta ao servidor, com tentativas recusadas e banco conferido sem alteração. (6.4)

### Entradas e saídas

- [ ] **[O]** Todo valor chega ao banco como parâmetro; nenhuma consulta concatena entrada de usuário. (2.9)
- [ ] **[O]** Nomes de tabela e coluna dinâmicos (ordenação, filtros) passam por validação de formato e lista de permitidos. (2.9)
- [ ] **[O]** Nenhum HTML é montado com conteúdo de usuário sem escape. (2.10)
- [ ] **[O]** Política de segurança de conteúdo (CSP) ativa, sem liberar script embutido. (2.10)
- [ ] **[O]** Gravações vindas de outra origem são recusadas (conferência de origem ou token anti-CSRF). (2.11)
- [ ] **[O]** Redirecionamentos com destino vindo de fora aceitam só caminhos internos. (2.16)
- [ ] **[O]** Conexões de saída configuráveis têm destino restrito, e credencial guardada só é reusada para o mesmo destino. (2.19)
- [ ] **[O]** Exportações gravam conteúdo de usuário como texto, sem risco de execução de fórmula. (2.22)

### Entrada do servidor

- [ ] **[O]** Cabeçalhos de segurança em toda resposta: CSP, proteção contra enquadramento, `nosniff`, política de referência, HSTS em HTTPS. (2.12)
- [ ] **[O]** Métodos HTTP não usados recebem recusa imediata. (2.12)
- [ ] **[O]** CORS desabilitado, ou restrito a uma lista de origens sem curinga. (2.13)
- [ ] **[O]** Limite de tamanho de requisição menor para anônimos, com a sessão conferida antes de ler o corpo. (2.14)
- [ ] **[O]** A versão do sistema e dos componentes não é divulgada para a rede. (2.21)
- [ ] **[R]** △ Limite de taxa geral, além do limite do login.
- [ ] **[R]** △ CSP sem `'unsafe-inline'` também para estilos.

### Arquivos enviados

- [ ] **[O]** O tipo do arquivo é conferido pelo conteúdo, e não pela extensão. (2.15)
- [ ] **[O]** Há limite de tamanho por arquivo e por requisição. (2.15)
- [ ] **[O]** Arquivos compactados têm teto de tamanho depois de abertos, contado na descompactação. (2.15)
- [ ] **[O]** Imagens aceitas por lista de tipos, sem formatos que carregam script (SVG). (2.15)
- [ ] **[O]** Nome de arquivo vindo do usuário nunca é usado para montar caminho no servidor.
- [ ] **[R]** △ O conteúdo real das imagens é conferido (assinatura do arquivo).

### Segredos e criptografia

- [ ] **[O]** Nenhum segredo no código-fonte nem no histórico do repositório (busca automática executada). (2.18)
- [ ] **[O]** O arquivo de configuração com segredos está fora do controle de versão. (2.18)
- [ ] **[O]** Segredos guardados no banco são cifrados com algoritmo autenticado, com a chave fora do banco. (2.18)
- [ ] **[O]** No servidor, o arquivo de configuração é legível só por administradores e pela conta do serviço. (2.18)
- [ ] **[O]** Nenhum segredo, consulta ou hash chega ao pacote do navegador (verificação automática). (1.2)
- [ ] **[O]** Valores aleatórios de segurança vêm de fonte criptográfica.
- [ ] **[R]** Sem a chave de cifragem, o sistema recusa gravar o segredo, em vez de gravá-lo em claro. (2.18)

### Erros

- [ ] **[O]** Erro inesperado mostra ao usuário uma frase genérica com código de referência; o detalhe vai só para o registro interno. (2.20)
- [ ] **[O]** Erro esperado devolve o status 4xx certo, e erro inesperado devolve 500. (2.20)
- [ ] **[O]** Nenhuma mensagem do banco, pilha de execução ou caminho de arquivo chega à tela. (2.20)

### Avaliações

- [ ] **[O]** Varredura automática de vulnerabilidades executada na versão candidata, com login.
- [ ] **[O]** Teste de invasão executado, com os achados altos e médios corrigidos.
- [ ] **[O]** Riscos residuais registrados, com quem os aceitou.
- [ ] **[R]** △ Teste de invasão feito por terceiro independente.

## 3. Banco de dados

- [ ] **[O]** Toda tabela tem chave primária, e todo vínculo tem chave estrangeira (ou o motivo de não ter está escrito). (3.1)
- [ ] **[O]** Regras do dado estão no banco como restrições de valor e de unicidade. (3.1)
- [ ] **[O]** Valores monetários em decimal de precisão fixa, sem ponto flutuante em nenhuma etapa. (3.2)
- [ ] **[O]** Toda mudança de esquema é uma migração numerada, registrada numa tabela de controle. (3.3)
- [ ] **[O]** Cada migração roda numa transação e pode ser aplicada duas vezes sem mudar nada. (3.3)
- [ ] **[O]** O CI instala o banco do zero e aplica as migrações duas vezes. (3.3)
- [ ] **[O]** A atualização faz backup do banco antes de aplicar migrações e para se o backup falhar. (3.4)
- [ ] **[O]** Há limite de conexões e tempo máximo para as consultas. (3.5)
- [ ] **[O]** Operações que precisam valer juntas rodam numa transação. (3.5)
- [ ] **[O]** Conexão com o banco cifrada, com o certificado validado por padrão. (3.6)
- [ ] **[O]** A aplicação usa login próprio, sem privilégio de administrador do servidor de banco. (3.7)
- [ ] **[O]** Há índice em toda chave estrangeira e nas ordenações das telas principais. (3.9)
- [ ] **[O]** Backup diário automático, com verificação de integridade, retenção definida e aviso de falha. (3.10)
- [ ] **[O]** O roteiro de restauração está escrito e foi executado ao menos uma vez. (3.10)
- [ ] **[R]** Registros editáveis por mais de uma pessoa têm controle de edição simultânea. (3.8) △ no sistema de referência, só na tela principal
- [ ] **[R]** Os índices foram medidos com volume real, e a medição está registrada. (3.9)
- [ ] **[R]** △ O login da aplicação tem papel mais restrito que o de dono do banco.
- [ ] **[R]** △ Cópia do backup fora do servidor de banco.
- [ ] **[R]** △ Teste de restauração periódico.
- [ ] **[R]** △ Plano de volta para cada migração.

## 4. Logs, auditoria e monitoramento

- [ ] **[O]** Log estruturado, com data, nível e evento. (4.1)
- [ ] **[O]** Rotação por tamanho e retenção definida para os arquivos de log. (4.1)
- [ ] **[O]** Um ponto central registra todo erro inesperado, com origem, usuário e referência. (4.2)
- [ ] **[O]** Toda inclusão, alteração e exclusão registra quem, quando e os valores antes e depois. (4.3)
- [ ] **[O]** O registro da trilha é feito na mesma transação da gravação. (4.3)
- [ ] **[O]** A trilha de auditoria não pode ser alterada nem apagada pela aplicação. (4.3)
- [ ] **[O]** Senhas, hashes, tokens e segredos não aparecem em log nem na trilha (com teste). (4.4)
- [ ] **[O]** △ Login, falha de login, bloqueio e mudança de permissão são registrados. (No sistema de referência, o login bem-sucedido não fica registrado.)
- [ ] **[O]** Cargas e operações em massa registram quem fez, quando e o arquivo, e podem ser desfeitas. (4.5)
- [ ] **[O]** Existe endereço de verificação de saúde, sem autenticação e sem dado sensível. (4.6)
- [ ] **[O]** Requisições inválidas de anônimos não enchem o registro de erros. (4.7)
- [ ] **[R]** Existe uma tela ou relatório para o administrador consultar os erros. (4.2)
- [ ] **[R]** △ Dados pessoais são mascarados nas mensagens de erro e no log.
- [ ] **[R]** △ Verificação de prontidão que inclui o banco.
- [ ] **[R]** △ Métricas de tempo de resposta e de erros, com alerta.

## 5. Qualidade de código

- [ ] **[O]** Tipagem estrita ligada, sem erros de tipo. (5.1)
- [ ] **[O]** Lint e formatação automáticos, sem erros. (5.2)
- [ ] **[O]** Recusas esperadas usam um tipo de erro com status; nenhum `catch` engole erro em silêncio sem motivo escrito. (5.4)
- [ ] **[O]** Arquivos gerados têm comando de geração e de conferência. (5.6)
- [ ] **[R]** Os comentários explicam o porquê e a origem das decisões. (5.3)
- [ ] **[R]** Módulos centrais são impostos por lint. (5.5)
- [ ] **[R]** △ Variáveis e parâmetros não usados reprovam a compilação.
- [ ] **[R]** △ Não há pendências marcadas no código (`TODO`, `FIXME`) sem responsável e prazo.

## 6. Testes

- [ ] **[O]** Toda regra de negócio pura tem teste unitário. (6.1)
- [ ] **[O]** Os testes unitários rodam sem banco e sem rede, em menos de um minuto. (6.1)
- [ ] **[O]** O que depende do banco é testado contra um banco real, e não simulado. (6.2)
- [ ] **[O]** Os caminhos de falha das operações críticas são testados com a falha provocada. (6.2)
- [ ] **[O]** Os roteiros de teste apagam só os dados que criaram, pelo identificador exato. (6.2)
- [ ] **[O]** Os fluxos principais têm roteiro de ponta a ponta com navegador real. (6.3)
- [ ] **[O]** Todos os testes passaram sobre o código final da versão candidata, e o que não foi testado está escrito nas notas.
- [ ] **[O]** Todo defeito corrigido tem teste que o reproduz. (6.5)
- [ ] **[R]** Mudanças de segurança passaram por revisão independente. (6.6)
- [ ] **[R]** △ A cobertura dos testes é medida.
- [ ] **[R]** △ Os roteiros de ponta a ponta rodam no CI.
- [ ] **[R]** △ Teste automático de acessibilidade nas telas principais.

## 7. Dependências

- [ ] **[O]** Arquivo de travamento de versões versionado, e instalação automática que o respeita. (7.1)
- [ ] **[O]** Nenhuma biblioteca com vulnerabilidade conhecida de gravidade alta ou crítica. (7.5)
- [ ] **[O]** Ambiente de execução na versão de segurança mais recente da linha usada. (7.5)
- [ ] **[O]** Executáveis de terceiros incluídos no pacote têm a soma de verificação conferida. (7.2)
- [ ] **[O]** O pacote de produção não leva dependências de desenvolvimento. (7.3)
- [ ] **[O]** △ A conferência de vulnerabilidades roda no CI.
- [ ] **[O]** △ A busca de segredos roda no CI.
- [ ] **[R]** △ Atualização automática de dependências configurada.
- [ ] **[R]** △ Versão do ambiente de execução fixada também para o desenvolvimento.

## 8. Configuração e deploy

- [ ] **[O]** Ambientes de desenvolvimento, homologação e produção separados. (8.1)
- [ ] **[O]** A versão candidata foi instalada e validada na homologação. (8.1)
- [ ] **[O]** Toda configuração por ambiente vem de variáveis; há um modelo sem valores reais no repositório. (8.2)
- [ ] **[O]** O sistema confere as variáveis obrigatórias ao subir. (8.2)
- [ ] **[O]** O CI roda em toda mudança e está verde na versão candidata. (8.3)
- [ ] **[O]** O pacote de produção é montado por script, a partir de build limpo. (8.5)
- [ ] **[O]** O serviço roda com conta de privilégio mínimo. (8.6)
- [ ] **[O]** A pasta do sistema só pode ser alterada por administradores. (8.6)
- [ ] **[O]** A atualização faz backup, guarda a versão anterior e sabe voltar. (8.6)
- [ ] **[O]** △ A instalação do zero e a atualização foram executadas de ponta a ponta com o pacote final. (No sistema de referência, a instalação do zero com o instalador da 1.4.33 ainda não foi executada num servidor.)
- [ ] **[O]** Existe um comando de verificação pós-instalação com resultado objetivo. (8.7)
- [ ] **[O]** A versão tem número único, notas e soma de verificação do instalador. (8.8)
- [ ] **[R]** Regras descobertas por defeito viraram verificações automáticas. (8.4)
- [ ] **[R]** △ Ambiente de desenvolvimento reprodutível por script ou contêiner.
- [ ] **[R]** △ Instalador assinado digitalmente.

## 9. Front-end e experiência de uso

- [ ] **[O]** Toda mensagem de erro diz o que aconteceu e o que fazer, sem termos técnicos. (9.4)
- [ ] **[O]** Formulário recusado marca os campos inválidos e leva o foco ao primeiro. (9.3)
- [ ] **[O]** A tela esconde o que o usuário não pode fazer, e o servidor recusa mesmo assim. (9.5)
- [ ] **[O]** Idioma da página declarado; controles sem texto têm rótulo acessível; campos têm rótulo ligado. (9.7)
- [ ] **[O]** △ As telas principais são utilizáveis só com o teclado. (Não conferido no sistema de referência.)
- [ ] **[R]** Avisos passam por um módulo único, e erro fica na tela até ser fechado. (9.2)
- [ ] **[R]** Toda tela com dados tem estado de carregamento e de lista vazia. (9.6)
- [ ] **[R]** Tema claro e escuro, com cores em variáveis centrais. (9.1)
- [ ] **[R]** △ Contraste conferido nos temas disponíveis.

## 10. LGPD e privacidade

- [ ] **[O]** △ Inventário dos dados pessoais: quais, onde ficam, para quê e com que base legal.
- [ ] **[O]** △ Regra de retenção e expurgo definida para cada conjunto de dados pessoais, inclusive arquivos guardados e trilha de auditoria.
- [ ] **[O]** Documentos de identificação só aparecem para quem tem permissão, em todas as saídas (tela, exportação, histórico). (10.1)
- [ ] **[O]** Arquivos temporários com dados pessoais ficam em pasta restrita e são apagados. (10.2)
- [ ] **[O]** Dados pessoais trafegam só por conexões cifradas. (10.4)
- [ ] **[O]** △ Nenhum dado pessoal real em ambiente de desenvolvimento sem autorização registrada.
- [ ] **[O]** △ As decisões de privacidade foram validadas com o encarregado de dados.
- [ ] **[R]** △ É possível exportar, corrigir e eliminar os dados de uma pessoa, com registro do pedido.
- [ ] **[R]** △ Demais dados pessoais (e-mail, telefone, nascimento) restritos por permissão.
- [ ] **[R]** △ Backups cifrados.
- [ ] **[R]** △ Aviso de privacidade disponível aos usuários do sistema.

## 11. Desempenho

- [ ] **[O]** Listas grandes são paginadas no servidor, com ordenação estável. (11.1)
- [ ] **[O]** Toda consulta tem tempo máximo. (11.4)
- [ ] **[O]** Respostas com dados saem sem cache; só arquivos estáticos imutáveis são guardados. (11.5)
- [ ] **[O]** O sistema foi medido com o volume de dados e o número de usuários previstos. (11.7)
- [ ] **[R]** Cargas e alterações em massa gravam em lotes. (11.2)
- [ ] **[R]** Operações longas rodam em segundo plano, com limite de simultaneidade. (11.3)
- [ ] **[R]** A tela cancela consultas que não espera mais. (11.4)
- [ ] **[R]** Bibliotecas pesadas são carregadas sob demanda. (11.6)
- [ ] **[R]** △ Teste de carga automatizado.

## 12. Documentação

- [ ] **[O]** README com o que é o sistema, como subir e como rodar as verificações. (12.1)
- [ ] **[O]** Guia de instalação com pré-requisitos, passo a passo, verificação e problemas comuns. (12.2)
- [ ] **[O]** Roteiro de backup e restauração. (12.2)
- [ ] **[O]** Notas da versão: o que muda, dados, como atualizar, o que conferir, limitações, o que não foi testado. (12.3)
- [ ] **[O]** Relatórios de segurança e a situação de cada achado guardados com o projeto. (12.4)
- [ ] **[R]** Documento de evidências com cuidados tomados, riscos residuais e limites da avaliação. (12.4)
- [ ] **[R]** △ Arquivo de instruções para o assistente de código na raiz (`CLAUDE.md`).
- [ ] **[R]** △ Catálogo das funções do servidor, com a permissão de cada uma.
- [ ] **[R]** △ Roteiro de resposta a incidentes.

---

## Entrada em produção: o que depende da infraestrutura

Estes itens não estão no código. São conferidos com a equipe de infraestrutura antes de liberar os usuários.

- [ ] **[O]** Acesso só por HTTPS, com TLS 1.2 ou superior e certificado válido.
- [ ] **[O]** O proxy informa ao sistema que a conexão é HTTPS (para o HSTS e o cookie `Secure`).
- [ ] **[O]** A porta do sistema é acessível só pelo proxy.
- [ ] **[O]** A porta do banco é acessível só pelo servidor do sistema e pela equipe responsável.
- [ ] **[O]** Sistema operacional e servidor de banco com as atualizações de segurança em dia.
- [ ] **[O]** Acesso remoto ao servidor restrito à equipe responsável.
- [ ] **[O]** Pasta de backup acessível só a administradores.
- [ ] **[O]** Um teste de restauração de backup realizado no ambiente de produção ou equivalente.
- [ ] **[O]** Monitoramento apontado para o endereço de verificação de saúde.
- [ ] **[O]** Soma de verificação do instalador conferida antes de instalar.
- [ ] **[O]** Verificação pós-instalação executada, com resultado "tudo certo".
- [ ] **[O]** Senha inicial trocada e contas de teste removidas.
- [ ] **[O]** Plano de volta combinado: quem decide, em quanto tempo, como.
- [ ] **[R]** O proxy não divulga a própria versão.
- [ ] **[R]** Janela de instalação e pessoas de plantão combinadas.

## Registro da conferência

| Campo | Valor |
|---|---|
| Sistema e versão | |
| Data | |
| Quem conferiu | |
| Itens obrigatórios pendentes | |
| Exceções aceitas, por quem | |
