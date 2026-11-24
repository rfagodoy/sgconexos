<#
  Monta o KIT DE INSTALACAO MANUAL entregue ao cliente (ZIP autocontido).

  Rode a partir da raiz do projeto, num PC com internet:

      pwsh installer\manual\montar-kit.ps1

  O que sai:
      installer\manual\Output\sgconexos-manual-<versao>.zip

  Conteudo do ZIP (tudo offline - o servidor do cliente nao precisa de internet):
      PROCEDIMENTO-INSTALACAO.md (+ .pdf, se houver)
      env.modelo
      app\        aplicacao buildada + node_modules + node.exe + nssm.exe + db\
      nginx\      configuracoes do proxy reverso
      nginx-bin\  nginx para Windows (zip oficial)
      iis\        web.config, para quem publica pelo IIS em vez do nginx
      scripts\    1-instalar-app, 2-configurar-nginx, 3-verificar, atualizar, desinstalar,
                  seguranca-comum (permissoes e conta do servico), criar-login-sgconexos.sql
#>
param(
  [string]$NginxVersao = "1.28.0",
  [switch]$PularBuild
)
$ErrorActionPreference = "Stop"
$manual  = $PSScriptRoot
$inst    = Split-Path -Parent $manual
$raiz    = Split-Path -Parent $inst
$payload = Join-Path $inst "payload"
$bin     = Join-Path $inst "bin"

function Etapa($t) { Write-Host "`n== $t ==" -ForegroundColor Cyan }

$versao = (Get-Content (Join-Path $raiz "package.json") -Raw | ConvertFrom-Json).version
$saida  = Join-Path $manual "Output"
$kit    = Join-Path $saida "sgconexos-manual-$versao"

# -- 1. Payload (mesmo do instalador: build + node_modules podado + node + nssm)
if ($PularBuild -and (Test-Path $payload)) {
  Etapa "1/5  Reaproveitando payload existente (-PularBuild)"
} else {
  Etapa "1/5  Montando o payload (build + dependencias)"
  & (Join-Path $inst "montar-payload.ps1")
  if ($LASTEXITCODE -ne 0) { throw "montar-payload.ps1 falhou." }
}
if (-not (Test-Path $payload)) { throw "payload nao encontrado em $payload." }

# -- 2. nginx para Windows (cache em installer\bin) --------------------------
# Vai junto no kit para o servidor do cliente nao depender de internet.
Etapa "2/5  nginx $NginxVersao"
New-Item -ItemType Directory -Path $bin -Force | Out-Null
$nginxZip = Join-Path $bin "nginx-$NginxVersao.zip"
if (-not (Test-Path $nginxZip)) {
  $url = "https://nginx.org/download/nginx-$NginxVersao.zip"
  Write-Host "  baixando $url"
  try { Invoke-WebRequest -Uri $url -OutFile $nginxZip }
  catch {
    Write-Host "  AVISO: download falhou ($($_.Exception.Message))." -ForegroundColor Yellow
    Write-Host "  O kit sera montado SEM o nginx; o cliente precisara baixar em nginx.org." -ForegroundColor Yellow
    $nginxZip = $null
  }
} else { Write-Host "  ja em cache: $(Split-Path -Leaf $nginxZip)" }

# -- 3. Montar a arvore do kit ------------------------------------------------
Etapa "3/5  Montando $kit"
if (Test-Path $kit) { Remove-Item $kit -Recurse -Force }
New-Item -ItemType Directory -Path $kit -Force | Out-Null

# robocopy em vez de Copy-Item: sao ~20 mil arquivos e o Copy-Item leva DEZENAS
# de minutos neles. /MT usa varias threads; /NFL /NDL /NJH /NJS calam a listagem.
# robocopy devolve 0-7 em sucesso (>=8 e erro de verdade) — nao trate como falha.
$rc = Start-Process robocopy -ArgumentList @(
  "`"$payload`"", "`"$(Join-Path $kit "app")`"", "/E", "/MT:16", "/R:1", "/W:1",
  "/NFL", "/NDL", "/NJH", "/NJS", "/NP"
) -Wait -PassThru -NoNewWindow
if ($rc.ExitCode -ge 8) { throw "robocopy falhou ao copiar o payload (codigo $($rc.ExitCode))." }
# O .env e escrito pelo time de TI do cliente a partir do env.modelo. Se alguma
# copia de teste tiver sobrado no payload, ela levaria embora a nossa senha de
# desenvolvimento - por isso removemos explicitamente.
$envVazado = Join-Path $kit "app\.env"
if (Test-Path $envVazado) { Remove-Item $envVazado -Force; Write-Host "  .env de teste removido do pacote" }

