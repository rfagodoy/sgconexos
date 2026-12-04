# Dois servidores ativos ao mesmo tempo (versão 1.4.36) — desenho

Data: 03/12/2026

## Por que

O PRD (`https://conexus.recordtv.com.br`) roda em **duas máquinas Windows atrás de um balanceador NetScaler**, as duas atendendo ao mesmo tempo, com o **mesmo banco**. É exigência da infraestrutura do cliente: as duas precisam existir e atender. Não há garantia de que o mesmo usuário caia sempre na mesma máquina.

O sistema foi escrito para **um processo só**. O sintoma que revelou isso (03/12) foi o login pela conta da empresa: cada máquina tinha uma `SG_CHAVE_SEGREDOS` diferente, então o segredo salvo por uma não abria na outra. O inventário do código mostrou problemas mais graves, que corrompem dado (abaixo).

## Objetivo

Com N máquinas (na prática, 2) atendendo ao mesmo banco, sem afinidade:
- nenhuma tarefa de uma máquina é tratada como abandonada pela outra enquanto a dona está viva;
- se uma máquina morre no meio de uma tarefa, a outra a recupera sozinha em poucos minutos, como hoje acontece quando o serviço reinicia;
- tudo que um usuário vê é igual, seja qual for a máquina que atende cada requisição;
- rotinas de execução única (backup, recálculo, recuperações, migrações) rodam uma vez só.

Com **uma máquina só** (QAS, desenvolvimento) tudo continua funcionando como hoje, sem nenhuma configuração nova.

## Não-objetivos

- Afinidade de sessão no NetScaler: não dependemos dela, e ela não resolve as varreduras e recuperações.
- Um servidor "coordenador" ou fila de tarefas: foi a forma 2, descartada.
- Juntar os arquivos de log das máquinas: cada uma mantém os seus em `{app}\logs`. Administração › Erros já fica no banco e é comum às duas.
- Atualizar as duas máquinas sem parar o sistema. A atualização continua com parada (procedimento abaixo).

## Anti-objetivos (falharia mesmo "funcionando")

- Qualquer caminho em que uma máquina desfaça, apague ou marque como erro o trabalho que a outra ainda está fazendo.
- Uma tarefa que nunca é recuperada porque a dona morreu e ninguém percebe.
- Piorar o comportamento atual numa instalação de máquina única.
- Pulso ou consulta frequente que pese no banco (centenas de consultas por segundo).

## Restrições

- SQL Server, TanStack Start/Node; `start-server.mjs` é um processo por máquina, como serviço NSSM `SGConexos`.
- **Arquivos ficam no banco, não em pasta compartilhada** (decisão do Rafael, 03/12). O banco tem ~10 GB reservados: arquivos ficam por tempo limitado e são apagados.
- Toda comparação de prazo usa o **relógio do banco** (`sysdatetimeoffset()`), nunca o da máquina.
- Seguir o padrão do projeto: migração numerada (próxima: 055), comentários em português explicando o porquê, testes `vitest` e roteiro e2e `scripts/verificar-*-e2e.ts`.

## Formas consideradas

1. **Dono + pulso no banco (escolhida).** Cada tarefa longa grava qual instância a executa e um prazo que a dona renova; a tarefa só é tida como abandonada quando o prazo vence. Reaproveita o mecanismo que `scripts/importar-planilha.ts` já usa (trava de prazo curto renovada a cada 60 s). Rotinas de execução única usam `sp_getapplock`. Estado compartilhado (presença, avisos, limite de login, exportações) vai para tabelas. Muda pouco a forma do código; cada tarefa continua rodando na máquina que recebeu o pedido.
2. **Coordenador com fila.** Pedidos vão para uma fila no banco; só a máquina que detém a trava de coordenador executa. Coordenação mais simples de raciocinar, mas reescreve como toda tarefa começa: mais risco. Descartada pelo Rafael em favor da 1.
3. **Afinidade no NetScaler.** Descartada: não impede que a varredura/recuperação de uma máquina atinja a tarefa da outra.

## O desenho

### 1. Identidade da instância

Cada processo gera, ao subir, um identificador `instancia` = `<nome da máquina>:<pid>:<6 caracteres aleatórios>` (cabe em NVARCHAR(80)). Fica num módulo único (`src/lib/instancia.ts`), em `globalThis` como os outros singletons, para todas as cópias do empacotador verem o mesmo valor. O nome da máquina também passa a ser gravado em Administração › Erros (coluna nova `servidor` em `erros_sistema`, mostrada na tela), para o diagnóstico saber de qual máquina veio cada erro.

