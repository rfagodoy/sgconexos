# Versão 1.4.36

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.36 |
| Data | 4 de dezembro de 2026 |
| Substitui | 1.4.35 |
| Instalador | sgconexos-setup-1.4.36.exe |
| Migração de banco | Sim (055 a 059). Aplicada sozinha na primeira subida do serviço. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão faz o sistema funcionar com **dois servidores atrás do NetScaler usando o mesmo banco**, que é como a produção roda. A 1.4.35 supunha um processo só. A falha do login com a conta da empresa, em 03/12 (cada servidor tinha uma `SG_CHAVE_SEGREDOS` diferente), mostrou o problema, e havia um pior: um servidor podia desfazer a importação que o outro estava rodando. Os cálculos e as regras de negócio são os mesmos da 1.4.35.

---

## O que muda

### Tarefas longas têm dono

**Como era.** Importação, desfazer, cancelamento, conferência, carga corrigida, zerar carga e exportação não registravam qual servidor as executava. Um servidor não sabia se o trabalho que via em andamento estava vivo no outro ou tinha ficado para trás, e podia retomá-lo ou desfazê-lo por cima.

**Como fica.** Cada tarefa registra no banco o servidor que a executa e renova esse registro enquanto trabalha.

- Se a máquina inteira cair, outro servidor assume a tarefa depois de **até 35 minutos**.
- Se só o serviço for reiniciado na mesma máquina, a tarefa é retomada **na hora**.
- A tolerância de 30 minutos para queda do banco continua a mesma.

### Rotinas que rodam uma vez só

Backup diário, recálculo, recuperações no início e migrações passam a ser feitos por **um** servidor de cada vez: o outro não repete nem atropela. A trava do backup **não espera**: a outra máquina termina na hora, com código 0. As migrações **esperam** até 10 minutos.

### Exportações e planilha da conferência ficam no banco

**Como era.** O arquivo da exportação e a planilha enviada para a conferência ficavam na memória ou na pasta do servidor que os recebeu. Se o pedido seguinte caísse no outro servidor, o arquivo "não existia".

**Como fica.** Os dois ficam guardados no banco e qualquer servidor entrega o arquivo.

- A exportação fica disponível por **2 horas**. Cada pessoa mantém no máximo **2 prontas** (as mais antigas são apagadas), e só **uma geração** roda por vez nos dois servidores: as demais ficam "na fila".
- A planilha de uma conferência parada na escolha de colunas **expira 24 horas depois de a conferência ser criada**.

### Presença e avisos em tempo real entre os servidores

Quem está editando e os avisos em tempo real passam pelo banco, e os usuários de um servidor veem os do outro.

### Limite de login por endereço

O limite de tentativas erradas por endereço passa a ficar no banco e vale para os dois servidores. O endereço real do usuário vem de `X-Forwarded-For`, lido só quando a conexão vem de um IP listado em `SG_PROXIES_CONFIAVEIS` (veja a seção seguinte).

### Sessão pelo relógio do banco

A validade da sessão usa o relógio do banco, não o de cada máquina. Uma diferença de horário entre os servidores não derruba nem estende sessões.

### Administração › Erros mostra o servidor

A tela de Erros tem a coluna **Servidor**, com o nome da instância que registrou cada linha.

### Instalador aceita a chave de segredos de outra instalação

No segundo servidor, o instalador pede (campo opcional) o valor de `SG_CHAVE_SEGREDOS` do primeiro. Numa instalação única, deixe em branco.

---

## Mudanças também com um servidor só

- **Limite de login por IP agora é por IP de verdade.** Desde a 1.4.28 ele era um único balde para todos: 20 senhas erradas de qualquer pessoa bloqueavam o login de todo mundo por 15 minutos.
- **Backup agendado: no máximo um por dia.** A tarefa agendada roda com `--agendado`. O **Executar** da tarefa no Agendador **não** faz um segundo backup no dia. O comando manual da seção 6.1 do guia de instalação **sempre** faz um backup novo.
- **Nome do arquivo de backup ganha os segundos** (`_HHMMSS`).
- **Conferências paradas na escolha de colunas pela 1.4.35** terminam como **ERRO** quando alguém responde a escolha de colunas ou na limpeza das 24 horas: envie a planilha de novo.
- **Exportação interrompida por um servidor que caiu termina como ERRO** (exporte de novo). Ela não volta para a fila.
- **Download de planilhas deixa de ser comprimido (gzip):** o xlsx já é comprimido, e comprimir de novo só gastava processador.
- **Administração › Erros** tem a coluna Servidor.
- **`scripts/importar-planilha.ts` (linha de comando) não deve ser usado enquanto dois servidores estiverem ativos.**

---

## Dois servidores: o que o administrador faz no PRD