Copy-Item (Join-Path $manual "nginx")   (Join-Path $kit "nginx")   -Recurse
Copy-Item (Join-Path $manual "iis")     (Join-Path $kit "iis")     -Recurse
Copy-Item (Join-Path $manual "scripts") (Join-Path $kit "scripts") -Recurse
Copy-Item (Join-Path $manual "env.modelo") $kit
foreach ($doc in @("PROCEDIMENTO-INSTALACAO.md", "PROCEDIMENTO-INSTALACAO.pdf")) {
  $p = Join-Path $manual $doc
  if (Test-Path $p) { Copy-Item $p $kit }
}
if ($nginxZip) {
  New-Item -ItemType Directory -Path (Join-Path $kit "nginx-bin") -Force | Out-Null
  Copy-Item $nginxZip (Join-Path $kit "nginx-bin")
}

# -- 4. Conferencia do pacote -------------------------------------------------
# Barato, e evita entregar um kit sem uma peca essencial.
Etapa "4/5  Conferindo o pacote"
$obrigatorios = @(
  "app\start-server.mjs", "app\db-setup.mjs", "app\node.exe", "app\nssm.exe",
  "app\package.json", "app\dist\server\server.js", "app\db\init.sql",
  "app\db\seed-config.sql",
  "app\conferir-cadastros.mjs", "app\backup-rotina.mjs",
  "nginx\sgconexos-comum.conf", "nginx\sgconexos-http.conf", "nginx\sgconexos-https.conf",
  "nginx\nginx.conf.exemplo", "iis\web.config", "iis\configurar-iis.ps1", "app\proxy\nginx-sgconexos.ps1", "env.modelo",
  "scripts\1-instalar-app.ps1", "scripts\2-configurar-nginx.ps1", "scripts\3-verificar.ps1",
  "scripts\atualizar-versao.ps1", "scripts\desinstalar.ps1",
  "scripts\seguranca-comum.ps1", "scripts\criar-login-sgconexos.sql",
  "PROCEDIMENTO-INSTALACAO.md"
)
$faltando = $obrigatorios | Where-Object { -not (Test-Path (Join-Path $kit $_)) }
if ($faltando) { throw ("Faltam no kit: " + ($faltando -join ", ")) }
$migs = (Get-ChildItem (Join-Path $kit "app\db\migrations") -Filter *.sql).Count
Write-Host "  $migs migrations empacotadas"
$itens = (Select-String -Path (Join-Path $kit "app\db\seed-config.sql") -Pattern "^  INSERT INTO").Count
Write-Host "  $itens cadastros basicos empacotados"
Write-Host "  todas as pecas presentes"

# -- 5. Compactar -------------------------------------------------------------
Etapa "5/5  Compactando"
$zip = "$kit.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
# tar.exe (bsdtar, nativo no Windows 10+) em vez de Compress-Archive: com as
# ~20 mil entradas do node_modules o Compress-Archive leva DEZENAS de minutos
# (ou nunca termina); o tar faz em segundos. Compress-Archive fica de reserva
# para um Windows sem tar.
# Compacta a pasta INTEIRA, nao o conteudo dela: o cliente extrai e ganha uma
# unica pasta "sgconexos-manual-<versao>", em vez de quatro pastas soltas.
$tar = Get-Command tar.exe -ErrorAction SilentlyContinue
if ($tar) {
  & $tar.Source -a -c -f $zip -C $saida (Split-Path -Leaf $kit)
  if ($LASTEXITCODE -ne 0) { throw "tar falhou ao compactar (codigo $LASTEXITCODE)." }
} else {
  Write-Host "  tar.exe ausente - usando Compress-Archive (lento, pode levar dezenas de minutos)"
  Compress-Archive -Path $kit -DestinationPath $zip -CompressionLevel Optimal
}
$mb = "{0:N0}" -f ((Get-Item $zip).Length / 1MB)

Write-Host "`n=== Kit pronto ===" -ForegroundColor Green
Write-Host "  $zip  (~$mb MB)" -ForegroundColor Green
Write-Host "  versao $versao$(if ($nginxZip) { ", com nginx $NginxVersao embutido" } else { ", SEM nginx" })`n"
