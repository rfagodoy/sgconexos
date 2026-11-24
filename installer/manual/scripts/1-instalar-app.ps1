<#
  SGConexos - Passo 1: instalar a aplicacao e registrar o servico do Windows.

  Faz exatamente os passos descritos na secao 4 do PROCEDIMENTO-INSTALACAO.md.
  Nada aqui e opaco: cada acao esta comentada e pode ser feita a mao.

      powershell -ExecutionPolicy Bypass -File 1-instalar-app.ps1
      powershell -ExecutionPolicy Bypass -File 1-instalar-app.ps1 -Destino "D:\SGConexos"

  Requer PowerShell como Administrador (registra servico do Windows).
  NAO abre porta no firewall: quem atende a rede e o nginx (passo 2).
#>
param(
  [string]$Destino = "C:\SGConexos",
  [string]$Servico = "SGConexos"
)
$ErrorActionPreference = "Stop"
$kit = Split-Path -Parent $PSScriptRoot
$origem = Join-Path $kit "app"

function Etapa($t) { Write-Host "`n== $t ==" -ForegroundColor Cyan }
function Falhar($m) { Write-Host "`nERRO: $m" -ForegroundColor Red; exit 1 }
# Permissoes, conta do servico e chaves do .env (1.4.28) - o mesmo arquivo que
# a atualizacao usa.
. (Join-Path $PSScriptRoot "seguranca-comum.ps1")

# ── 0. Pre-condicoes ─────────────────────────────────────────────────────────
$admin = ([Security.Principal.WindowsPrincipal] `
  [Security.Principal.WindowsIdentity]::GetCurrent()
).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Falhar "Rode este script como Administrador." }
if (-not (Test-Path $origem)) { Falhar "Pasta 'app' nao encontrada em $kit." }

# O .env e escrito PELO TIME DE TI antes deste passo (a partir de env.modelo).
# Procuramos primeiro dentro de app\, depois na raiz do kit e, por ultimo, na
# pasta do sistema: a copia do kit e apagada depois de usada (1.4.28), entao
# rodar este script de novo reaproveita o .env ja instalado.
$env_ = @((Join-Path $origem ".env"), (Join-Path $kit ".env"), (Join-Path $Destino ".env")) |
        Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $env_) {
  Falhar @"
Arquivo .env nao encontrado.
Copie 'env.modelo' para '$origem\.env', preencha os dados do SQL Server e
rode este script de novo. Veja a secao 3 do PROCEDIMENTO-INSTALACAO.md.
"@
}

# Le PORT e HEAP_MB do .env (precisamos deles para o servico e para o teste).
$cfg = @{}
foreach ($l in Get-Content $env_) {
  $t = $l.Trim()
  if (-not $t -or $t.StartsWith("#")) { continue }
  $i = $t.IndexOf("=")
  if ($i -lt 1) { continue }
  $cfg[$t.Substring(0, $i).Trim()] = $t.Substring($i + 1).Trim()
}
$porta = if ($cfg["PORT"]) { $cfg["PORT"] } else { "3000" }
$heap  = if ($cfg["HEAP_MB"]) { $cfg["HEAP_MB"] } else { "8192" }
foreach ($k in @("SQLSERVER_DATABASE", "SQLSERVER_USER", "SQLSERVER_PASSWORD")) {
  if (-not $cfg[$k]) { Falhar "Falta $k no .env - o servico nao subiria." }
}
if ($cfg["SQLSERVER_PASSWORD"] -eq "TROCAR_PELA_SENHA_REAL") {
  Falhar "A senha do banco no .env ainda e o texto de exemplo. Preencha a senha real."
}
Test-SgLoginSa $cfg

# ── 1. Copiar os arquivos ────────────────────────────────────────────────────
# Se ja existe uma instalacao rodando, PARAR ANTES de copiar: o node.exe fica em
# uso pelo servico e a copia falharia no meio, deixando a pasta misturada.
if (Get-Service -Name $Servico -ErrorAction SilentlyContinue) {
  Write-Host "`nInstalacao anterior detectada - parando o servico antes de copiar" -ForegroundColor Yellow
  $nssmAntigo = Join-Path $Destino "nssm.exe"
  if (Test-Path $nssmAntigo) { & $nssmAntigo stop $Servico | Out-Null }
  else { sc.exe stop $Servico | Out-Null }
  Start-Sleep -Seconds 3
}

Etapa "1/5  Copiando a aplicacao para $Destino"
New-Item -ItemType Directory -Path $Destino -Force | Out-Null
# Permissoes ANTES de copiar (1.4.28): os arquivos ja nascem herdando a pasta
# restrita (ver seguranca-comum.ps1). Reaplicadas a cada instalacao.
try { Set-SgPermissoesPasta $Destino }
catch { Falhar "Nao foi possivel restringir as permissoes de $Destino.`n$($_.Exception.Message)" }
# O .env fica de fora desta copia: ele vai em separado, ja protegido.
Copy-Item (Join-Path $origem "*") $Destino -Recurse -Force -Exclude ".env"
$envDestino = Join-Path $Destino ".env"
$envNoKit = (Resolve-Path $env_).Path -ne $envDestino

# O .env guarda a senha do banco: so Administradores, SYSTEM e a conta do
# servico (Servico Local, so leitura). O arquivo de destino e restringido
# ANTES de receber o conteudo.
try {
  if ($envNoKit) { Copy-SgEnvProtegido $env_ $envDestino }
  else { Set-SgPermissoesEnv $envDestino }
  Add-SgChavesEnv $envDestino $Destino
} catch { Falhar "Nao foi possivel proteger o .env em $envDestino.`n$($_.Exception.Message)" }
Write-Host "  arquivos copiados; .env restrito a Administradores, SYSTEM e Servico Local (leitura)"

