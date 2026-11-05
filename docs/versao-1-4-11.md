# Versão 1.4.11

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.11 |
| Data | 5 de novembro de 2026 |
| Substitui | 1.4.10 |
| Instalador | sgconexos-setup-1.4.11.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão é dedicada à **instalação**. Ela traz um **Guia de Instalação** único, que substitui os documentos anteriores, e um script que **publica o sistema pelo IIS com HTTPS** em um único comando. As telas e os cálculos do sistema não mudam.

---

## O que muda

### Guia de Instalação

O **Guia de Instalação** (guia-instalacao.pdf, publicado junto com esta versão) substitui o Manual de Instalação e o Guia de Pré-Instalação e Requisitos. Ele segue a ordem real da instalação:

- o que juntar antes de começar, incluindo um **script pronto para o DBA** criar o banco e o login do sistema;
- o instalador **tela a tela**, com o que preencher em cada uma;
- o primeiro acesso e a conta `admin` como conta de emergência;
- a publicação com **HTTPS pelo IIS** (seção 5);
- o **login com a conta Microsoft** (Entra ID), do registro do aplicativo no portal do Azure até o cadastro dos usuários (seção 6);
- atualização, backup, operação, desinstalação e uma tabela de **problemas comuns**, com o erro que aparece na tela e o que fazer.

Também foram corrigidas informações desatualizadas dos documentos anteriores, como "login pelo Active Directory é desenvolvimento futuro" (ele existe desde a 1.0.5, com Entra ID ou ADFS) e "o assistente pede o administrador inicial" (não pede: o usuário inicial é sempre `admin`).

### Publicar pelo IIS com um comando

O instalador agora coloca, na pasta do sistema, o script **iis\configurar-iis.ps1**. Rodado como Administrador, com o nome do sistema, ele deixa o sistema publicado em https:

```powershell
powershell -ExecutionPolicy Bypass -File .\configurar-iis.ps1 -Nome sgconexos.empresa.com.br
```

O script:

1. instala o que faltar: o IIS e os complementos URL Rewrite e ARR, baixados do site da Microsoft;
2. ajusta o IIS para as operações longas do sistema (importação, exportação);
3. encontra sozinho um certificado instalado que sirva para o nome, ou importa o arquivo .pfx informado com -Pfx;
4. cria o site SGConexos no IIS, nas portas 80 e 443, sem alterar os outros sites;
5. **testa** o acesso https pelo IIS;
6. só com o teste aprovado, **fecha a porta 3000** para a rede, para que ninguém acesse sem HTTPS, e testa de novo. Se o segundo teste falhar, ele volta tudo como estava.

Rodar de novo troca o certificado ou o nome. Com -Remover, o script desfaz a publicação e o sistema volta a ser acessado pela porta 3000.

### Tela "Aplicação" do instalador

A opção "Atrás do nginx" passa a se chamar **"Atrás de proxy reverso já configurado (IIS ou nginx)"**. O texto da tela orienta a escolher "Acesso direto" e rodar o script do IIS depois de instalar.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.11.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.11".

Para publicar com HTTPS depois de atualizar, siga a seção 5 do Guia de Instalação.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.11".
- [ ] A pasta C:\Program Files\SGConexos\iis tem os arquivos configurar-iis.ps1 e web.config.
- [ ] Se a seção 5 do Guia for feita: https://(nome do sistema) abre a tela de login com cadeado, http://(nome do sistema) vai sozinho para https, e http://(servidor):3000 deixa de abrir.

---

## Verificação feita antes da entrega

- O instalador foi gerado e o pacote conferido: a pasta iis, com o script e o web.config, é instalada junto com o sistema.
- O script foi conferido pelo analisador do PowerShell (sem erros de sintaxe) e escrito para o Windows PowerShell 5.1, o que vem no Windows Server.
- O web.config usado pelo script é o mesmo da publicação manual pelo IIS, com os ajustes de tamanho de envio, tempo limite, retenção de resposta e cabeçalho X-Forwarded-Proto.
- O script ainda não foi executado num IIS real. A primeira execução recomendada é no ambiente de homologação.