### 2. Trava com dono e pulso (o coração)

A posse fica em **duas colunas próprias, `dono` e `vivo_ate`**, separadas de `trava_ate` (chamada do construtor, para não mexer na semântica de `trava_ate`, que hoje significa "a importação está bloqueada" e tem a regra da trava sem fim espalhada em várias consultas). Um módulo genérico (`src/lib/trava-com-dono.ts`) oferece:
- **tomar(tabela, id, condição)**: grava `dono = instancia` e `vivo_ate = agora_do_banco + PRAZO`, de forma atômica e condicional (só toma se não há dono vivo);
- **pulso**: um `setInterval` por tarefa viva, a cada `PULSO` (60 s), faz `update ... set vivo_ate = dateadd(..) where id = @id and dono = @instancia`. Se o `update` alterar 0 linhas, a tarefa **perdeu a posse**: o pulso sinaliza um `AbortController` da tarefa, que para de gravar o mais cedo possível e não marca nada como concluído. Se o banco não responde, o pulso tenta de novo no próximo ciclo (a tarefa continua esperando o banco, como hoje);
- **soltar**: no fim, para o pulso e limpa `dono`/`vivo_ate`; a gravação final de status é condicional a `dono = @instancia`.

Uma tarefa é **viva** se `vivo_ate > sysdatetimeoffset()`; **abandonada** se o prazo venceu, **ou** se o dono é da **mesma máquina** com outro pid (o processo antigo desta máquina morreu e o serviço reiniciou: recupera-se na hora, como hoje, sem esperar o prazo). `PULSO` = 60 s; **`PRAZO` = 35 min** (decisão do Rafael, 03/12, abaixo).

**Queda do banco durante uma tarefa.** Hoje a aplicação e o desfazer esperam até 30 min o banco voltar (`PACIENCIA_SEGUNDO_PLANO_MS`, 1.4.3). Durante a queda o pulso não renova; se o PRAZO fosse menor que essa espera, a outra máquina tomaria a tarefa como abandonada enquanto a dona ainda vai voltar a gravar. **Decidido: PRAZO maior que a paciência** (35 min > 30 min), mantendo a resistência a quedas do banco. Custo aceito: se uma **máquina inteira** morre no meio de uma tarefa, a outra só a recupera depois de até 35 min. Reinício do serviço na mesma máquina continua recuperando na hora (regra do pid acima). Como reforço, a dona também desiste sozinha (aborta sem marcar concluído) se passar do PRAZO sem conseguir renovar, medido no relógio local — assim nunca grava depois que a outra pode ter assumido. A `PACIENCIA` e o `PRAZO` ficam amarrados no código (PRAZO = PACIÊNCIA + 5 min) para ninguém mudar um sem o outro.

**Desfazer automático e retomada do desfazer** (`desfazerCargaInterrompida`, `retomarDesfazer`) também tomam a carga com `dono`/`vivo_ate`, sem trocar o status visível (a carga continua ERRO_APLICACAO na tela durante o desfazer automático, como hoje). Quem não consegue tomar, não desfaz. Os `Set`/`Map` em memória (`aplicacoesEmCurso`, `desfazendo`, `cancelando`, `rodando`/`paradas` da conferência) deixam de decidir se algo é órfão; podem continuar como atalho local, mas a decisão passa a ser o prazo no banco.

Aplica-se a:

| Tarefa | Tabela | Hoje | Passa a |
|---|---|---|---|
| Aplicar importação | `conexos_import` | `TRAVA_SEM_FIM` + `aplicacoesEmCurso` | dono + pulso; fim (`APLICADA`) condicional a `status='APLICANDO' and dono=@eu` |
| Desfazer importação | `conexos_import` (DESFAZENDO) | `desfazendo` em memória | dono + pulso; `tomarDesfazer` recusa DESFAZENDO com trava viva de outro dono |
| Cancelar importação | `conexos_import` | `cancelando` em memória | dono + pulso; `terminarCancelamentosPendentes` só pega cancelamento com prazo vencido |
| Conferência | `conferencias` | `rodando`/`paradas` | dono + pulso; "interrompida" = prazo vencido |
| Carga corrigida | `conferencias_cargas` | idem | dono + pulso |
| Zerar carga | `tarefas_avulsas` | `processo` sem pulso | `processo` vira dono + `trava_ate` + pulso; recuperação só marca FALHOU com prazo vencido |
| Exportação | tabela nova (item 4) | `Map` em memória | dono + pulso |

