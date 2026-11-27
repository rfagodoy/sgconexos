# Versão 1.4.33

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.33 |
| Data | 27 de novembro de 2026 |
| Substitui | 1.4.32 |
| Instalador | sgconexos-setup-1.4.33.exe |
| Migração de banco | Sim (054): guarda, para cada usuário, o perfil escolhido na tela de Usuários separado do perfil em vigor. Nenhum dado existente é alterado. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige os defeitos encontrados numa revisão dirigida de três partes do sistema: **a importação e o desfazer de cargas**, **o instalador** e **o login com a conta Microsoft**. Todos são antigos e só aparecem em falhas ou em sequências incomuns: uma carga interrompida no meio, um desfazer fora de ordem, uma atualização que falha, alguém que sai de um grupo do AD.

**Atenção ao instalador.** O roteiro de instalação mudou bastante nesta versão. Ele foi compilado e teve as rotinas exercitadas uma a uma, mas o assistente inteiro só é exercitado numa instalação de verdade. Atualize primeiro a homologação e siga a seção "O que conferir depois de atualizar".

---

## O que muda

### Importação e desfazer

**Carga de atualização interrompida não fica mais gravada sem volta.**
O registro do que cada carga alterou (o "rastro", que o desfazer usa) passa a ser gravado junto com cada bloco de alterações. Antes ele só ia para o banco no fim da carga. Se o serviço reiniciasse, a conexão caísse ou o banco recusasse um valor no meio de uma atualização grande, as linhas já processadas ficavam alteradas, o rastro se perdia e a Auditoria ainda mostrava "Desfeita (automático)". Agora o desfazer automático devolve tudo.

**O desfazer não para mais no meio.**
Se um registro criado depois da carga (um contrato cadastrado pela tela, um elenco de outra obra, outra carga) passou a usar uma pessoa, um contrato ou uma obra que a carga criou, esse cadastro **fica**, e o desfazer segue até o fim. A mensagem final e a Auditoria informam quantos ficaram. Antes o desfazer apagava os conexos, as obras e os contratos e só então falhava ao apagar as pessoas.

**Só a carga mais recente pode ser desfeita.**
Para desfazer uma carga antiga, desfaça primeiro as mais novas. Antes era possível desfazer fora de ordem, e desfazer uma atualização antiga depois de recarregar a base gravava, nos conexos novos, valores da carga já desfeita.

**O sistema fica só para consulta durante o desfazer.**
Enquanto uma carga é desfeita, os outros usuários veem o aviso de importação em andamento e não conseguem gravar nem iniciar outra carga, como já acontecia durante a importação. Se o serviço cair no meio do desfazer, o sistema o retoma sozinho.

**Outras correções da importação.**
- Duas pessoas não conseguem mais aplicar cargas ao mesmo tempo. Isso podia acontecer quando a conferência de uma delas ficava parada por mais de 15 minutos.
- Se o recálculo falhar no fim de um desfazer, o desfazer pode ser repetido. Antes os valores calculados ficavam os da carga desfeita.
- O sistema também fica só para consulta enquanto os dados da carga são zerados (Administração › Importação).

### Login com a conta Microsoft

**Sair do grupo do AD tira o perfil.**
Cada usuário passa a ter dois perfis: o **perfil do cadastro**, escolhido na tela de Usuários, e o **perfil em vigor**. A cada entrada pela conta Microsoft, o perfil em vigor é o do grupo do AD mapeado; quem não está em nenhum grupo mapeado fica com o perfil do cadastro. Antes o perfil do grupo era gravado por cima do cadastro, e quem saía do grupo de administradores continuava administrador.

A tela de Usuários mostra quando o perfil em vigor veio do grupo. Trocar o perfil do cadastro vale na hora, até a próxima entrada da pessoa pela conta Microsoft.

Quem é administrador só pelo grupo do AD não consegue tornar esse acesso permanente: ninguém troca o próprio perfil do cadastro por um com mais permissões, nem acrescenta permissões a ele.

