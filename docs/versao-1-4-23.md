# Versão 1.4.23

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.23 |
| Data | 17 de novembro de 2026 |
| Substitui | 1.4.22 |
| Instalador | sgconexos-setup-1.4.23.exe |
| Migração de banco | Sim: 051, que converte as sessões abertas. Nenhuma tabela muda de estrutura. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão trata das proteções internas apontadas na auditoria de 10 de novembro: o que fica gravado no banco e o que o servidor devolve quando algo dá errado. As telas e os cálculos continuam iguais. Ninguém precisa entrar de novo por causa da atualização.

**Leia "Antes de voltar de versão ou restaurar o banco"**: esta versão acrescenta uma chave ao `.env` do servidor que passa a ser necessária para ler dois segredos gravados no banco.

---

## O que muda

### As sessões ficam no banco só como hash

**Como era.** Quando alguém entra no sistema, o navegador recebe um código de sessão e o banco guardava esse mesmo código. Quem lesse a tabela de sessões, num backup ou numa cópia do banco para homologação, podia usar uma sessão aberta como se fosse a pessoa.

**Como fica.** O banco guarda só o hash (SHA-256) do código. O código em si existe apenas no navegador de quem entrou, e do hash não se volta a ele.

A migração 051 converte as sessões que estiverem abertas na hora da atualização. Quem estava usando o sistema continua dentro.

### O segredo do login Microsoft e a senha do e-mail ficam cifrados

**Como era.** O segredo do cliente do login pela conta da empresa (SSO) e a senha do servidor de e-mail ficavam em texto puro no banco, dentro da configuração.

**Como fica.** Os dois são gravados cifrados (AES-256-GCM). A chave fica fora do banco: é a linha `SG_CHAVE_SEGREDOS` do `.env` do servidor, **gerada pelo instalador** na atualização. Com o banco sozinho não se abrem os segredos.

- Os valores que já estão gravados são cifrados na primeira vez que o serviço sobe depois da atualização.
- As telas de configuração não mudam: continuam mostrando só que há um segredo gravado.
- Se a chave não puder ser gerada, o sistema continua funcionando e grava os segredos como antes, sem cifrar.

### Erro inesperado: a tela recebe uma referência, e não o texto do servidor

**Como era.** Quando o servidor falhava de um jeito não previsto, a tela mostrava o texto do próprio erro: a mensagem do SQL Server, em inglês, com nomes de tabelas e de regras internas.

**Como fica.** A tela mostra:

> Erro inesperado no servidor. O administrador encontra os detalhes em Administração › Erros (referência K7Q2M9).

O texto completo continua em **Administração › Erros**, e a referência aparece no contexto do registro: quem recebe a queixa procura por ela.

Quatro situações que a pessoa provoca usando o sistema ganharam frase própria, em português:

| Situação | O que a tela diz |
|---|---|
| Excluir um cadastro que está em uso | "Não é possível excluir: este registro está em uso em outros cadastros ou em conexos. Nada foi alterado." |
| Gravar algo que repete uma chave única | "Já existe um registro com esses dados. Nada foi gravado." |
| A operação passou do tempo máximo | "A operação passou do tempo máximo e foi interrompida. Tente de novo; se voltar a acontecer, avise o administrador do sistema." |
| O banco interrompeu a operação por disputa com outra | "O banco de dados estava ocupado com outra operação e esta foi interrompida. Tente de novo." |

O que não muda:

- as recusas normais do sistema (sem permissão, sessão vencida, validação de campo, importação em andamento) continuam com o texto de sempre;
- a falha do **login pela conta da empresa** continua mostrando o texto do provedor (os códigos `AADSTS...`), porque é por ele que o administrador descobre o que corrigir;
- as mensagens gravadas das cargas e da conferência, que são diagnóstico para quem administra, continuam completas.

### O que já estava feito

A auditoria também pedia os cabeçalhos de segurança do navegador (política de conteúdo e HSTS). Eles já são enviados pelo servidor desde versões anteriores, e nada mudou neles.

---

## Antes de voltar de versão ou restaurar o banco

A chave `SG_CHAVE_SEGREDOS` e os segredos cifrados andam juntos.

