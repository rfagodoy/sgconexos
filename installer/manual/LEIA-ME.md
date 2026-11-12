# Kit de instalação manual (Windows + nginx)

Alternativa ao `setup.exe` para clientes cuja TI prefere instalar na mão e
publicar o sistema atrás de um proxy reverso. Os dois caminhos convivem: usam o
mesmo `payload` (build + dependências + `node.exe` + `nssm.exe` + `db\`) e o
mesmo `db-setup.mjs`.

## Gerar o kit

Num PC de build **com internet**, a partir da raiz do projeto:

```powershell
pwsh installer\manual\montar-kit.ps1
```

Sai em `installer\manual\Output\sgconexos-manual-<versao>.zip`, autocontido: o
servidor do cliente não precisa de internet nem de Node.js instalado.

Parâmetros úteis:

- `-PularBuild` — reaproveita `installer\payload\` já montado (iteração rápida).
- `-NginxVersao 1.28.0` — versão do nginx a embutir (fica em cache em
  `installer\bin\`).

Se o download do nginx falhar, o kit é montado assim mesmo, sem `nginx-bin\`, e
o procedimento manda o cliente baixar de nginx.org.

## Conteúdo desta pasta

| Arquivo | Papel |
|---|---|
| `PROCEDIMENTO-INSTALACAO.md` | **O documento entregue ao cliente.** Passo a passo manual, com os scripts como atalho |
| `montar-kit.ps1` | Gera o ZIP (nosso lado, não vai para o cliente) |
| `env.modelo` | Modelo do `.env` de produção |
| `nginx\sgconexos-comum.conf` | Miolo do proxy, compartilhado pelos dois cenários |
| `nginx\sgconexos-http.conf` | Cenário HTTP (rede interna sem certificado) |
| `nginx\sgconexos-https.conf` | Cenário HTTPS (recomendado) |
| `nginx\nginx.conf.exemplo` | `nginx.conf` completo, para instalação nova do nginx |
| `iis\web.config` | Alternativa ao nginx: proxy pelo IIS (URL Rewrite + ARR). Seção 5.7 do procedimento |
| `iis\configurar-iis.ps1` | Configura o IIS inteiro com o `web.config` acima, testa e fecha a porta 3000. Também vai no `setup.exe` (`<pasta>\iis\`); é o Anexo B do `docs/instalacao-producao.md` |
| `scripts\*.ps1` | Instalar, configurar nginx, verificar, atualizar e remover |

## O que não pode ser esquecido ao mexer aqui

Quatro ajustes do nginx não são cosméticos — a seção 5.6 do procedimento
explica cada um ao cliente:

1. `client_max_body_size` — o padrão de 1 MB quebra a importação com **413**.
2. `proxy_read_timeout` — o padrão de 60 s corta importação e exportação.
3. `proxy_buffering off` — evita acumular respostas grandes em disco.
4. `X-Forwarded-Proto` — sem ele o cookie de sessão perde a marca `Secure` em
   HTTPS (`src/lib/auth/sessao.ts` decide isso por `getRequestProtocol()`), e
   nada na tela denuncia.

O `iis\web.config` cobre os mesmos quatro pontos com os nomes do IIS
(`maxAllowedContentLength`, `timeout` e `responseBufferLimit` do ARR,
`HTTP_X_FORWARDED_PROTO`) e mais um específico: a compressão dinâmica do IIS
desligada, porque ela acumula o canal de avisos (`text/event-stream`). O
timeout e o buffer do ARR são de nível de servidor e ficam nos comandos
`appcmd` do cabeçalho do arquivo, não no `web.config`. Mexeu num lado, confira
o outro.

E `HOST=127.0.0.1` no `.env`: sem isso a porta da aplicação continua alcançável
pela rede e dá para contornar o nginx. Quem lê essa variável é o
`start-server.mjs`.

## Relação com o instalador

| | `setup.exe` | Kit manual |
|---|---|---|
| Publicação | Node atende a rede direto (porta 3000) | nginx na frente (80/443) |
| HTTPS | não | sim, com o certificado do cliente |
| Coleta de configuração | assistente gráfico | `.env` editado pela TI |
| Banco | `db-setup.mjs` | `db-setup.mjs` (o mesmo) |
| Serviço | NSSM | NSSM (o mesmo) |
| Requer aprovar `.exe` não assinado | sim | não |