**A semântica de "trava sem fim" continua para o que já é dela:** a carga interrompida (ERRO_APLICACAO) segue protegida com a trava sem fim até o administrador desfazer/liberar, exatamente como hoje. O que muda é só como se reconhece que a aplicação **foi** interrompida: prazo vencido, em vez de "não está no meu Set". O roteiro de linha de comando passa a gravar `dono` também (`script:<máquina>:<pid>`), e o pulso dele confere o dono.

"**Uma por vez**" (conferência, carga corrigida, exportação) passa a contar no banco as tarefas vivas de qualquer dono, não só as do processo.

Colunas novas (migração 055): `dono NVARCHAR(80) NULL` e `vivo_ate DATETIMEOFFSET NULL` em `conexos_import`, `conferencias`, `conferencias_cargas` e `tarefas_avulsas` (nesta, `dono` substitui `processo`). Linhas antigas ficam com `dono` nulo, tratadas como "sem dono vivo".

### 3. Rotinas de execução única: `sp_getapplock`

Um utilitário `comTravaDoBanco(nome, fn)` abre uma conexão, pede `sp_getapplock @Resource = nome, @LockMode = 'Exclusive', @LockOwner = 'Session', @LockTimeout = 0`; se não conseguir, **pula** (outra máquina está fazendo); se conseguir, executa e solta. Usado em:
- recálculo pendente (`recalculo-pendente.ts`);
- recuperação de conferências e de zeragem (agora baseadas em prazo, o applock só evita trabalho duplicado);
- varredura de cargas presas (`varrerCargasPresas`), mantendo o intervalo de 1 min por máquina;
- faxinas (exportações vencidas, eventos, presença, tentativas de login);
- **backup diário** (`backup-rotina.mjs`): além do applock, grava em `tarefas_avulsas` (chave `backup-diario`) a data do último backup feito; a segunda máquina que chega no mesmo dia vê que já foi feito e sai sem erro e sem alerta;
- **migrações** (`installer/db-setup.mjs`): o lote inteiro de migrações (e o backup "antes de migrar") roda dentro do applock `sgconexos-migracoes`; a segunda instalação simultânea espera (aqui com timeout longo, não 0) e depois encontra tudo aplicado.

### 4. Exportações no banco

Tabelas novas: `exportacoes` (id, usuário, situação, linhas, total, bytes, erro, baixada, pedida_em, terminada_em, consulta e colunas em JSON, `dono`, `trava_ate`) e `exportacoes_arquivo` (exportação_id, parte, `VARBINARY(MAX)`), o arquivo gravado em partes de 4 MB para não montar dezenas de MB na memória.

- A geração continua escrevendo o `.xlsx` em arquivo temporário **local** (como hoje) e, ao terminar, copia para `exportacoes_arquivo` em partes e apaga o local.
- Lista, cancelamento e download leem do banco; o download é feito em streaming, parte a parte, de qualquer máquina.
- Cancelar de outra máquina: grava `situacao='CANCELANDO'`; o pulso da dona vê e aborta.
- Regras mantidas: uma em andamento por pessoa, **uma geração por vez no conjunto das máquinas** (conferida no banco), guardar 2 h e no máximo 2 prontas por pessoa. Faxina (com applock) apaga as vencidas.
- Some o `rm(PASTA, recursive)` da primeira exportação; a pasta temporária local é só de passagem.

### 5. Planilha da conferência no banco

`conferencias.arquivo_tmp` (caminho local) é substituído por bytes no banco, no mesmo modelo de `conexos_import_arquivo` (tabela `conferencias_arquivo`). `responderColunas` lê de lá em qualquer máquina. Apagado ao concluir, cancelar ou recuperar.

### 6. Presença e trava de célula no banco

Tabela `presenca` (sessão, usuário, onde, célula ocupada, visto_em). O pulso de 10 s que a tela já manda passa a gravar ali (um `merge` por pulso por usuário: com até ~10 usuários, ~1 gravação/s, aceitável). Leituras (`donoDaCelula`, quem está na tela) consultam o banco, considerando vivo quem foi visto há menos de 30 s. Faxina apaga os antigos.

