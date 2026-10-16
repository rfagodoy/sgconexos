<#
  Monta a pasta installer\payload\ com tudo que o instalador empacota:
  app buildado, node_modules de producao, Node 20 (node.exe), nssm.exe, e os
  arquivos de banco (init.sql + migrations). Rode a partir da raiz do projeto:

      pwsh installer\montar-payload.ps1

  Depois compile o instalador:
      & "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" installer\sgconexos.iss

  Requer internet no PC de build (baixa Node 20 e NSSM uma vez, guarda em
  installer\bin\).
#>
$ErrorActionPreference = "Stop"
$raiz     = Split-Path -Parent $PSScriptRoot
$inst     = $PSScriptRoot
$payload  = Join-Path $inst "payload"
$bin      = Join-Path $inst "bin"
$nodeVer  = "v20.18.1"   # Node 20 LTS embutido
$nodeUrl  = "https://nodejs.org/dist/$nodeVer/win-x64/node.exe"
$nssmUrl  = "https://nssm.cc/release/nssm-2.24.zip"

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

Write-Host "== 3/5  Baixar Node 20 e NSSM (cache em bin\) ==" -ForegroundColor Cyan
New-Item -ItemType Directory -Path $bin -Force | Out-Null
$nodeExe = Join-Path $bin "node.exe"
if (-not (Test-Path $nodeExe)) {
  Write-Host "  baixando $nodeUrl"
  Invoke-WebRequest -Uri $nodeUrl -OutFile $nodeExe
}
$nssmExe = Join-Path $bin "nssm.exe"
if (-not (Test-Path $nssmExe)) {
  Write-Host "  baixando $nssmUrl"
  $zip = Join-Path $bin "nssm.zip"
  Invoke-WebRequest -Uri $nssmUrl -OutFile $zip
  Expand-Archive $zip -DestinationPath (Join-Path $bin "nssm-tmp") -Force
  Copy-Item (Join-Path $bin "nssm-tmp\nssm-2.24\win64\nssm.exe") $nssmExe
  Remove-Item $zip, (Join-Path $bin "nssm-tmp") -Recurse -Force
}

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
Copy-Item $nodeExe $payload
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

$mb = "{0:N0}" -f ((Get-ChildItem $payload -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
Write-Host "== 5/5  Pronto: payload\ montado (~$mb MB) ==" -ForegroundColor Green
Write-Host "Compile:  ISCC.exe installer\sgconexos.iss" -ForegroundColor Green