O passo a passo está no **Anexo F** do guia de instalação (`docs/instalacao-producao.md`).

- [ ] **Chave de segredos.** Copie `SG_CHAVE_SEGREDOS` do `.env` da máquina 1 para o da máquina 2. Depois, **digite de novo uma vez** o segredo do cliente do SSO e a senha do e-mail (Administração), porque o que foi gravado com a chave antiga não abre com a nova.
- [ ] **Nome da instância.** Se as máquinas tiverem o mesmo nome do Windows (ou houver dois serviços numa máquina), defina `SG_NOME_INSTANCIA` **diferente** no `.env` de cada uma.
- [ ] **`SG_PROXIES_CONFIAVEIS`** com o IP (ou os IPs) do NetScaler, nas **duas** máquinas, **haja ou não** nginx/IIS local na frente.
- [ ] **Equipe de rede confirma** que o NetScaler **acrescenta** o endereço do usuário ao `X-Forwarded-For` (não o troca nem usa um cabeçalho próprio).
- [ ] A linha `login.ip_parece_proxy` no log indica configuração errada, mas **a ausência dela não prova que está certo**: a confirmação da equipe de rede é a verificação de verdade.
- [ ] Ao instalar a máquina 2, responda **"Não"** à troca da senha do `sgconexos_app` (veja a introdução do Anexo F), ou a máquina 1 perde o acesso ao banco.
- [ ] Mantenha a tarefa **SGConexos\Backup diario** nas **duas** máquinas.
- [ ] Guarde uma cópia de `SG_CHAVE_SEGREDOS` junto com os backups do banco.
- [ ] `SG_PRAZO_DONO_MS` é só para testes: **nunca** defina em produção.
- [ ] **Ordem da atualização:** pare os **dois** serviços, atualize a máquina 1, atualize a máquina 2, e só então inicie os dois. Uma máquina na versão antiga com o banco já migrado pode gravar no formato velho.

---

## O que acontece com os dados na atualização

- As migrações 055 a 059 criam as tabelas de dono das tarefas, de arquivos de exportação e conferência, de presença e de limite de login, e ajustam o que já existe. Rodam sozinhas e em transação.
- Nenhum valor de conexo, rateio ou cálculo é alterado.
- Importação, desfazer ou conferência que estiverem em andamento na hora da troca devem ser terminadas antes.
- A configuração da instalação (`.env`) é mantida.

---

## Como atualizar

1. Copie sgconexos-setup-1.4.36.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação).
3. Com dois servidores, **pare os dois serviços** antes (veja a seção acima).
4. **Feche o console de Serviços do Windows** (`services.msc`), se estiver aberto.
5. Execute o instalador **como administrador** e escolha "Mais informações" e "Executar assim mesmo" no SmartScreen.
6. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
7. Confirme que o rodapé exibe "Versão 1.4.36".
8. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.35, leia também as notas das versões intermediárias: esta contém todas.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.36" nos dois servidores.
- [ ] O comando `verificar-instalacao.ps1` termina com **TUDO OK** em cada máquina.
- [ ] Login com a conta da empresa funciona, caindo em qualquer dos dois servidores.
- [ ] Em Administração › Erros, a coluna Servidor mostra o nome de cada máquina e não há `login.ip_parece_proxy`.
- [ ] Uma exportação pedida num servidor baixa normalmente, mesmo que o download caia no outro.
- [ ] Na manhã seguinte, só uma das duas máquinas fez o backup diário (o log `backup-AAAA-MM.log` da outra traz `backup.ja_feito_hoje` ou `backup.em_andamento`, sem erro em Administração › Erros).

---

## Limitações conhecidas

- Queda de uma máquina inteira no meio de uma tarefa: a retomada leva até 35 minutos.
- Exportação interrompida termina como ERRO e precisa ser pedida de novo.
- O roteiro de linha de comando `scripts/importar-planilha.ts` não é seguro com dois servidores ativos.

---

## Verificação feita antes da entrega

- Rodaram: a suíte de testes automatizados (567 testes), o lint, a verificação de tipos e as checagens `check:pacote`, `check:env` e `check:versao`.
- Os casos de teste de tela com dois servidores rodaram tarefa a tarefa durante o desenvolvimento.
- O roteiro completo com dois servidores (`verificar-dois-servidores-e2e`): 165 verificações, nenhuma falha.
- A regressão da conferência (`verificar-conferencia-e2e`): 33 verificações, nenhuma falha. O roteiro monta a planilha do SharePoint com toda a base (167.912 conexos) e precisa de `NODE_OPTIONS=--max-old-space-size=8192`.
- Zerar carga (`verificar-zerar-carga`, numa cópia `_teste` da base): 13 verificações, nenhuma falha.
- A atualização com dois processos é exercitada na homologação (QAS) antes da produção; este é o teste que vale.