### 7. Avisos em tempo real entre máquinas

Tabela `eventos` (id IDENTITY, tipo, conteúdo JSON, criado_em). `publicar` grava ali **e** entrega local como hoje. Cada máquina consulta `where id > @ultimo` a cada 2 s, **uma consulta por máquina** (não por usuário), e entrega aos seus clientes SSE os eventos que vieram de outra instância (cada evento carrega a instância de origem, para não entregar duas vezes). Faxina apaga eventos com mais de 1 h. Assim permissões, colunas, presença e avisos de importação chegam a todos.

### 8. Limite de tentativas de login por endereço

- O contador vai para uma tabela (`tentativas_login_ip`: ip, falhas, desde), com a mesma regra: 20 falhas em 15 min.
- O endereço real: hoje só se confia em `X-Forwarded-For` quando a conexão vem de 127.0.0.1 (nginx local). Nova variável `SG_PROXIES_CONFIAVEIS` (lista de IPs/CIDRs, padrão vazio = comportamento atual): se a conexão vem de um deles (ou do loopback), percorre-se o `X-Forwarded-For` da direita para a esquerda pulando os proxies de confiança; o primeiro que não é de confiança é o cliente (portas e `::ffff:` são removidas). No PRD, configura-se SEMPRE com o IP do NetScaler, haja ou não nginx/IIS local na frente de cada Node (sem isso o \"cliente\" seria o próprio NetScaler). Entra em `variaveis-ambiente.ts`, `.env.example`, `env.modelo`.

### 9. Sessão

`criarSessao` passa a calcular `expira_em` pelo relógio do banco, para a duração não depender do relógio de cada máquina.

### 10. Instalação e atualização com duas máquinas

- **PRD que já existe (chamada minha):** fica a chave da máquina 1; ela é copiada para o `.env` da máquina 2, os dois serviços reiniciam e o administrador informa de novo o segredo do SSO e a senha do e-mail (se houver) uma vez. Procedimento manual no guia, sem ferramenta de recifrar.
- **`SG_CHAVE_SEGREDOS`** em instalação nova: o instalador ganha um campo opcional "chave de segredos de outra instalação" na instalação nova; se informado, usa-o em vez de gerar. O guia de instalação ganha uma seção "Dois servidores" com: copiar a chave, `SG_PROXIES_CONFIAVEIS`, procedimento de atualização.
- **Atualização**: parar o serviço nas duas máquinas → atualizar a máquina 1 (migra) → atualizar a máquina 2 (encontra migrado) → subir as duas. Evita a máquina velha rodando código velho no banco novo.

## Testes

- Unitários para `trava-com-dono` (tomar, pulso, perda de posse, vencimento) e para cada "é órfã?" refeito.
- **Roteiro e2e de duas instâncias** (`scripts/verificar-dois-servidores-e2e.ts`): sobe dois `start-server.mjs` em portas diferentes no mesmo banco e alterna as requisições entre eles. Casos: importação aplicada em A com `andamento` consultado em B até o fim (não é desfeita); conferência em A consultada em B; exportação gerada em A, listada e baixada em B; cancelamento pedido em B; matar A no meio de uma aplicação e ver B recuperar depois do prazo; backup chamado nas duas → um só; presença vista nas duas; aviso de coluna publicado em A chega ao cliente de B; 20 falhas de login alternadas bloqueiam o IP.
- Regressão: suíte e2e atual com uma instância.
- QAS: instalar a 1.4.36 e rodar o roteiro de duas instâncias lá (duas portas atrás do nginx em round-robin) antes do PRD.

## O que fica para quem constrói

- Nomes exatos de tabelas, colunas e módulos (os acima são sugestão).
- O teste de "matar A no meio" usa PRAZO/PACIÊNCIA reduzidos por variável de ambiente só no roteiro e2e, para não esperar 35 min.
- Se os `Set` em memória ficam como atalho ou somem.
- O tamanho da parte de arquivo no banco.
- Dividir a entrega em commits/etapas na ordem que reduzir risco (sugestão: 2 e 3 primeiro — são os que corrompem dado — depois 4/5, 6/7, 8/9, 10).
