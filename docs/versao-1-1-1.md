# Versão 1.1.1

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.1 |
| Data | 25 de setembro de 2026 |
| Substitui | 1.1.0 |
| Instalador | sgconexos-setup-1.1.1.exe |
| Migração de banco | 017 — sim, há migração nesta versão |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão não corrige defeito: são três melhorias que estavam na fila.

---

## O que mudou

### 1. Uma permissão própria para salvar visões

**O problema.** Guardar um arranjo de colunas exigia a permissão "Gerenciar colunas". Quem não a tinha conseguia ajustar a tela — porque isso é dele — mas não tinha onde guardar: o ajuste valia só naquela sessão e sumia ao trocar de visão.

**Por que não bastava liberar para todos.** Toda visão vale para todos os usuários. Liberar sem critério significaria cada pessoa publicando visões na lista da equipe inteira. Quem decide isso é quem administra — e, para decidir, precisa de uma caixinha separada.

**O que mudou.** Existe agora a permissão **"Salvar visões"**, em Administração → Perfis, separada de "Gerenciar colunas". O motivo da separação é que as duas tinham riscos bem diferentes: guardar um arranjo de colunas é rotina; **renomear** uma coluna muda o rótulo na tela de todo mundo, para sempre.

**Ninguém perde acesso.** Todo perfil que já tinha "Gerenciar colunas" recebe a permissão nova na atualização. A separação só vale para o que for concedido daqui em diante — ou seja, a partir de agora o administrador pode dar uma sem a outra.

### 2. Os totalizadores passam a fazer parte da visão

**O problema.** A escolha de somar, tirar média ou contar no rodapé ficava guardada por usuário. Quem aplicasse uma visão montada por um colega via as colunas certas e o rodapé errado. E "Descartar alterações" não devolvia o rodapé ao que estava salvo.

**O que mudou.** O totalizador acompanha a visão. Quem monta "Conferência do mês" escolhe somar o valor porque é disso que a conferência trata — e quem aplicar a visão vê o mesmo rodapé.

**A densidade continua sendo sua.** Linha compacta ou folgada é conforto de quem olha, como tamanho de fonte. Se fosse para a visão, a escolha de uma pessoa apertaria a tela das outras. Por isso ela ficou de fora — e, consequentemente, "Descartar alterações" também não mexe nela.

Os totalizadores que cada usuário já tinha são preservados: entram na visão dele na primeira abertura.

### 3. Planilha: agora dá para classificar no Excel

**O problema.** As planilhas exportadas pela 1.1.0 já saíam com filtro, mas com a **classificação bloqueada**. Não era capricho: a segunda linha da planilha, oculta, guarda os identificadores das colunas, e o Excel a tratava como primeira linha de dados. Classificar a arrastaria para o meio dos registros, e o arquivo deixaria de ser importável.

**O que mudou.** Os identificadores subiram para a primeira linha, que fica oculta e **fora do alcance do filtro**. Com a linha frágil protegida, a classificação foi liberada.

**Ressalva.** O Excel só classifica uma área em que todas as células estejam desbloqueadas. Nas colunas calculadas, que são protegidas, ele ainda vai recusar. O bloqueio deixou de ser do sistema; a recusa que sobrar é do próprio Excel.

**As planilhas antigas continuam sendo aceitas.** Este é o ponto que mais exigiu cuidado: qualquer arquivo exportado por versões anteriores está no formato antigo. O sistema agora **procura** os identificadores nas duas primeiras linhas, em vez de exigir que estejam numa delas. Nenhuma planilha guardada deixa de funcionar.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.1.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.0.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente. São três cliques.
5. O instalador para o serviço, faz backup do banco de dados, aplica a migração 017, substitui os arquivos e sobe o serviço novamente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.1".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

---

## O que conferir depois de atualizar

**Planilha (o item que não pôde ser testado aqui)**

- [ ] Exportar "Dados atuais", abrir no Excel e conferir que **Classificar** funciona numa coluna comum.
- [ ] Conferir que uma planilha exportada pela versão anterior, se você tiver alguma guardada, ainda é aceita na importação.

**Permissão**

- [ ] Abrir Administração → Perfis e conferir que "Salvar visões" aparece, ligada nos perfis que já tinham "Gerenciar colunas".
- [ ] Opcional: criar um perfil sem ela e conferir que a pessoa é avisada de que o ajuste é temporário, em vez de procurar um botão que não existe.

**Totalizadores**

- [ ] Numa visão sua, mudar um totalizador, salvar, e conferir com outro usuário que ele vê o mesmo rodapé.

---

## Detalhes técnicos

**Migração de banco 017.** Acrescenta a permissão "Salvar visões" a todo perfil que já tem "Gerenciar colunas". Não remove nada.

**Os totalizadores não exigiram migração.** A configuração da visão é um documento livre, e o campo novo simplesmente passou a fazer parte dele. Visões criadas antes desta versão abrem normalmente, com os totalizadores padrão de cada coluna.

**Formato da planilha.** Só as duas primeiras linhas trocaram de posição. Os dados continuam começando na terceira linha, e as colunas continuam as mesmas.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| Gerenciador de colunas, visões e permissões, pela tela | 37 conferências aprovadas, no build de produção |
| Estrutura e proteção da planilha exportada | 30 conferências aprovadas |
| Reimportação, incluindo planilha do formato antigo | 23 conferências aprovadas |
| Trava de importação simultânea | 11 conferências aprovadas |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, checagem de tipos, análise estática e compilação de produção.

**Desta vez houve também teste manual em navegador**, o que não havia acontecido nas versões anteriores. Foram exercitados à mão: arrastar colunas para reordenar, tirar uma coluna e trazê-la de volta ao mesmo lugar, a busca entre as colunas, a troca de totalizador com posterior descarte, e a tela de permissões. O único item que permanece sem teste manual é a planilha aberta no Excel — que a lista de conferência acima prioriza.
