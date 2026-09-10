<#
  SGConexos - Remocao da instalacao manual.

      powershell -ExecutionPolicy Bypass -File desinstalar.ps1
      powershell -ExecutionPolicy Bypass -File desinstalar.ps1 -RemoverNginx

  Remove servico, regras de firewall e arquivos da aplicacao.

  O BANCO DE DADOS NAO E APAGADO - os dados permanecem no SQL Server. Para
  apagar tambem os dados, faca DROP DATABASE manualmente, depois de um backup.

  Por padrao o nginx e PRESERVADO (pode estar servindo outros sistemas da casa).
  Use -RemoverNginx para tirar tambem o servico e a configuracao do sistema.
#>
param(
  [string]$Destino  = "C:\SGConexos",
  [string]$NginxDir = "C:\nginx",
  [string]$Servico  = "SGConexos",
  [switch]$RemoverNginx,
  [switch]$ManterArquivos
)
$ErrorActionPreference = "Continue"

$admin = ([Security.Principal.WindowsPrincipal] `
  [Security.Principal.WindowsIdentity]::GetCurrent()
).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Write-Host "ERRO: rode como Administrador." -ForegroundColor Red; exit 1 }

Write-Host "`nIsto vai remover o servico e os arquivos de $Destino." -ForegroundColor Yellow
Write-Host "O banco de dados NAO sera apagado." -ForegroundColor Yellow
if ((Read-Host "Digite REMOVER para confirmar") -ne "REMOVER") {
  Write-Host "Cancelado."; exit 0
}

$nssm = Join-Path $Destino "nssm.exe"

Write-Host "`n== Servico da aplicacao ==" -ForegroundColor Cyan
if (Get-Service -Name $Servico -ErrorAction SilentlyContinue) {
  if (Test-Path $nssm) {
    & $nssm stop   $Servico | Out-Null
    & $nssm remove $Servico confirm | Out-Null
  } else {
    sc.exe stop $Servico | Out-Null
    sc.exe delete $Servico | Out-Null
  }
  Write-Host "  servico '$Servico' removido"
} else { Write-Host "  servico '$Servico' nao existe" }

Write-Host "`n== nginx ==" -ForegroundColor Cyan
if ($RemoverNginx) {
  if (Get-Service -Name "nginx" -ErrorAction SilentlyContinue) {
    if (Test-Path $nssm) {
      & $nssm stop "nginx" | Out-Null
      & $nssm remove "nginx" confirm | Out-Null
    } else { sc.exe stop nginx | Out-Null; sc.exe delete nginx | Out-Null }
    Write-Host "  servico 'nginx' removido"
  }
  Get-Process nginx -ErrorAction SilentlyContinue | Stop-Process -Force
  foreach ($f in @("sgconexos.conf", "sgconexos-comum.conf")) {
    $c = Join-Path $NginxDir "conf\$f"
    if (Test-Path $c) { Remove-Item $c -Force; Write-Host "  removido conf\$f" }
  }
  Write-Host "  ATENCAO: os binarios do nginx em $NginxDir foram MANTIDOS." -ForegroundColor Yellow
  Write-Host "  Se o nginx era so para este sistema, apague a pasta manualmente."
} else {
  Write-Host "  preservado (use -RemoverNginx para remover tambem)"
  Write-Host "  lembre-se de tirar 'include sgconexos.conf;' do nginx.conf e recarregar:"
  Write-Host "      $NginxDir\nginx.exe -s reload -p `"$NginxDir`""
}

Write-Host "`n== Firewall ==" -ForegroundColor Cyan
foreach ($n in @("SGConexos (nginx TCP 80)", "SGConexos (nginx TCP 443)", "Sistema de Gestao de Conexos")) {
  $r = Get-NetFirewallRule -DisplayName $n -ErrorAction SilentlyContinue
  if ($r) { $r | Remove-NetFirewallRule; Write-Host "  regra removida: $n" }
}

Write-Host "`n== Arquivos ==" -ForegroundColor Cyan
if ($ManterArquivos) {
  Write-Host "  mantidos em $Destino (-ManterArquivos)"
} elseif (Test-Path $Destino) {
  # Os logs podem ser necessarios para investigar depois; ficam de fora.
  $guarda = "$Destino-logs-" + (Get-Date -Format "yyyyMMdd-HHmmss")
  if (Test-Path (Join-Path $Destino "logs")) {
    Move-Item (Join-Path $Destino "logs") $guarda
    Write-Host "  logs preservados em $guarda"
  }
  Remove-Item $Destino -Recurse -Force
  Write-Host "  removido $Destino"
}

Write-Host "`n=== Remocao concluida ===" -ForegroundColor Green
Write-Host "O banco de dados continua no SQL Server, intacto.`n"
