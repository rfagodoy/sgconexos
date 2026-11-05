# Versão 1.4.12

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.12 |
| Data | 5 de novembro de 2026 |
| Substitui | 1.4.11 |
| Instalador | sgconexos-setup-1.4.12.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão muda só o **instalador**: ele passa a cuidar dos servidores em que o sistema é publicado por um proxy (nginx ou IIS) e ganha a opção de redefinir a senha do `admin`. As telas e os cálculos do sistema não mudam: a 1.4.12 tem tudo o que a 1.4.11 trouxe.

---

## O que muda

### A atualização mantém a porta 3000 fechada

Quando o sistema é publicado por um proxy, a TI costuma fechar a porta 3000 no firewall do Windows, para ninguém entrar sem HTTPS. Até a 1.4.11, a atualização recriava a regra do firewall e **reabria a porta** sem avisar.

Agora, se a regra não existir antes da atualização, o instalador entende que a porta foi fechada de propósito e **a mantém fechada**. O resumo antes de instalar mostra "porta fechada no firewall pela TI (mantida fechada)".

### O instalador confere o nginx

O nginx que publica o sistema precisa de ajustes que o padrão dele não tem. Sem eles, o sistema abre normalmente, mas falha em operações específicas:

| Ajuste | Sem ele |
|---|---|
| Limite de envio de 1 GB (client_max_body_size) | A importação de planilha acima de 1 MB é recusada (erro 413) |
| Tempo limite de 1 hora (proxy_read_timeout e proxy_send_timeout) | Importações e exportações longas são cortadas no meio (erro 504) |
| proxy_buffering off | Os avisos em tempo real ficam presos no nginx |
| Cabeçalho X-Forwarded-Proto | O cookie de sessão sai sem a marca de seguro em HTTPS |
| Redirecionamento de http para https | Quem digita o endereço sem o "s" não chega ao sistema |

Ao final de cada instalação ou atualização, o instalador procura um **nginx em execução no mesmo servidor** que repasse para o sistema. Ele lê a configuração, inclusive os arquivos incluídos, e confere esses cinco pontos.

- **Se faltar algum ajuste:** o instalador mostra o que falta e o arquivo, e pergunta se deve aplicar. Com **Sim**, ele guarda uma cópia de cada arquivo alterado, aplica os ajustes só no bloco do sistema, valida com `nginx -t` e recarrega o nginx sem derrubar ninguém. Se a validação ou a recarga falhar, os arquivos voltam como estavam. Com **Não**, nada é alterado, e a mensagem diz onde estão as instruções.
- **Se o nginx estiver em outro servidor:** o instalador não tem acesso a ele. Quando percebe que a porta 3000 foi fechada e não há nginx no servidor, ele avisa que o acesso parece passar por um proxy em outro servidor e indica como conferir.

O mesmo script pode ser usado à mão pela TI, na pasta do sistema (proxy\nginx-sgconexos.ps1). Ele tem três modos: Verificar, Aplicar e Testar. O modo Testar confere, pelo endereço, um nginx em outro servidor. As instruções e um exemplo pronto estão em proxy\LEIA-ME-nginx.txt. O Guia de Instalação ganhou a seção 5.7 sobre isso.

### Redefinir a senha do admin

Na atualização, uma tela nova, **Conta de administração**, traz a opção **Redefinir a senha do admin para a inicial (admin123*)**, **desmarcada** por padrão. Ela serve para quando ninguém sabe mais a senha da conta `admin`. Com o login pela conta Microsoft ligado, essa é a única conta que entra por usuário e senha.

Marcando a opção, o instalador:

- volta a senha para `admin123*` e exige a troca no próximo acesso;
- reativa a conta e devolve a ela o perfil Administrador do sistema;
- levanta o bloqueio por tentativas erradas;
- desconecta quem estiver usando a conta.

Como a senha inicial é conhecida (está no Guia de Instalação), a opção nunca é aplicada sozinha. Depois da instalação, entre logo com o `admin` e defina a senha nova. Para quem instalou pelo kit manual, o mesmo pode ser feito na pasta da aplicação com `node.exe redefinir-senha-admin.mjs`.

### Correção no script do IIS

No configurar-iis.ps1, o teste do acesso pelo IIS em servidores sem o curl.exe falhava sempre, por uma limitação do PowerShell 5.1. Ele foi corrigido.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.
- O nginx só é alterado se quem estiver instalando responder **Sim** à pergunta do instalador.
- A senha do `admin` só muda se a opção **Redefinir a senha do admin** for marcada.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.12.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente. Na tela "Conta de administração", marque a opção só se ninguém souber a senha do `admin`.
5. Se aparecer a pergunta sobre o nginx, leia o que falta e responda. Em caso de dúvida, responda **Não** e passe as instruções à TI.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.12".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.12".
- [ ] Se a porta 3000 estava fechada antes, continua fechada: de outra máquina, http://(servidor):3000 não abre.
- [ ] Com o nginx ajustado: importar uma planilha com mais de 1 MB funciona, e http://(nome do sistema) vai sozinho para https.

---

## Verificação feita antes da entrega

- O script do nginx foi testado com o nginx 1.28 para Windows, em execução, em quatro configurações:
    - igual à do ambiente de homologação: faltavam quatro ajustes; depois de aplicar, o envio de 2 MB passou e o http redirecionou para https;
    - com os ajustes num arquivo incluído e os cabeçalhos herdados do bloco http: o valor baixo do arquivo incluído foi comentado e os cabeçalhos herdados foram copiados, para não se perderem;
    - a do kit manual: nada a ajustar;
    - com a recarga falhando: os arquivos voltaram idênticos aos originais.
- O modo Testar foi conferido contra o ambiente de homologação. Ele apontou o limite de envio (413) e a falta do redirecionamento, os mesmos problemas encontrados à mão.
- Rodar o ajuste uma segunda vez não altera nada.
- Redefinição da senha do admin, no banco de desenvolvimento: partindo de um `admin` desativado, bloqueado por tentativas e com uma sessão aberta, a senha passou a ser `admin123*`, com a troca exigida, a conta ficou ativa com o perfil Administrador do sistema, sem bloqueio e sem sessões abertas. O `admin` local foi devolvido ao estado anterior depois do teste.
- O instalador foi gerado e a pasta proxy, com o script e as instruções, é instalada junto com o sistema, assim como o redefinir-senha-admin.mjs.
- A pergunta sobre o nginx, a regra do firewall e a tela Conta de administração ainda não foram exercitadas num servidor real; a primeira atualização recomendada é a de homologação.
