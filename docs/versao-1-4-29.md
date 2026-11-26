# Versão 1.4.29

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.29 |
| Data | 25 de novembro de 2026 |
| Substitui | 1.4.28 |
| Instalador | sgconexos-setup-1.4.29.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão responde a dois pontos levantados pelo analista do cliente: a **legibilidade do código-fonte** e **o que fica guardado no navegador**. Para o usuário, nada muda na tela.

---

## O que muda

### Nomes de variáveis que dizem o que guardam

**O problema.** O código-fonte tinha variáveis com nome de uma letra só, como `f`, `v` e `r`. Isso funciona, mas dificulta a leitura e a revisão por outra pessoa.

**Como fica.**

- Os **4.474** nomes de uma letra foram trocados por nomes descritivos, em 362 arquivos: o sistema, o instalador, o servidor de produção e os scripts de verificação. Por exemplo, `const r = falhas.get(ip)` passou a ser `const registro = falhas.get(ip)`, e `catch (e)` passou a ser `catch (erro)`.
- A troca foi feita pela ferramenta de renomear do próprio TypeScript, que muda cada uso da variável e nada além dele. Antes de cada troca, ela conferiu se o nome novo não se confundia com outro já existente no mesmo trecho.
- Uma **regra automática** passou a recusar, na verificação de cada versão, qualquer nome de uma letra. As exceções são as convenções universais: `i` e `j` como contador e `_` para o que se ignora. Assim o problema não volta.

**O que continua igual.** O JavaScript que chega ao navegador continua com nomes curtos. É o processo de geração da versão que os encurta, para o arquivo ficar menor e carregar mais rápido. Todo sistema web faz isso, e não tem relação com segurança: a proteção não depende de o código ser difícil de ler, e sim de o servidor conferir cada pedido.

### Nada de dados no disco do navegador

- **Respostas sem cópia no disco.** As páginas e as respostas que trazem dados (conexos, pessoas, contratos) passam a ir com a instrução para o navegador **não guardar cópia** (`Cache-Control: no-store`). Antes, ele podia guardá-las e só conferia se estavam atualizadas antes de usar. Imagens, estilos e o código da tela continuam guardados, como antes, para a tela abrir rápido.
- **Preferências apagadas ao sair.** O layout das colunas e as visões de cada usuário ficam no banco. O navegador guardava uma cópia local, só para a grade abrir mais rápido, e essa cópia passa a ser **apagada** ao sair do sistema ou quando a sessão expira. Na entrada seguinte, ela é lida de novo do banco.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (`.env`) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.29.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.29".
6. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.28, leia também as notas da 1.4.28: ela tem migração de banco, muda o login do SQL Server e a conta do serviço. Não é preciso instalar a 1.4.28 antes: esta a contém.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.29".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK** (troque o caminho se o sistema estiver em outra pasta):

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] A grade de Conexos abre, filtra, edita, importa e exporta como antes.
- [ ] No navegador, **F12 › Rede**: clique numa requisição de dados e confira, em "Cabeçalhos de resposta", `Cache-Control: no-store`.

---

## Verificação feita antes da entrega

- **Sem mudança de comportamento:** tipos, padrão de código (agora com a regra de nomes) e os **234** testes automatizados aprovados, além das verificações de autorização, variáveis de ambiente, versão e pacote da tela.
- **Ataques simulados:** as mesmas **27** verificações da 1.4.28, feitas contra o sistema compilado com três tipos de usuário, continuaram todas barradas pelo servidor.
- **Telas, com o navegador de verdade:**
  - todas as telas abrem;
  - abas de trabalho;
  - login, inclusive com o login pela conta da empresa ligado;
  - na grade de Conexos: navegação com as setas, colar valores, colunas criadas pelo usuário e exportação grande no servidor;
  - autorização: permissões revogadas derrubam o acesso na hora.
- **Cabeçalho de cache:** conferido no sistema compilado (`Cache-Control: no-store` na tela de login).
- **Não verificado:** a atualização num servidor real. Ela deve ser feita primeiro na homologação.
