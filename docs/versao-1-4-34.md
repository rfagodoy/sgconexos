# Versão 1.4.34

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.34 |
| Data | 27 de novembro de 2026 |
| Substitui | 1.4.33 |
| Instalador | sgconexos-setup-1.4.34.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão traz dois ajustes pequenos no servidor, apontados no levantamento de padrões feito sobre a 1.4.33. As telas, os cálculos, a importação e o instalador são os mesmos da 1.4.33.

---

## O que muda

### Senha de e-mail e segredo do login Microsoft só são guardados cifrados

A senha do servidor de e-mail e o segredo do login com a conta Microsoft ficam cifrados no banco desde a 1.4.23. A chave fica fora do banco, na linha `SG_CHAVE_SEGREDOS` do `.env`, que o instalador gera.

**Como era.** Se essa linha faltasse no `.env`, o sistema guardava o valor informado sem cifrar, e ninguém era avisado.

**Como fica.** Sem a chave, o sistema **recusa guardar** uma senha ou um segredo novo em Administração › Configurações e mostra o motivo:

> Não foi possível guardar a senha ou o segredo informado: falta a chave SG_CHAVE_SEGREDOS no arquivo .env do servidor, e sem ela o valor ficaria gravado sem proteção. Peça a quem administra o servidor para repor a chave e reiniciar o serviço, e então informe o valor de novo.

O que não muda:

- Numa instalação feita ou atualizada pelo instalador a chave existe, e nada disso aparece.
- Alterar outros campos da configuração, deixando a senha ou o segredo em branco, continua funcionando mesmo sem a chave.
- Um valor antigo que esteja gravado sem cifrar continua sendo lido e usado, para o e-mail e o login não pararem. Ele é cifrado na subida seguinte do serviço em que a chave existir.

### Os avisos do servidor passam a ficar no arquivo de log

Os arquivos diários da pasta `logs` recebiam as linhas de informação e de erro. Os avisos, como uma reconexão com o banco ou um segredo que não pôde ser lido, ficavam só no console do serviço.

Eles agora vão para o mesmo arquivo do dia, marcados com `[AVISO]`, com a mesma rotação e a mesma retenção dos demais. A tela Administração › Erros não muda.

### Sem efeito para quem usa

- A verificação interna que impede a senha inicial do administrador de chegar ao navegador não guarda mais essa senha escrita no código-fonte; compara por SHA-256.
- Textos da documentação interna com quantidades desatualizadas foram corrigidos.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (`.env`) é mantida como está, com a linha `SG_CHAVE_SEGREDOS` que já existe.
- A senha de e-mail e o segredo do login Microsoft já gravados continuam valendo.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.34.exe para o servidor e confira o SHA-256 publicado na página da versão.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. **Feche o console de Serviços do Windows** (`services.msc`), se estiver aberto.
4. Execute o instalador **como administrador**. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
5. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
6. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.34".
7. Peça aos usuários que recarreguem a página com Ctrl+F5.

Se a instalação atual for anterior à 1.4.33, leia também as notas da 1.4.33: as mudanças e a migração dela entram nesta atualização. Não é preciso instalar as versões intermediárias: esta contém todas.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.34".
- [ ] Em um PowerShell **aberto como administrador**, o comando abaixo termina com **TUDO OK** (troque o caminho se o sistema estiver em outra pasta):

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\SGConexos\verificar-instalacao.ps1"
```

- [ ] O sistema abre e o login funciona.
- [ ] Em Administração › Configurações, salvar a configuração de e-mail informando a senha de novo funciona como antes.
- [ ] O arquivo do dia na pasta `logs` continua recebendo linhas. Linhas `[AVISO]` só aparecem quando há um aviso; não ter nenhuma é normal.
- [ ] A grade de Conexos abre, filtra, edita, importa e exporta como antes.

---

## Limitações conhecidas

- A recusa sem a chave não aparece numa instalação normal, porque o instalador gera a chave. Ela só é vista se a linha `SG_CHAVE_SEGREDOS` for apagada ou alterada no `.env`; nesse caso, os segredos já gravados também deixam de abrir e precisam ser informados de novo, como descrito nas notas da 1.4.23.
- Os avisos vão para o arquivo de log, e não para a tela Administração › Erros.

---

## Verificação feita antes da entrega

- Os 503 testes automatizados foram aprovados, incluindo os novos da recusa sem a chave e da comparação por SHA-256.
- Verificação de tipos, lint, build e as checagens do pacote da tela, das variáveis de ambiente e da versão foram aprovados.
- A checagem do pacote da tela foi provada com a senha inicial plantada num arquivo do pacote: reprovou, sem repetir a senha na saída; sem o arquivo, aprovou.
- O trecho de log do serviço foi executado numa pasta temporária: as linhas de informação, aviso e erro saíram no arquivo do dia.
- **A recusa sem a chave não foi exercitada pela tela**, só por teste automatizado da regra.
- Os roteiros de tela com navegador não foram repetidos nesta versão, porque nenhuma tela mudou.
- A atualização não foi exercitada num servidor real antes da entrega; a homologação é o teste.