**Só um administrador completo altera o provedor de login e os mapeamentos de grupo.**
Tipo de provedor, diretório, servidor ADFS, identificador e segredo do aplicativo, endereço público, nome do campo de grupos, ligar ou desligar e a lista de grupos e perfis: só quem tem todas as permissões pode alterar. Antes bastava a permissão de configurações, e com ela era possível apontar o login para outro provedor e entrar como qualquer usuário, ou rebaixar os administradores pelo mapeamento.

**Outras correções do login.**
- O sistema passa a conferir a assinatura do token recebido do provedor.
- O endereço para onde a pessoa vai depois de entrar é conferido de novo na volta.
- Tentativas anônimas de login com falha não enchem mais a tela Administração › Erros.
- Para quem ainda não entrou, uma falha de rede com o provedor mostra uma frase genérica com o código de referência, e não mais o texto técnico.
- O e-mail vindo do provedor não é gravado quando já é de outro usuário.
- Um perfil usado num mapeamento de grupo não pode mais ser excluído.

### Instalador e atualização

- **Falha de banco numa atualização:** o instalador oferece voltar à versão anterior e mostra onde está o backup. Antes só oferecia quando o serviço não subia.
- **Backup antes das migrações:** passa a ser gravado sempre dentro da pasta de backup do SQL Server, com verificação de integridade, e funciona no SQL Server Express.
- **"Serviço no ar" de verdade:** depois de iniciar o serviço, o instalador espera o sistema responder antes de dar a atualização por concluída.
- **O login de instalação não fica mais gravado** quando a configuração do banco falha numa instalação nova. Ao rodar o instalador de novo, ele pede o login.
- **O serviço do Windows não é mais removido e recriado** a cada atualização.
- **Permissões da pasta:** o instalador passa a definir os Administradores como donos da pasta do sistema e a limpar permissões que não são as previstas.
- **Arquivo de configuração em UTF-8:** pastas de instalação e senhas com acento deixam de corromper a configuração.
- **"Instalar do zero" preserva a chave dos segredos**, e guarda uma cópia protegida da configuração anterior.
- **Modo silencioso:** nenhuma caixa de mensagem trava a instalação; uma atualização que falha volta sozinha à versão anterior.
- **Validação do que é digitado** no assistente (nome do banco, login, servidor, portas).

---

## O que acontece com os dados na atualização

- A migração 054 acrescenta o perfil do cadastro a cada usuário, igual ao perfil que ele tem hoje. Nenhum outro dado é alterado.
- **Quem já recebeu perfil pelo grupo do AD:** o sistema não tem como saber qual era o perfil escolhido na tela antes disso, então o perfil do cadastro dessas pessoas nasce igual ao do grupo. Se a homologação ou a produção já usam mapeamento de grupos, confira o perfil do cadastro desses usuários em Administração › Usuários.
- As cargas já aplicadas continuam podendo ser desfeitas, agora da mais recente para a mais antiga.
- A configuração da instalação (`.env`) é mantida. O instalador a regrava em UTF-8, com os mesmos valores.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.33.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. **Feche o console de Serviços do Windows** (`services.msc`), se estiver aberto.
4. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Deixe marcado "Atualizar a instalação existente" e siga o assistente. O instalador faz backup do banco antes de aplicar a migração.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.33".
7. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.28, leia também as notas da 1.4.28. Não é preciso instalar as versões intermediárias: esta contém todas.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.33".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK**, inclusive a linha do dono da pasta (troque o caminho se o sistema estiver em outra pasta):

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] O sistema abre e o login funciona.
- [ ] Na pasta de backup do SQL Server existe um arquivo novo `sgconexos_antes_de_1.4.33_...bak`.
- [ ] A pasta `.versao-anterior`, dentro da pasta do sistema, não existe mais.
- [ ] Faça uma carga de teste e desfaça-a pela Auditoria. Enquanto o desfazer roda, outro usuário vê o aviso de importação em andamento.
- [ ] Na Auditoria, tentar desfazer uma carga que não é a mais recente mostra "Só a carga mais recente pode ser desfeita".
- [ ] Em Administração › Usuários, os usuários aparecem com o perfil de antes.
- [ ] A grade de Conexos abre, filtra, edita, importa e exporta como antes.

Se a homologação usa SQL Server Express ou login com a conta Microsoft, confira também o backup diário e uma entrada pela conta Microsoft.

---

## Limitações conhecidas

