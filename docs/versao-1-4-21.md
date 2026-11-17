# Versão 1.4.21

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.21 |
| Data | 17 de novembro de 2026 |
| Substitui | 1.4.20 |
| Instalador | sgconexos-setup-1.4.21.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta é uma versão de segurança. Ela fecha duas falhas apontadas na auditoria de 10 de novembro e **pede uma providência depois de instalada: trocar a senha do login do banco** (ver "Depois de atualizar: trocar a senha do banco").

---

## O que muda

### O servidor só entrega arquivos da pasta pública

**O problema.** O servidor do sistema entrega ao navegador os arquivos da tela (imagens, ícones, scripts), que ficam numa pasta própria. O endereço pedido não era conferido: um endereço montado com `..` saía dessa pasta e chegava à pasta da instalação. Assim era possível baixar, sem entrar no sistema, o arquivo de configuração `.env`, que guarda o servidor, o usuário e a **senha do banco de dados**.

**A correção.** O servidor agora resolve o endereço e recusa tudo o que cair fora da pasta pública. O pedido recusado recebe "página não encontrada".

Quem usa o sistema não nota diferença: as telas, as imagens e os downloads continuam iguais.

### A troca da senha inicial passa a ser exigida pelo servidor

**O problema.** Um usuário novo, ou com a senha redefinida, entra com uma senha inicial e é levado à tela de troca. Só a tela fazia essa exigência. Quem conhecesse a senha inicial podia chamar as operações do sistema diretamente, sem passar pela tela e sem trocar a senha.

**A correção.** Enquanto a senha inicial não for trocada, o servidor recusa todas as operações, com a mensagem "Troque a senha inicial antes de usar o sistema." Ficam liberadas apenas a própria troca de senha e a saída do sistema.

Para quem usa o sistema pela tela, nada muda: o caminho continua sendo entrar, trocar a senha e seguir.

### Ferramenta de desenvolvimento atualizada

Uma ferramenta usada só na construção do sistema foi atualizada por causa de um alerta de segurança numa dependência dela (`minimatch`). Ela não faz parte do sistema instalado.

Um segundo alerta (`picomatch`) continua aberto: ainda não existe versão corrigida publicada. O defeito é de lentidão ao processar um padrão de busca de arquivos malicioso, e o sistema não passa nada digitado pelo usuário a esse componente.

---

## Depois de atualizar: trocar a senha do banco

O arquivo `.env` pôde ser lido por qualquer pessoa com acesso de rede à porta do sistema enquanto a falha existiu. Não há como saber se isso aconteceu. Por isso a senha do banco deve ser considerada exposta.

1. No SQL Server, troque a senha do login usado pelo sistema (o que está em `SQLSERVER_USER` no `.env`).
2. Na pasta da instalação, edite o `.env` e ponha a senha nova em `SQLSERVER_PASSWORD`.
3. Reinicie o serviço **SGConexos**.
4. Entre no sistema e abra a tela de Conexos para confirmar que o banco responde.

Faça isso **depois** de instalar a 1.4.21. Antes, a senha nova ficaria exposta do mesmo jeito.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.21.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.21".
6. Troque a senha do banco, como descrito acima.

Se a instalação atual for de uma versão anterior à 1.4.20, valem também as orientações das notas das versões intermediárias. As migrações delas rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.21".
- [ ] No navegador, o endereço do sistema seguido de `/health` responde com a versão 1.4.21.
- [ ] As telas abrem com as imagens e o logotipo, como antes.
- [ ] No servidor, o comando `curl --path-as-is http://localhost:3000/../../.env` devolve a página de "não encontrada", e não o conteúdo do arquivo. Ajuste a porta se a instalação usar outra.
- [ ] A senha do banco foi trocada e o sistema voltou a abrir a tela de Conexos.

---

## Verificação feita antes da entrega

- No servidor de produção montado no ambiente de desenvolvimento, o pedido de `/../../.env` devolvia o arquivo antes da correção e passou a devolver "não encontrada" depois. Foram testadas seis variações do endereço, entre elas com barra invertida e com os caracteres codificados. As imagens, o ícone, os scripts, a tela de login e o `/health` continuaram respondendo.
- Com um usuário de teste de senha inicial: a tela de troca abre e fica parada; uma operação chamada diretamente e o download de planilha são recusados; depois da troca pela tela, os dois passam a responder.
- Os testes automatizados foram aprovados.
- A atualização não foi exercitada num servidor real.
