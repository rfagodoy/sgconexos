<#
  Monta a pasta installer\payload\ com tudo que o instalador empacota:
  app buildado, node_modules de producao, Node 24 (node.exe), nssm.exe, e os
  arquivos de banco (init.sql + migrations). Rode a partir da raiz do projeto:

      pwsh installer\montar-payload.ps1

  Depois compile o instalador:
      & "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" installer\sgconexos.iss

  Requer internet no PC de build (baixa o Node e o NSSM uma vez, guarda em
  installer\bin\).
#>
$ErrorActionPreference = "Stop"
$raiz     = Split-Path -Parent $PSScriptRoot
$inst     = $PSScriptRoot
$payload  = Join-Path $inst "payload"
$bin      = Join-Path $inst "bin"
# Node 24 LTS, o mesmo do desenvolvimento. Ate a 1.2.0 era o 20, e as
# dependencias atualizadas na 1.2 (tedious 20, TanStack Start) exigem 22 ou
# mais: o instalador parou no cliente. `npm run check:node` confere.
$nodeVer  = "v24.15.0"
$nodeUrl  = "https://nodejs.org/dist/$nodeVer/win-x64/node.exe"
$nssmUrl  = "https://nssm.cc/release/nssm-2.24.zip"
# SHA-256 FIXADOS dos executaveis que vao para o cliente (1.4.28). Um download
# trocado no caminho (espelho, proxy, cache adulterado) passaria a rodar como
# servico na casa do cliente; com o hash conferido, a montagem PARA.
#   node.exe: o da linha "win-x64/node.exe" de
#             https://nodejs.org/dist/v24.15.0/SHASUMS256.txt
#   nssm.exe: o win64\nssm.exe do nssm-2.24.zip oficial (o mesmo que esta no
#             cache de bin\ desde as primeiras versoes).
# Ao trocar $nodeVer, troque o hash junto - copie-o do SHASUMS256.txt da versao.
$nodeSha  = "3331E1FFE19874215472217C5E94F5A0C6D8E18C4AC7111D3937AA0AD5E9B4A5"
$nssmSha  = "F689EE9AF94B00E9E3F0BB072B34CAAF207F32DCB4F5782FC9CA351DF9A06C97"

# Confere o hash; arquivo que nao bate e APAGADO (nao fica no cache para a
# proxima montagem) e a montagem para.
function Assert-HashArquivo([string]$Arquivo, [string]$Esperado) {
  $real = (Get-FileHash $Arquivo -Algorithm SHA256).Hash
  if ($real -ne $Esperado) {
    Remove-Item $Arquivo -Force
    throw "SHA-256 de $(Split-Path -Leaf $Arquivo) NAO confere (esperado $Esperado, veio $real). Arquivo apagado; a montagem parou."
  }
  Write-Host "  SHA-256 conferido: $(Split-Path -Leaf $Arquivo)"
}

Write-Host "== 1/5  Build de producao ==" -ForegroundColor Cyan
Push-Location $raiz
npm run build
Pop-Location

Write-Host "== 2/5  node_modules de producao (npm ci --omit=dev) ==" -ForegroundColor Cyan
$prod = Join-Path $inst "_prod"
if (Test-Path $prod) { Remove-Item $prod -Recurse -Force }
New-Item -ItemType Directory -Path $prod | Out-Null
Copy-Item (Join-Path $raiz "package.json") $prod
Copy-Item (Join-Path $raiz "package-lock.json") $prod
Push-Location $prod
npm ci --omit=dev --ignore-scripts
Pop-Location

Write-Host "== 3/5  Baixar Node $nodeVer e NSSM (cache em bin\) ==" -ForegroundColor Cyan
New-Item -ItemType Directory -Path $bin -Force | Out-Null
# O cache leva a versao no nome: com "node.exe" fixo, trocar $nodeVer nao
# baixava nada e o pacote seguia com o Node antigo do cache.
$nodeExe = Join-Path $bin "node-$nodeVer.exe"
if (-not (Test-Path $nodeExe)) {
  Write-Host "  baixando $nodeUrl"
  Invoke-WebRequest -Uri $nodeUrl -OutFile $nodeExe
}
# Confere SEMPRE, inclusive o que ja estava no cache.
Assert-HashArquivo $nodeExe $nodeSha
$nssmExe = Join-Path $bin "nssm.exe"
if (-not (Test-Path $nssmExe)) {
  Write-Host "  baixando $nssmUrl"
  $zip = Join-Path $bin "nssm.zip"
  Invoke-WebRequest -Uri $nssmUrl -OutFile $zip
  Expand-Archive $zip -DestinationPath (Join-Path $bin "nssm-tmp") -Force
  Copy-Item (Join-Path $bin "nssm-tmp\nssm-2.24\win64\nssm.exe") $nssmExe
  Remove-Item $zip, (Join-Path $bin "nssm-tmp") -Recurse -Force
}
Assert-HashArquivo $nssmExe $nssmSha

