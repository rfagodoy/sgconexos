# Versão 1.4.35

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.35 |
| Data | 1º de dezembro de 2026 |
| Substitui | 1.4.34 |
| Instalador | sgconexos-setup-1.4.35.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão reduz as rajadas de requisições que o navegador manda ao servidor. Depois da instalação da 1.4.34 em produção, o firewall de aplicação (WAF) foi configurado com limite de 100 requisições por segundo e passou a bloquear o uso normal do sistema. Os cálculos, a importação, o instalador e o banco são os mesmos da 1.4.34.

---

## O que muda

### A grade de Conexos no modo "Todos" busca só o trecho onde a rolagem para

No modo "Todos", a grade não carrega todas as linhas de uma vez: busca blocos de 500 linhas conforme a rolagem.

**Como era.** Cada movimento da barra de rolagem buscava na hora os blocos do trecho visível, mais dois à frente e dois atrás. Arrastar a barra do topo até o fim, em cerca de um segundo, disparava 276 consultas ao servidor, até 88 por segundo, com um usuário só. Quase todas eram de trechos que passavam pela tela sem ninguém ver, e o servidor executava cada uma no banco.

**Como fica.**

- A grade espera a rolagem parar por um instante (150 milissegundos) antes de buscar. Numa rolagem contínua, ela busca pelo menos a cada meio segundo, para os blocos continuarem chegando.
- Quando um bloco que já estava sendo buscado sai do trecho visível, a busca é cancelada, e o servidor interrompe a consulta no banco.

Medido com a mesma base do cliente (167.912 conexos):

| Ação | Antes | Depois |
|---|---|---|
| Arrastar a barra do topo até o fim | 276 consultas, até 88 por segundo | cerca de 40, até 14 por segundo |
| Consultas pendentes ao mesmo tempo | 259 | 11 |
| Tempo até a tela responder depois de arrastar para cima e para baixo por 4 segundos | 77 segundos | 20 segundos |

Na rolagem com a roda do mouse nada muda: os blocos de folga já estão carregados quando o usuário chega neles. Depois de arrastar a barra para um ponto distante, o trecho aparece cerca de 150 milissegundos depois de soltar a barra.

### Limite de ritmo e nova tentativa em todas as telas

Toda chamada da tela ao servidor passa agora por um controle no navegador:

- **Limite de ritmo por aba.** Até 30 chamadas podem sair de uma vez; depois disso, no máximo 20 por segundo. O que passar disso espera na fila, e a tela fica um instante mais lenta em vez de receber erro. O uso normal medido fica abaixo desse limite: abrir a tela de Conexos faz 25 chamadas, e navegar entre as telas, 21 por segundo.
- **Nova tentativa quando o WAF recusa por excesso.** Se o WAF responder que houve requisições demais (código HTTP 429), o sistema espera e tenta de novo sozinho, até três vezes: respeita o tempo indicado pelo WAF ou espera meio segundo, um segundo e dois segundos. O aviso aparece só no console do navegador.

O bloqueio de login por tentativas erradas também responde com o código 429, mas vem do próprio sistema e não é repetido: a mensagem continua aparecendo na tela como antes.

### Sem efeito para quem usa

- Um roteiro de medição (`scripts/medir-rajadas-e2e.ts`) foi incluído no projeto. Ele usa a tela num navegador de verdade e conta quantas requisições cada ação gera, para comparar versões.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (`.env`) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.35.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. **Feche o console de Serviços do Windows** (`services.msc`), se estiver aberto.
4. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.35".
7. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.34, leia também as notas das versões intermediárias: as mudanças delas entram nesta atualização. Não é preciso instalar as versões intermediárias: esta contém todas.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.35".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK** (troque o caminho se o sistema estiver em outra pasta):

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] O sistema abre e o login funciona.
- [ ] Na grade de Conexos, em "Todos", rolar com a roda do mouse mostra as linhas sem espera.
- [ ] Arrastar a barra de rolagem até o fim e soltar mostra as últimas linhas em menos de um segundo.
- [ ] A grade de Conexos filtra, edita, importa e exporta como antes.
- [ ] Com o WAF no limite de 100 requisições por segundo, arrastar a barra para cima e para baixo não gera erro.

---

## Limitações conhecidas

- O limite de ritmo vale por aba do navegador. Se vários usuários saírem pelo mesmo endereço IP (proxy ou NAT) e o WAF contar por IP, o limite do WAF é dividido entre todos eles. Nesse caso, o ajuste é na regra do WAF: contar pelo IP real do cliente ou por sessão.
- No primeiro acesso depois de instalar uma versão nova, o navegador baixa cerca de 80 arquivos da tela de uma vez. Depois eles ficam guardados no navegador. Se o WAF contar também esses arquivos, o primeiro acesso de cada usuário pode chegar perto do limite.
- Se o WAF recusar por excesso mais de três vezes seguidas, a tela mostra o erro como antes.

---

## Verificação feita antes da entrega

- Os 513 testes automatizados foram aprovados, incluindo 10 novos do limite de ritmo e da nova tentativa: rajada dentro do limite, fila acima dele, cancelamento na fila, `Retry-After`, desistência depois de três tentativas e o 429 do próprio sistema não ser repetido.
- Verificação de tipos, lint, build e a checagem do pacote da tela foram aprovados.
- O roteiro de medição foi executado na versão de produção, com a base de 167.912 conexos, antes e depois da mudança. Os números estão na tabela acima. A versão anterior foi medida duas vezes, para separar a oscilação da máquina do efeito da mudança.
- **O roteiro de tela que confere a ordem das linhas ao rolar no modo "Todos" não foi concluído**: ele lê a base inteira duas vezes e foi interrompido por falta de memória na máquina de desenvolvimento. A grade no modo "Todos" foi usada pela medição, mas sem conferir linha a linha.
- A atualização não foi exercitada num servidor real antes da entrega; a homologação é o teste.
