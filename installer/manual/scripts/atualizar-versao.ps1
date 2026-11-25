<#
  SGConexos - Atualizacao de versao (instalacao manual).

      powershell -ExecutionPolicy Bypass -File atualizar-versao.ps1
      powershell -ExecutionPolicy Bypass -File atualizar-versao.ps1 -BackupFeito

  Rode a partir do kit da NOVA versao. Preserva .env e logs; substitui a
  aplicacao; aplica as migrations pendentes; reinicia o servico.

  ATENCAO: nao existe rollback de migration. A recuperacao e restaurar o backup
  do banco - por isso o backup e cobrado antes de comecar.
#>
param(
  [string]$Destino = "C:\SGConexos",
  [string]$Servico = "SGConexos",
  [switch]$BackupFeito,
  [switch]$SemCopiaDeSeguranca
)
$ErrorActionPreference = "Stop"
$kit = Split-Path -Parent $PSScriptRoot
$origem = Join-Path $kit "app"

function Etapa($t) { Write-Host "`n== $t ==" -ForegroundColor Cyan }
function Falhar($m) { Write-Host "`nERRO: $m" -ForegroundColor Red; exit 1 }
# Permissoes, conta do servico e chaves do .env (1.4.28) - o mesmo arquivo que
# a instalacao usa.
. (Join-Path $PSScriptRoot "seguranca-comum.ps1")

$admin = ([Security.Principal.WindowsPrincipal] `
  [Security.Principal.WindowsIdentity]::GetCurrent()
).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Falhar "Rode este script como Administrador." }
if (-not (Test-Path $origem)) { Falhar "Pasta 'app' nao encontrada em $kit." }
if (-not (Test-Path (Join-Path $Destino ".env"))) {
  Falhar "Nao encontrei $Destino\.env - isto nao parece uma instalacao existente."
}

# Duas condicoes antes de mexer em qualquer coisa. -BackupFeito pula a pergunta
# (para execucao desatendida) assumindo que quem passou o parametro respondeu
# "sim" as duas.
if (-not $BackupFeito) {
  Write-Host "`nAntes de continuar, confirme as DUAS condicoes:" -ForegroundColor Yellow
  Write-Host "  1) O backup do banco foi feito AGORA, antes desta atualizacao:" -ForegroundColor Yellow
  Write-Host "       BACKUP DATABASE [sgconexos] TO DISK = 'C:\Backups\sgconexos_pre_deploy.bak'" -ForegroundColor DarkGray
  Write-Host "         WITH INIT, CHECKSUM, COMPRESSION;" -ForegroundColor DarkGray
  Write-Host "     Nao existe rollback de migration: a recuperacao e restaurar este backup." -ForegroundColor DarkGray
  Write-Host "  2) NAO ha importacao em massa em andamento no sistema." -ForegroundColor Yellow
  Write-Host "     Parar o servico no meio de uma carga deixa dado parcial." -ForegroundColor DarkGray
  if ((Read-Host "`nDigite SIM para continuar") -ne "SIM") { Falhar "Atualizacao cancelada." }
}

# -- 1. Parar --------------------------------------------------------------
Etapa "1/5  Parando o servico"
$nssm = Join-Path $Destino "nssm.exe"
& $nssm stop $Servico | Out-Null
Start-Sleep -Seconds 3

# -- 2. Copia de seguranca dos arquivos --------------------------------------
if (-not $SemCopiaDeSeguranca) {
  Etapa "2/5  Copia de seguranca da versao atual"
  $bkp = "$Destino-bkp-" + (Get-Date -Format "yyyyMMdd-HHmmss")
  # A copia leva o .env (senha do banco): a pasta nasce restrita a
  # Administradores e SYSTEM ANTES de receber os arquivos (1.4.28). Copiar a
  # pasta inteira de uma vez faria tudo herdar a permissao aberta do disco.
  New-Item -ItemType Directory -Path $bkp -Force | Out-Null
  try { Set-SgPermissoesPasta $bkp -SoAdministradores }
  catch { Falhar "Nao foi possivel restringir a copia de seguranca $bkp.`n$($_.Exception.Message)" }
  Copy-Item (Join-Path $Destino "*") $bkp -Recurse -Force
  # Os logs sao o que mais pesa e nao servem para voltar atras. Removidos DEPOIS
  # da copia: o -Exclude do Copy-Item nao filtra pastas de forma confiavel.
  $logsBkp = Join-Path $bkp "logs"
  if (Test-Path $logsBkp) { Remove-Item $logsBkp -Recurse -Force }
  Write-Host "  copia em $bkp"
  Write-Host "  (apague quando a nova versao estiver validada)"
} else {
  Etapa "2/5  Copia de seguranca dos arquivos - PULADA (-SemCopiaDeSeguranca)"
}

# -- 3. Substituir a aplicacao -----------------------------------------------
# O .env NAO vem no pacote, entao a configuracao do cliente sobrevive.
Etapa "3/5  Copiando a nova versao"
Copy-Item (Join-Path $origem "*") $Destino -Recurse -Force -Exclude ".env"
$v = (Get-Content (Join-Path $Destino "package.json") -Raw | ConvertFrom-Json).version
Write-Host "  versao instalada: $v"

# Seguranca (1.4.28), reaplicada a cada atualizacao: permissoes da pasta, de
# logs\, tmp\ e do .env; chaves novas do .env; servico como Servico Local.
$envDestino = Join-Path $Destino ".env"
try {
  Set-SgPermissoesPasta $Destino
  Set-SgPermissoesEnv $envDestino
  Add-SgChavesEnv $envDestino $Destino
  Set-SgContaServico $Servico
} catch { Falhar "$($_.Exception.Message)`nO servico segue PARADO." }
Write-Host "  permissoes restritas; servico configurado para a conta Servico Local"
$cfgAtual = @{}
foreach ($l in Get-Content $envDestino) {
  if ($l -match '^\s*([A-Z_]+)\s*=\s*(.*)$') { $cfgAtual[$Matches[1]] = $Matches[2].Trim() }
}
Test-SgLoginSa $cfgAtual

# -- 4. Migrations ------------------------------------------------------------
# Idempotente: aplica so o que falta e registra em schema_migrations.
Etapa "4/5  Aplicando mudancas no banco"
Push-Location $Destino
& (Join-Path $Destino "node.exe") "db-setup.mjs"
$rc = $LASTEXITCODE
Pop-Location
if ($rc -ne 0) { Falhar "Falha ao aplicar as migrations (codigo $rc). O servico segue PARADO." }

# -- 5. Subir e conferir ------------------------------------------------------
Etapa "5/5  Reiniciando e conferindo"
& $nssm start $Servico | Out-Null
$porta = "3000"
foreach ($l in Get-Content (Join-Path $Destino ".env")) {
  if ($l -match '^\s*PORT\s*=\s*(\S+)') { $porta = $Matches[1] }
}
$ok = $false
foreach ($t in 1..15) {
  Start-Sleep -Seconds 2
  try {
    $r = Invoke-WebRequest "http://127.0.0.1:$porta/health" -UseBasicParsing -TimeoutSec 5
    if ($r.StatusCode -eq 200) {
      Write-Host ("  /health OK - versao " + ($r.Content | ConvertFrom-Json).version) -ForegroundColor Green
      $ok = $true; break
    }
  } catch { }
}
if (-not $ok) { Falhar "O servico nao respondeu apos a atualizacao. Veja $Destino\logs\servico-err.log" }

Write-Host "`n=== Atualizacao concluida (versao $v) ===" -ForegroundColor Green
Write-Host "O nginx nao precisa ser mexido. Confira com 3-verificar.ps1.`n"
