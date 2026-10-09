# Versão 1.1.11

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.11 |
| Data | 9 de outubro de 2026 |
| Substitui | 1.1.10 |
| Instalador | sgconexos-setup-1.1.11.exe |
| Migração de banco | Sim: 025, leve (o registro de conexos excluídos passa a guardar a linha inteira, para o Desfazer). O instalador faz backup do banco antes. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz quatro melhorias na grade de Conexos: colar linhas copiadas como conexos novos, desfazer exclusões e inclusões com o Ctrl+Z, o Ctrl+Z voltando a funcionar no CPF e em outros campos de cadastro, e o filtro de texto abrindo já com a lista completa de valores.

---

## O que mudou

### Colar linhas copiadas como conexos novos

**Antes.** Para colar uma linha copiada, era preciso selecionar uma linha de destino, e a colagem escrevia por cima dela.

**Agora.**

- Clique no número da linha (Shift+clique para várias) e use Ctrl+C. Aparece, no rodapé da tela, a barra "1 linha copiada", com o botão **Colar como novas**.
- **Ctrl+Shift+V** (ou o botão da barra, ou o botão direito › "Inserir linhas copiadas") cria conexos **novos**, cópias completas das linhas copiadas, inclusive dos campos de colunas que não estão à vista.
- As linhas novas aparecem logo abaixo da última linha copiada, destacadas em verde, já com o ID definitivo (o último ID + 1). Ao trocar de página, de filtro ou de ordenação, elas passam para a posição normal da lista.
- O Ctrl+V comum continua como antes: cola por cima das células selecionadas.
- No máximo 500 linhas por vez. Para quantidades maiores, use a importação da planilha.

### Ctrl+Z desfaz exclusões e inclusões

**Antes.** O Ctrl+Z desfazia só o preenchimento de células. Excluir conexos era definitivo.

**Agora.**

- **Exclusão:** depois de excluir, o aviso oferece "Desfazer", e o Ctrl+Z traz os conexos de volta com o **mesmo ID** e todos os campos. As linhas restauradas ficam em âmbar por alguns segundos. A cópia fica guardada no servidor: o desfazer funciona mesmo depois de recarregar a página.
- **Inclusão:** o Ctrl+Z apaga os conexos criados pelo "Colar como novas" e o número **volta a ficar livre**: o próximo conexo incluído reaproveita o ID, como se a inclusão não tivesse acontecido. O Ctrl+Y (refazer) recria as linhas.
- **Se outra pessoa alterou** um conexo que você incluiu, o sistema pergunta antes de desfazer: Manter, Desfazer só os não alterados, ou Desfazer todos.
- **Botões na barra da grade:** Desfazer e Refazer. A seta ao lado do Desfazer mostra o histórico ("Exclusão de 3 conexos", "Valor bruto em 41182"…). Clicar num item desfaz ele e tudo o que veio depois.
- As exclusões, restaurações e inclusões desfeitas aparecem na aba Auditoria.

**Mudança de comportamento:** excluir um conexo não remove mais, do cadastro do produto, o item de elenco que ficava sem conexo. Essa remoção dependia de o cadastro de produtos estar carregado na aba e quase nunca acontecia pela tela de Conexos; além disso, impediria que o conexo restaurado voltasse inteiro.

### Ctrl+Z no CPF e em outros campos de cadastro

**O problema.** Ao digitar um CPF sem pontos (12345678909), o sistema o grava formatado (123.456.789-09). O Ctrl+Z conferia a célula contra o que tinha sido digitado, achava que outra pessoa havia alterado o valor e não desfazia, mostrando o aviso "alteradas depois por outra pessoa".

**O que mudou.** O Ctrl+Z passa a conferir contra o valor que o sistema de fato gravou. Vale para todos os campos de cadastro da pessoa (participante e contratada) que o sistema ajusta ao gravar: CPF, CNPJ, telefones (celular e fixo), Participante falecido ("s" vira "Sim") e os campos em que os espaços das pontas são retirados (Código SAP, Nº de identificação, e-mail).

### Filtro de texto abre com a lista completa

**Antes.** Em "Filtros de texto", a prévia mostrava "Digite para ver os valores…" até a pessoa começar a digitar.

**Agora.** A prévia já abre com todos os valores da coluna (até 1.000) e vai estreitando a cada letra digitada, com o trecho destacado. A grade continua mudando só no Aplicar.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.11.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.10 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz o backup do banco, substitui os arquivos, aplica a migração 025 e sobe o serviço novamente. A migração leva segundos.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.11".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, por poucos minutos.

Quem ainda estiver na 1.1.9 ou anterior recebe, nesta mesma atualização, as mudanças das versões intermediárias, descritas nas notas de cada uma.

---

## O que conferir depois de atualizar

- [ ] Copiar uma linha (clique no número + Ctrl+C), usar Ctrl+Shift+V e conferir que um conexo novo aparece logo abaixo, em verde.
- [ ] Dar Ctrl+Z e conferir que o conexo novo some.
- [ ] Excluir um conexo de teste, dar Ctrl+Z e conferir que ele volta com o mesmo ID.
- [ ] Editar o CPF de um participante digitando só os números, dar Ctrl+Z e conferir que o CPF anterior volta.
- [ ] Abrir o filtro de uma coluna de texto, ir em "Filtros de texto" e conferir que a lista de valores aparece antes de digitar.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Teste de navegador dos quatro itens (colar como novas, desfazer/refazer inclusão, excluir e restaurar, pergunta quando outra pessoa alterou, CPF, filtro de texto): 23 verificações | Aprovado |
| Exclusão e restauração no banco: o conexo volta idêntico, campo a campo (decimais, datas, campos de usuário) | Aprovado |
| Inclusão desfeita devolve o número; refazer com o número já usado pula a linha e avisa | Aprovado |
| Teste de navegador da grade em modo planilha das versões anteriores (copiar, colar e desfazer células): 22 verificações | Aprovado |
| Regras puras da grade, incluindo o valor gravado dos campos de pessoa | Aprovadas |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, checagem de tipos, lint dos arquivos alterados e compilação de produção.
