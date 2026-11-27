# Versão 1.4.32

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.32 |
| Data | 27 de novembro de 2026 |
| Substitui | 1.4.31 |
| Instalador | sgconexos-setup-1.4.32.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz as correções de uma **varredura de segurança** feita em 27/11/2026 com as ferramentas que um especialista usa primeiro: o scanner OWASP ZAP (com login), a análise de código Semgrep, a busca de segredos Gitleaks e a revisão das atualizações de segurança dos componentes. O scanner não encontrou nenhuma falha. Os pontos abaixo vieram dos alertas dele e da conferência manual de cada um.

O relatório completo está em **varredura-seguranca-2026-11-27.pdf**, publicado junto com esta versão, com o checklist do servidor para a equipe de infraestrutura.

---

## O que muda

### Node.js atualizado

O instalador passa a levar o **Node.js v24.22.3**, a versão de segurança mais recente da linha 24 (10/11/2026). A 1.4.31 levava a v24.15.0. Desde ela, o Node.js publicou quatro atualizações de segurança, com falhas de gravidade alta em HTTP/2, na verificação de certificados TLS e na descompressão de dados. O instalador confere o SHA-256 oficial do arquivo antes de usá-lo.

### Scripts só com autorização do servidor

A política de segurança de conteúdo (CSP) deixava rodar qualquer script escrito dentro da página. Agora cada página sai com um código aleatório (nonce), e o navegador só roda os scripts que o servidor marcou com ele. Se algum dia um dado mal escapado chegar à tela, um script injetado não roda.

Para o usuário, nada muda: todas as telas foram abertas e conferidas sem nenhum bloqueio.

### Entrada do servidor

- **Endereço de função sem identificador** (`/_serverFn/`) responde "não encontrado". Antes, ele gerava um erro e gravava uma linha em Administração › Erros, sem precisar de login.
- **Métodos HTTP que o sistema não usa** (TRACE, PUT, DELETE e outros) são recusados na hora com o código 405. Antes, um TRACE deixava a conexão presa até o cliente desistir.
- **Chamada com conteúdo ilegível** responde 400 (requisição inválida) e grava uma linha curta no log do serviço. Antes, respondia 500 e gravava cerca de 30 linhas a cada chamada.
- **Cabeçalho `Cross-Origin-Resource-Policy`:** outros sites não podem carregar os arquivos do sistema.

---

## O que acontece com os dados na atualização

- Não há migração de banco. Nenhum dado existente é alterado.
- A configuração da instalação (`.env`) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.32.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.32".
6. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.28, leia também as notas da 1.4.28. Não é preciso instalar as versões intermediárias: esta contém todas.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.32".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK**:

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] O sistema abre, faz login e mostra o tema (claro ou escuro) escolhido.
- [ ] A grade de Conexos abre, filtra, edita, importa e exporta como antes.
- [ ] Uma Conferência com o SharePoint roda até o fim.
- [ ] Se possível, abra a tela com F12 › Console: não deve aparecer nenhuma mensagem de "Content Security Policy".

---

## Limitações conhecidas

- **Estilos inline:** a política de segurança continua permitindo estilos escritos dentro da página, que as bibliotecas de tela usam. O risco de estilo é muito menor que o de script, e o scanner não o aponta.
- **HTTPS e HSTS** dependem do nginx da homologação e da produção. O sistema envia o HSTS quando o nginx informa que a conexão veio por HTTPS. O checklist do relatório da varredura lista o que conferir.
- **A varredura foi local.** Ela não testou o servidor da homologação, o nginx nem a rede, e não substitui um teste manual por especialista.

---

## Verificação feita antes da entrega

- **Testes automatizados:** tipos, padrão de código e os **436** testes automatizados aprovados, além das verificações de autorização (147 funções do servidor), variáveis de ambiente e pacote da tela.
- **Entrada do servidor** (`scripts/verificar-borda-servidor-e2e.ts`, com o sistema compilado): os 11 casos aprovados, inclusive a CSP com nonce em todos os scripts da página, as telas principais sem nenhum bloqueio no navegador, os métodos recusados com 405 e o `/_serverFn/` sem gravar erro.
- **Telas, com o navegador de verdade:** login, autorização, permissões online, telas, abas, exportação no servidor, Conferência com o SharePoint, troca de participante, erros de rotas, grade e mensagens de erro.
- **Não verificado:** a atualização num servidor real. Ela deve ser feita primeiro na homologação.
