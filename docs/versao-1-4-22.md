# Versão 1.4.22

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.22 |
| Data | 17 de novembro de 2026 |
| Substitui | 1.4.21 |
| Instalador | sgconexos-setup-1.4.22.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão trata de operação do servidor e de organização interna, itens da auditoria de 10 de novembro. Para quem usa o sistema, as telas e os cálculos continuam iguais.

---

## O que muda

### Os arquivos de log antigos passam a ser apagados

**Como era.** O sistema grava um arquivo de log por dia na pasta `logs` da instalação, e a rotina de backup grava um por mês. Nenhum era apagado: a pasta só crescia.

**Como fica.** Ao iniciar, e depois uma vez por dia, o sistema apaga os arquivos de log com mais de **90 dias**.

- Valem os arquivos com data no nome: `sgconexos-AAAA-MM-DD.log` e `backup-AAAA-MM.log`.
- **Não são apagados** o log da instalação (`instalacao-banco.log`), o da redefinição de senha e os do serviço do Windows (`servico-out.log` e `servico-err.log`).
- O prazo fica em `SG_LOG_DIAS`, no `.env`. A atualização acrescenta a linha com o valor 90. Com `SG_LOG_DIAS=0`, nada é apagado.

**Se a empresa precisa guardar os logs por mais tempo**, aumente `SG_LOG_DIAS` logo depois de atualizar, ou copie a pasta `logs` antes. Na primeira subida do serviço depois da atualização, os arquivos com mais de 90 dias já saem.

### Atualizações de banco aplicadas por inteiro, ou não aplicadas

**Como era.** Cada atualização de banco (migração) é uma sequência de comandos. Se um deles falhasse no meio, os anteriores já tinham sido gravados: o banco ficava com meia atualização, e a tentativa seguinte começava de um estado que ninguém previu.

**Como fica.** Cada migração roda dentro de uma transação. Se qualquer comando falhar, tudo o que ela fez é desfeito, o banco volta a ser o de antes e o instalador avisa que a migração "foi desfeita por inteiro". A tentativa seguinte recomeça do mesmo ponto.

A exceção é a migração que usa um comando que o SQL Server não aceita dentro de transação (hoje, só a 028). Ela é marcada no próprio arquivo e roda como antes.

### Aviso quando o banco é mais novo que o sistema

Isso acontece quando o instalador volta à versão anterior depois de uma atualização que já tinha alterado o banco, ou quando se restaura aqui o backup de um ambiente mais novo. O sistema continua funcionando, mas pode pedir ao banco algo que mudou de forma.

Agora a situação fica escrita em dois lugares:

- no log da instalação (`logs\instalacao-banco.log`), com a lista das atualizações que o instalador não conhece;
- em **Administração › Erros**, como alerta: "O banco de dados está numa versão mais nova que o sistema instalado". No máximo um por dia.

A providência é instalar a versão do sistema que corresponde ao banco.

### Nos bastidores

- **Falhas menores no log com contexto.** Avisos que o servidor escrevia como texto solto (um aviso de tela que não foi publicado, uma limpeza que ficou para depois) passam a sair no mesmo formato dos demais registros, com nível, nome do evento e contexto.
- **Biblioteca sem uso removida** (`@tanstack/react-query`). Nenhuma tela a usava.
- **PDFs fora do repositório de código.** As notas de versão e o documento de instalação em PDF continuam publicados na página de cada versão.
- **Verificações de tela** passam a usar o navegador Edge instalado na máquina, em todos os roteiros.
- **Descrição de `SG_BACKUP_DIAS` corrigida** nos modelos de `.env`: ela dizia que os backups de antes das atualizações nunca saíam, o que mudou na 1.4.21.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- O `.env` é mantido, e ganha a linha `SG_LOG_DIAS=90`.
- Na primeira subida do serviço, os arquivos de log diários com mais de 90 dias são apagados.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.22.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Se a empresa precisa guardar logs com mais de 90 dias, copie a pasta `logs` da instalação para outro lugar.
4. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.22".

Se a instalação atual for de uma versão anterior à 1.4.21, valem também as orientações das notas das versões intermediárias. As migrações delas rodam nesta atualização, agora cada uma na sua transação.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.22".
- [ ] O `.env` da instalação tem a linha `SG_LOG_DIAS=90`.
- [ ] A pasta `logs` não tem mais arquivos `sgconexos-AAAA-MM-DD.log` com mais de 90 dias, e o `instalacao-banco.log` continua lá.
- [ ] As telas abrem normalmente: Início, Conexos e Administração.
- [ ] Administração › Erros não mostra o alerta "O banco de dados está numa versão mais nova que o sistema instalado".

---

## Verificação feita antes da entrega

- **Logs.** No servidor de produção montado no ambiente de desenvolvimento, com arquivos de teste datados de 2020: os diários do sistema e o do backup foram apagados; o da instalação, o do serviço, um arquivo de outro nome e um arquivo recente ficaram.
- **Migrações em transação.** As 50 migrações foram aplicadas num banco novo pelos dois caminhos de aplicação. Uma migração de teste que cria uma tabela, grava uma linha e falha no terceiro comando foi desfeita por inteiro, pelo aplicador do desenvolvimento e pelo do instalador: a tabela não ficou e a migração não foi registrada. A mesma migração, corrigida, foi aplicada em seguida.
- **Banco mais novo.** Com uma migração registrada no banco e ausente do pacote, o instalador escreveu o aviso e o sistema gravou um alerta em Administração › Erros, uma única vez em duas subidas seguidas.
- **Telas.** As verificações de telas, de login e da grade de Conexos foram aprovadas no ambiente de desenvolvimento depois da remoção da biblioteca.
- Os testes automatizados foram aprovados (205).
- A rotação dos logs do serviço do Windows (`servico-out.log` e `servico-err.log`) não foi tratada: eles continuam crescendo.
- A atualização não foi exercitada num servidor real.
