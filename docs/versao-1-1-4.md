# Versão 1.1.4

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.1.4 |
| Data | 25 de setembro de 2026 |
| Substitui | 1.1.3 |
| Instalador | sgconexos-setup-1.1.4.exe |
| Migração de banco | Não há migração nesta versão |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige um defeito dos avisos, visto logo depois da 1.1.3.

---

## O que mudou

### O X do aviso funciona com uma janela aberta

**O problema.** Ao importar uma planilha com linhas cujo ID ainda não existe, aparece o aviso "N linha(s) trazem ID que ainda não existe: serão INCLUÍDAS com esse mesmo ID". Clicar no X desse aviso não o fechava. Os outros avisos fechavam normalmente.

**A causa.** Esse aviso é o único que aparece junto com a janela de conferência da importação. Enquanto uma janela está aberta, ela bloqueia os cliques em tudo o que está fora dela, e isso incluía os avisos. O X aparecia, mas o clique não chegava a ele.

**O que mudou.**

- Os avisos passam a aceitar clique mesmo com uma janela aberta.
- Fechar um aviso não fecha a janela que está embaixo dele. Isso vale também para as janelas que fecham ao clicar fora delas, como a de Gerenciar colunas.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.1.4.exe para o servidor.
2. Confirme que a versão instalada é a 1.1.3 (ou anterior).
3. Confirme que ninguém está com uma importação em conferência.
4. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Siga o assistente. São três cliques.
6. O instalador para o serviço, faz backup do banco de dados, substitui os arquivos e sobe o serviço novamente.
7. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.1.4".

Quem ainda estiver na 1.1.2 ou anterior recebe, nesta mesma atualização, as mudanças da 1.1.3, descritas nas notas daquela versão.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca.

---

## O que conferir depois de atualizar

- [ ] Importar uma planilha com linhas cujo ID ainda não existe. Com a conferência aberta, clicar no X do aviso "trazem ID que ainda não existe": o aviso deve fechar e a conferência deve continuar aberta.
- [ ] Abrir Gerenciar colunas enquanto houver um aviso na tela e fechar o aviso pelo X: a janela deve continuar aberta.

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| O caso do cliente, com clique real do mouse no X, com e sem a correção | Sem a correção o aviso não fecha; com ela fecha, e a conferência continua aberta |
| Fechar um aviso com Gerenciar colunas aberto | O aviso fecha e a janela continua aberta |
| Bateria de testes de tela: colunas, login, telas, permissões ao vivo, colar, autorização, administração, concorrência e presença | 185 conferências aprovadas em 9 roteiros |

Também foram executados: conferência de versão, variáveis de ambiente, cadastros básicos, superfícies fixas, checagem de tipos, análise estática e compilação de produção. O roteiro da grade não rodou, porque a base de testes está sem conexos.
