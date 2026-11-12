# Plano para HTTPS no cliente

Issue #26. Escrito em 14/10/2026, com o sistema na 1.1.14 e o cliente ainda em homologação.

## Situação hoje

O cliente acessa o sistema por `http://rrpvhoa7402:3000`, e o navegador mostra "Não seguro". Pela rede interna passam, sem criptografia:

- a senha, no login;
- o cookie de sessão, em toda requisição. Quem o capturar entra como aquela pessoa até a sessão vencer.

Fora de HTTPS, o navegador também desliga recursos do sistema. Foi isso que quebrou a importação só no cliente (`crypto.subtle` não existe fora de contexto seguro).

## O que a 1.2 já entrega, sem depender do cliente

- **Cabeçalhos de segurança em toda resposta** (`start-server.mjs`):
  - **CSP:** script, estilo, fonte e conexão só do próprio sistema.
  - **`frame-ancestors 'self'` e `X-Frame-Options: SAMEORIGIN`:** a página só abre dentro do próprio sistema (abas de trabalho, 1.4.19; até a 1.4.18 era `'none'`/`DENY`).
  - `nosniff`, `Referrer-Policy` e `Permissions-Policy`.
- **HSTS quando o acesso chega por HTTPS.** O nginx informa isso em `X-Forwarded-Proto`. Em HTTP puro o cabeçalho não sai.
- **Cookie de sessão `Secure` quando o acesso é HTTPS.** Já era assim desde a auditoria de autorização.

A CSP foi conferida no build de produção, em todas as telas, inclusive a exportação de planilha. Nenhuma recusa.

## O que precisa do cliente

O kit de instalação com nginx já está pronto e foi testado em VM (`installer/manual/`, configuração `sgconexos-https.conf`). Faltam três coisas que só a TI do cliente resolve:

1. **Um nome no DNS interno**, por exemplo `conexos.empresa.local`. Certificado é emitido para nome, não para IP nem para `nome:3000`.
2. **Um certificado para esse nome**:
   - **Opção A, a recomendada:** a autoridade certificadora interna da empresa, se houver (Active Directory Certificate Services). As máquinas do domínio já confiam nela, e o navegador não mostra aviso.
   - **Opção B:** um certificado comercial para o nome.
   - O que **não** serve: certificado autoassinado, porque cada navegador mostra aviso e o usuário aprende a clicar em "continuar"; e `.pfx` sem a cadeia intermediária (a armadilha registrada no kit).
3. **Uma janela para trocar o endereço.** Os usuários passam a entrar por `https://conexos.empresa.local`, e o endereço antigo deixa de funcionar.

## Como fica a troca, quando houver certificado

1. Instalar o nginx pelo kit: `2-configurar-nginx.ps1`, com o `.pfx` ou o par `.crt`/`.key`.
2. No `.env` do sistema, `HOST=127.0.0.1`. O Node passa a atender só o nginx, e a porta 3000 deixa de ser alcançável pela rede. Sem isso dá para contornar o HTTPS.
3. Reiniciar o serviço e conferir com `3-verificar.ps1`. O roteiro dele inclui os quatro ajustes obrigatórios do proxy: 413, 504, buffering e `X-Forwarded-Proto`.
4. Avisar os usuários do endereço novo e manter, por algumas semanas, um redirecionamento do endereço antigo para o novo no nginx.

Tempo estimado: meia jornada, com a TI do cliente presente. O sistema não precisa de versão nova para isso.

## Por que o instalador não força HTTPS sozinho

Exigir HTTPS sem certificado deixaria o sistema inacessível no dia da atualização. Por isso o caminho padrão só muda depois que o cliente tiver o certificado e o nome. Até lá, o instalador continua oferecendo as duas opções (acesso direto ou atrás do nginx), como hoje.