Write-Host "== 4/5  Montar payload\ ==" -ForegroundColor Cyan
if (Test-Path $payload) { Remove-Item $payload -Recurse -Force }
New-Item -ItemType Directory -Path $payload | Out-Null
# App e runtime
Copy-Item (Join-Path $raiz "dist")            (Join-Path $payload "dist") -Recurse
Copy-Item (Join-Path $prod "node_modules")    (Join-Path $payload "node_modules") -Recurse
Copy-Item (Join-Path $raiz "start-server.mjs") $payload
Copy-Item (Join-Path $raiz "package.json")     $payload
Copy-Item (Join-Path $inst "db-setup.mjs")     $payload
Copy-Item (Join-Path $inst "conferir-cadastros.mjs") $payload
Copy-Item (Join-Path $inst "backup-rotina.mjs") $payload
Copy-Item (Join-Path $inst "redefinir-senha-admin.mjs") $payload
# Conferencia da instalacao (1.4.28): vai junto, para a TI rodar da propria pasta.
Copy-Item (Join-Path $inst "verificar-instalacao.ps1") $payload
# Publicacao pelo IIS (1.4.11): web.config + configurar-iis.ps1. O setup.exe
# instala em <pasta>\iis\ e o documento Instalacao em Producao (Anexo B) manda rodar o script de la.
Copy-Item (Join-Path $inst "manual\iis") (Join-Path $payload "iis") -Recurse
# Conferencia/ajuste do nginx que publica o sistema (1.4.12). O setup.exe roda
# proxy\nginx-sgconexos.ps1 ao final; a TI pode rodar a mao.
Copy-Item (Join-Path $inst "proxy") (Join-Path $payload "proxy") -Recurse
Copy-Item $nodeExe (Join-Path $payload "node.exe")
Copy-Item $nssmExe $payload
# Banco: init.sql + migrations (db-setup.mjs procura em db\)
$dbDst = Join-Path $payload "db"
New-Item -ItemType Directory -Path (Join-Path $dbDst "migrations") | Out-Null
Copy-Item (Join-Path $raiz "src\db\init.sql") $dbDst
Copy-Item (Join-Path $raiz "src\db\migrations\*.sql") (Join-Path $dbDst "migrations")
# Cadastros basicos (funcoes com 'considerar', situacoes, indices, moedas...).
# Sem este arquivo o cliente instala e encontra as listas de Cadastros VAZIAS.
$seedCfg = Join-Path $raiz "src\db\seed-config.sql"
if (-not (Test-Path $seedCfg)) { throw "seed-config.sql nao existe. Rode: npm run gen:seed-config" }
Copy-Item $seedCfg $dbDst

# Poda de pacotes de BUILD que o @tanstack/react-start lista como dependencia
# normal, mas que o runtime compilado (dist\) NAO usa. Testado: o servidor sobe e
# renderiza igual sem eles (economia ~70 MB). Remover so o que e comprovadamente
# de build — mssql/bcryptjs/exceljs/nodemailer/react-dom/tanstack-runtime ficam.
Write-Host "     podando pacotes de build do node_modules..."
$nmDst = Join-Path $payload "node_modules"
$buildOnly = @(
  "vite","tsx","prettier","vitefu","esbuild","rollup","tailwindcss",
  "lightningcss","lightningcss-win32-x64-msvc","tw-animate-css",
  "@tanstack\router-generator","@tanstack\start-plugin-core","@tanstack\router-plugin",
  "@tailwindcss","@esbuild","@rollup","@vitejs"
)
foreach ($p in $buildOnly) {
  $full = Join-Path $nmDst $p
  if (Test-Path $full) { Remove-Item $full -Recurse -Force }
}

Remove-Item $prod -Recurse -Force

# Fumaca com o Node DO PACOTE, nao o da maquina de build: carrega o driver do
# banco e o servidor compilado. Foi o que faltou na 1.2.0 — a maquina de build
# tinha Node 24 e o pacote, Node 20; nada acusou ate o cliente.
Write-Host "     conferindo o pacote com o proprio node.exe..."
Push-Location $payload
& (Join-Path $payload "node.exe") -e "if (typeof Promise.withResolvers !== 'function') throw new Error('Node sem Promise.withResolvers'); require('tedious'); require('mssql'); import('./dist/server/server.js').then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });"
$fumaca = $LASTEXITCODE
Pop-Location
if ($fumaca -ne 0) { throw "o pacote nao carrega com o proprio node.exe (codigo $fumaca)" }

$mb ="{0:N0}" -f ((Get-ChildItem $payload -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
Write-Host "== 5/5  Pronto: payload\ montado (~$mb MB) ==" -ForegroundColor Green
Write-Host "Compile:  ISCC.exe installer\sgconexos.iss" -ForegroundColor Green