| Situação | O que acontece | O que fazer |
|---|---|---|
| Restaurar o banco **no mesmo servidor** | Nada: o `.env` continua lá. | — |
| Restaurar o banco **em outro servidor** | O sistema sobe, mas o login pela conta da empresa e o envio de e-mail ficam como "não configurados", e Administração › Erros mostra um alerta. | Copiar a linha `SG_CHAVE_SEGREDOS` do `.env` de origem, ou informar os dois segredos de novo em Administração › Configurações. |
| **Voltar para a 1.4.22** ou anterior depois desta atualização | A versão antiga não sabe ler os segredos cifrados: o login pela conta da empresa e o e-mail falham. As sessões abertas deixam de valer e as pessoas entram de novo. | Entrar com o `admin` e informar os dois segredos de novo em Administração › Configurações. |
| Apagar ou alterar a linha `SG_CHAVE_SEGREDOS` | Igual a restaurar em outro servidor. | Não alterar. Se aconteceu, informar os segredos de novo. |

O `.env` do servidor passa a fazer parte do que precisa ser guardado junto com o backup do banco.

---

## O que acontece com os dados na atualização

- A migração 051 troca, na tabela de sessões, cada código pelo hash dele. Nenhuma outra tabela é tocada.
- O instalador faz o backup do banco antes de aplicar a migração.
- O `.env` é mantido, e ganha a linha `SG_CHAVE_SEGREDOS`, com uma chave gerada na hora.
- Na primeira subida do serviço, o segredo do SSO e a senha do e-mail gravados no banco passam a ficar cifrados.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.23.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.23".
6. Guarde uma cópia do `.env` do servidor num lugar seguro, junto de onde ficam os backups do banco.

Se a instalação atual for de uma versão anterior à 1.4.22, valem também as orientações das notas das versões intermediárias. As migrações delas rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.23".
- [ ] Quem estava com o sistema aberto continua dentro depois de recarregar a página (Ctrl+F5).
- [ ] O `.env` da instalação tem a linha `SG_CHAVE_SEGREDOS=` seguida de 64 caracteres.
- [ ] O `logs\instalacao-banco.log` registra "chave dos segredos gerada" e a migração 051.
- [ ] Se a empresa usa o login pela conta Microsoft: sair e entrar por ele.
- [ ] Se a empresa usa o envio de e-mail: cadastrar um usuário de teste e conferir que o e-mail de boas-vindas chega.
- [ ] Administração › Erros não mostra alerta de origem "Segredos".

---

## Verificação feita antes da entrega

- **Sessões.** Um teste novo (`scripts/verificar-sessoes-em-hash.ts`) grava uma sessão como as de antes da atualização, aplica a migração 051 e confere que o hash calculado pelo SQL Server é o mesmo que o sistema calcula, que a sessão continua valendo, que o hash sozinho não serve para entrar e que aplicar a migração de novo não muda nada. As verificações de login, de autorização e de permissões foram aprovadas.
- **Segredos.** No servidor de produção montado no ambiente de desenvolvimento, com um banco de ensaio: os dois segredos em texto puro foram cifrados na subida; com a chave certa o sistema os leu de volta; com outra chave, ou sem chave, o valor ficou vazio e o alerta foi gravado em Administração › Erros.
- **Chave.** O script de banco do instalador, executado no arranjo de uma instalação (com o `.env` ao lado), gerou a chave na primeira execução e a manteve na segunda.
- **Mensagens de erro.** Um teste novo (`scripts/verificar-mensagens-de-erro-e2e.ts`): excluir uma função em uso devolve a frase própria; um erro inesperado devolve a frase genérica com a referência, e o registro guarda a mesma referência, a mensagem original e quem estava usando; uma entrada inválida continua com o texto dela.
- As verificações de telas, da Administração e das rotas de erro foram aprovadas.
- Os testes automatizados foram aprovados (214).
- **Não foi exercitado:** o login pela conta Microsoft e o envio de e-mail de verdade, por falta de um provedor e de um servidor de e-mail no ambiente de desenvolvimento. O que foi testado é a leitura e a gravação dos segredos que eles usam.
- **Não foi exercitado:** o instalador completo, com o assistente e o serviço do Windows. A geração da chave foi testada pelo script que o instalador chama.
- A atualização não foi exercitada num servidor real.