# A copia preenchida que ficou no kit tem a senha do banco e e APAGADA
# (1.4.28): o kit costuma ficar numa pasta temporaria ou compartilhada, com
# permissao aberta. A unica copia passa a ser a da pasta do sistema.
if ($envNoKit) {
  Remove-Item $env_ -Force
  Write-Host "  .env preenchido APAGADO do kit ($env_)." -ForegroundColor Yellow
  Write-Host "  A unica copia agora e $envDestino" -ForegroundColor Yellow
}

# ── 2. Preparar o banco ──────────────────────────────────────────────────────
# Cria o banco se nao existir, aplica o schema numa base nova e roda as
# migrations pendentes. Idempotente: pode rodar de novo sem estragar nada.
Etapa "2/5  Preparando o banco de dados"
$node = Join-Path $Destino "node.exe"
if (-not (Test-Path $node)) { Falhar "node.exe nao veio no pacote ($Destino)." }
Push-Location $Destino
& $node "db-setup.mjs"
$rc = $LASTEXITCODE
Pop-Location
if ($rc -ne 0) {
  Falhar @"
Falha ao preparar o banco (codigo $rc). Verifique no .env:
  - SQLSERVER_HOST / SQLSERVER_PORT alcancaveis a partir deste servidor;
  - autenticacao SQL Server (modo misto) habilitada e TCP/IP ligado;
  - o login dedicado com db_owner no banco (scripts\criar-login-sgconexos.sql);
    com o banco criado pelo DBA, SQLSERVER_CRIAR_BANCO=false.
O .env usado esta em $envDestino (a copia do kit ja foi apagada).
"@
}

# ── 3. Registrar o servico do Windows (NSSM) ─────────────────────────────────
# Sem servico o sistema nao sobe no boot, nao reinicia em queda e morre quando
# o administrador faz logoff.
Etapa "3/5  Registrando o servico '$Servico'"
$nssm = Join-Path $Destino "nssm.exe"
if (-not (Test-Path $nssm)) { Falhar "nssm.exe nao veio no pacote ($Destino)." }
if (Get-Service -Name $Servico -ErrorAction SilentlyContinue) {
  Write-Host "  servico ja existe - parando e reconfigurando"
  & $nssm stop   $Servico | Out-Null
  & $nssm remove $Servico confirm | Out-Null
  Start-Sleep -Seconds 2
}
& $nssm install $Servico $node (Join-Path $Destino "start-server.mjs") | Out-Null
& $nssm set $Servico AppDirectory  $Destino | Out-Null
& $nssm set $Servico DisplayName   "Sistema de Gestao de Conexos" | Out-Null
& $nssm set $Servico Description   "Servidor do Sistema de Gestao de Conexos" | Out-Null
& $nssm set $Servico Start         SERVICE_AUTO_START | Out-Null
# Heap direto no Node. __SG_HEAP_RAISED evita que o start-server.mjs relance o
# processo por conta propria - sob servico, o relancamento confunde o NSSM.
& $nssm set $Servico AppEnvironmentExtra `
    "NODE_OPTIONS=--max-old-space-size=$heap" "__SG_HEAP_RAISED=1" | Out-Null
& $nssm set $Servico AppExit Default Restart | Out-Null
& $nssm set $Servico AppRestartDelay 5000 | Out-Null
& $nssm set $Servico AppStdout (Join-Path $Destino "logs\servico-out.log") | Out-Null
& $nssm set $Servico AppStderr (Join-Path $Destino "logs\servico-err.log") | Out-Null
& $nssm set $Servico AppRotateFiles 1 | Out-Null
& $nssm set $Servico AppRotateBytes 10485760 | Out-Null
# Conta do servico: Servico Local, e nao Sistema Local (1.4.28).
try { Set-SgContaServico $Servico }
catch { Falhar $_.Exception.Message }
Write-Host "  servico configurado para a conta Servico Local (NT AUTHORITY\LocalService)"

# ── 4. Iniciar ───────────────────────────────────────────────────────────────
Etapa "4/5  Iniciando o servico"
& $nssm start $Servico | Out-Null

# ── 5. Conferir ──────────────────────────────────────────────────────────────
# Testa em 127.0.0.1 de proposito: com HOST=127.0.0.1 no .env (o correto atras
# do nginx), este e o unico endereco que responde.
Etapa "5/5  Conferindo"
$ok = $false
foreach ($tentativa in 1..15) {
  Start-Sleep -Seconds 2
  try {
    $r = Invoke-WebRequest "http://127.0.0.1:$porta/health" -UseBasicParsing -TimeoutSec 5
    if ($r.StatusCode -eq 200) {
      $v = ($r.Content | ConvertFrom-Json).version
      Write-Host "  /health respondeu 200 - versao $v" -ForegroundColor Green
      $ok = $true; break
    }
  } catch { }
}
if (-not $ok) {
  Falhar @"
O servico nao respondeu em http://127.0.0.1:$porta/health apos 30s.
Veja o motivo em: $Destino\logs\servico-err.log
"@
}

Write-Host "`n=== Passo 1 concluido ===" -ForegroundColor Green
Write-Host "A aplicacao esta no ar em 127.0.0.1:$porta (somente local, por enquanto)."
Write-Host "Proximo: 2-configurar-nginx.ps1 - e o nginx que atende a rede.`n"
