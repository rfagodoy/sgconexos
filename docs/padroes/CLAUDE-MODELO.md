# CLAUDE.md — modelo

> Copie este arquivo para a raiz do projeto novo com o nome `CLAUDE.md`, preencha o bloco "Projeto" e apague esta citação.
> As regras vêm de `PADRAO-DE-DESENVOLVIMENTO.md`; o número entre parênteses é a prática correspondente.

## Projeto

- **O que é:** <uma frase sobre o sistema e quem usa>
- **Stack:** <linguagem, framework, banco>
- **Como subir:** `<comando>`
- **Conferir antes de entregar:** `<tipos>` · `<lint>` · `<testes>` · `<checagens>` · `<build>`
- **Testes com banco:** `<comando>` (banco de teste; nunca o de homologação ou produção)
- **Idioma:** respostas, comentários, mensagens de tela e documentos em português.

## Estrutura

- Pastas por assunto do negócio. Regras, funções de servidor e testes de um assunto ficam juntos. (1.1)
- Código que fala com o banco ou lê segredo fica em módulo só de servidor. Nada disso pode chegar ao navegador. (1.2)
- Regra de negócio e validação em função pura, com o teste no arquivo ao lado. A tela e o servidor usam a mesma função. (1.3)
- Use os módulos centrais do projeto para banco, permissão, erros e avisos. Não crie um caminho paralelo. (1.5)
- O que aparece em mais de um lugar (versão, variáveis de ambiente) tem uma fonte única; os outros arquivos são gerados e conferidos, nunca editados à mão. (1.4)

## Segurança

- Toda função do servidor começa declarando a permissão que exige. Função pública declara que é pública. (2.5)
- O servidor não confia na tela: aceita só os campos que a operação pode alterar e valida cada valor. (2.6)
- Em operações sobre o próprio usuário, o identificador vem da sessão, não do pedido. (2.8)
- Todo valor vai ao banco como parâmetro. Nome de tabela ou coluna dinâmico passa por lista de permitidos. (2.9)
- Conteúdo de usuário entra na página só como texto. Sem script embutido. (2.10)
- Arquivo enviado é conferido pelo conteúdo, com limite de tamanho, inclusive depois de descompactado. (2.15)
- Redirecionamento com destino vindo de fora aceita só caminho interno. (2.16)
- Erro inesperado: frase genérica com código de referência para o usuário, detalhe só no registro interno. (2.20)
- Senha: só hash lento com sal. Mesma resposta para usuário inexistente e senha errada. (2.1)
- Sessão: identificador aleatório, só o hash no banco, cookie `HttpOnly`, `SameSite` e `Secure`. (2.4)

## Banco de dados

- Mudança de esquema só por migração numerada, em transação, que possa rodar duas vezes sem mudar nada. (3.3)
- Integridade no banco: chave primária, chave estrangeira e restrições, com nomes padronizados. (3.1)
- Dinheiro em decimal de precisão fixa. (3.2)
- Operações que precisam valer juntas rodam numa transação. A trilha de auditoria é gravada na mesma transação da alteração. (3.5, 4.3)
- Listas grandes paginadas no servidor, com ordenação estável. (11.1)

## Código

- Tipagem estrita. Sem `any` e sem desligar regra de lint sem um comentário que diga o motivo. (5.1, 5.2)
- Comentário explica o porquê e a origem da decisão; não repete o código. (5.3)
- Recusa esperada usa o tipo de erro do projeto, com o status certo. Não engula erro em silêncio. (5.4)
- Mensagem para o usuário diz o que aconteceu e o que fazer, sem termo técnico. (9.4)
- Dado pessoal só aparece para quem tem permissão, em todas as saídas: tela, exportação e histórico. (10.1)

## Testes

- Regra nova ou alterada vem com teste unitário. Defeito corrigido vem com o teste que o reproduz. (6.1, 6.5)
- O que depende do banco é testado contra banco real, inclusive o caminho de falha. (6.2)
- Roteiro de teste cria os próprios dados e apaga só o que criou, pelo identificador exato. (6.2)
- Antes de dizer que terminou, rode os comandos de conferência e informe o resultado de cada um. Diga também o que **não** foi testado.

## Entrega

- Trabalhe em ramo próprio; nada direto na linha principal. Uma entrega por assunto.
- Só faça commit, envio ou publicação quando for pedido.
- Mudança que afeta instalação, dados ou comportamento entra nas notas da versão: o que muda, o que acontece com os dados, como atualizar, o que conferir, limitações. (12.3)
- A versão é validada na homologação antes de ser publicada. (8.1)

## Nunca faça

- Nunca escreva senha, chave, token ou endereço de conexão em código, teste, documento, mensagem de commit ou resposta.
- Nunca leia nem mostre o conteúdo do arquivo de configuração com segredos (`.env`). Use o modelo (`.env.example`).
- Nunca registre em log ou na trilha de auditoria senha, hash, token ou segredo. (4.4)
- Nunca monte consulta concatenando entrada de usuário. (2.9)
- Nunca crie função de servidor sem declarar a permissão. (2.5)
- Nunca desligue uma verificação, um teste ou uma regra de lint para fazer a entrega passar. Corrija a causa ou pare e avise.
- Nunca altere o esquema do banco fora de uma migração, nem edite uma migração que já foi publicada. (3.3)
- Nunca rode comando destrutivo (apagar dados, recriar banco, forçar envio) sem confirmação explícita.
- Nunca use o banco de homologação ou de produção em teste automático, nem dado pessoal real em exemplo.
- Nunca apague em teste por padrão amplo (`like`, faixa de identificadores). Apague só o que o teste criou. (6.2)
- Nunca teste a segurança de um ambiente que não seja o local sem autorização por escrito.
- Nunca adicione dependência sem dizer por que ela é necessária e sem conferir se tem vulnerabilidade conhecida. (7.5)
- Nunca afirme que algo funciona sem ter executado. Se não deu para testar, diga.

## Antes de produção

Confira o sistema com `CHECKLIST-DE-QUALIDADE.md`. Itens obrigatórios pendentes impedem a publicação, a não ser que a exceção esteja registrada com o risco e quem aceitou.