- **Instalador:** o assistente completo não pôde ser executado no ambiente de desenvolvimento. A troca do dono da pasta, a espera pela resposta do sistema e a reconfiguração do serviço só se confirmam numa atualização real.
- **Permissões dadas à mão na pasta do sistema são retiradas.** O instalador deixa na pasta só as contas previstas (Administradores, SYSTEM, a conta do serviço e Usuários para leitura). Se a TI deu acesso a outra conta dentro da pasta (uma conta de monitoramento que lê os registros, por exemplo), será preciso dar de novo depois da atualização.
- **Disco com Desduplicação de Dados do Windows Server:** a etapa de permissões pode levar alguns minutos.
- **Espera pela resposta do sistema:** o instalador aguarda até 90 segundos. Num servidor muito lento, uma atualização boa pode oferecer a volta à versão anterior; nesse caso, recuse a volta e confira se o sistema abre.
- **Cópia para a volta:** quando as bibliotecas do sistema mudam de uma versão para outra, a cópia da versão anterior ocupa cerca de 250 MB a mais durante a atualização. O banco de dados nunca volta junto com os arquivos: para ele existe o backup feito antes das migrações.
- **Login com a conta Microsoft:** as correções foram testadas contra um provedor simulado. O login contra o Entra ID ou o ADFS da empresa ainda precisa ser exercitado.
- **Quem sai do grupo do AD** mantém o perfil do grupo até a próxima entrada pela conta Microsoft (a sessão dura até 8 horas). Para tirar o acesso na hora, inative o usuário. Não há um botão para devolver alguém ao perfil do cadastro sem trocar o perfil.
- **Mais de 200 grupos no Entra ID:** nesse caso o Entra ID não envia a lista de grupos, e a pessoa entra com o perfil do cadastro.
- **ADFS com certificado de autoridade interna:** o servidor precisa confiar nessa autoridade. O guia de instalação (Anexo D) explica como.
- **Desfazer de carga muito antiga:** como o desfazer segue da mais recente para a mais antiga, desfazer uma carga antiga exige desfazer antes todas as posteriores.

---

## Verificação feita antes da entrega

- **Testes automatizados:** tipos, padrão de código e os **496** testes automatizados aprovados, além das verificações de autorização (147 funções do servidor), variáveis de ambiente e pacote da tela.
- **Importação e desfazer, no banco de verdade** (`scripts/verificar-desfazer-seguro.ts`, 45 verificações): atualização interrompida no meio com o rastro preservado e o desfazer devolvendo tudo; falha ao gravar o rastro desfazendo a alteração; cadastro em uso mantido; ordem do desfazer; trava; carga interrompida; desfazer retomado pelo sistema; recálculo que falha e desfazer repetido. Os outros 13 roteiros de banco continuam aprovados.
- **Desfazer pela tela** (`scripts/verificar-desfazer-pela-tela-e2e.ts`, 11 verificações): ordem inversa, recusa com outra carga em andamento, cadastro mantido e Auditoria.
- **Login com a conta Microsoft:** mais de 50 testes novos, incluindo um provedor simulado em que um token assinado por outra chave é recusado, e uma prova de ponta a ponta com 56 verificações contra um ADFS simulado.
- **Instalador:** compilação sem avisos; 47 rotinas exercitadas num instalador de teste; a preparação do banco rodada contra um SQL Server local, incluindo o backup com verificação, a falha forçada e o login já existente.
- **Telas, com o navegador de verdade:** os 15 roteiros (administração, autorização, permissões online, login, telas, abas, grade, rateio, troca de participante, exportação no servidor, mensagens de erro, erros de rotas, entrada do servidor, Conferência com o SharePoint e a prova por chamada direta) passaram antes das correções da revisão independente. Depois delas, 11 foram repetidos e passaram; rateio, mensagens de erro, Conferência e a prova por chamada direta não chegaram a ser repetidos.
- **Revisão independente** das três frentes antes da entrega. Ela encontrou um defeito sério nas próprias correções (uma carga interrompida deixava de poder ser desfeita pela Auditoria) e outros menores, todos corrigidos.
- **Não verificado:** o assistente de instalação completo e a atualização num servidor real; o login contra o provedor Microsoft da empresa; o SQL Server Express.
