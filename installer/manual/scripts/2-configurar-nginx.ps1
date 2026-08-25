<#
  SGConexos - Passo 2: colocar o nginx na frente da aplicacao.

  Faz os passos da secao 5 do PROCEDIMENTO-INSTALACAO.md: instala o nginx (se
  ainda nao houver), aplica a configuracao do sistema, valida, registra o
  servico do Windows e libera a porta no firewall.

      # HTTPS (recomendado) - edite antes o nginx\sgconexos-https.conf
      powershell -ExecutionPolicy Bypass -File 2-configurar-nginx.ps1 -Modo https

      # HTTP simples, rede interna sem certificado
      powershell -ExecutionPolicy Bypass -File 2-configurar-nginx.ps1 -Modo http

  Requer PowerShell como Administrador.
#>
param(
  [ValidateSet("http", "https")]
  [string]$Modo = "https",
  [string]$NginxDir = "C:\nginx",
  [string]$Servico = "nginx",
  [string]$AppDir = "C:\SGConexos"
)
$ErrorActionPreference = "Stop"
$kit = Split-Path -Parent $PSScriptRoot

function Etapa($t) { Write-Host "`n== $t ==" -ForegroundColor Cyan }
function Falhar($m) { Write-Host "`nERRO: $m" -ForegroundColor Red; exit 1 }
function Aviso($m) { Write-Host "AVISO: $m" -ForegroundColor Yellow }

$admin = ([Security.Principal.WindowsPrincipal] `
  [Security.Principal.WindowsIdentity]::GetCurrent()
).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Falhar "Rode este script como Administrador." }

# -- 1. nginx instalado? ------------------------------------------------------
Etapa "1/6  nginx"
$nginxExe = Join-Path $NginxDir "nginx.exe"
$instalacaoNova = $false
if (-not (Test-Path $nginxExe)) {
  # O kit traz o nginx para Windows justamente para o servidor nao precisar de
  # internet. Se nao veio, o time baixa de nginx.org/en/download.html.
  $zip = Get-ChildItem (Join-Path $kit "nginx-bin") -Filter "nginx-*.zip" `
         -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $zip) {
    Falhar "nginx nao encontrado em $NginxDir e o kit nao traz o instalador. Baixe o nginx para Windows em https://nginx.org/en/download.html, extraia de forma que exista $nginxExe, e rode este script de novo."
  }
  Write-Host "  extraindo $($zip.Name) para $NginxDir"
  $tmp = Join-Path $env:TEMP ("nginx-" + [Guid]::NewGuid().ToString("N"))
  Expand-Archive $zip.FullName -DestinationPath $tmp -Force
  # O zip do nginx tem uma pasta raiz "nginx-1.xx.y"; queremos o conteudo dela.
  $raiz = Get-ChildItem $tmp -Directory | Select-Object -First 1
  New-Item -ItemType Directory -Path $NginxDir -Force | Out-Null
  Copy-Item (Join-Path $raiz.FullName "*") $NginxDir -Recurse -Force
  Remove-Item $tmp -Recurse -Force
  $instalacaoNova = $true
  Write-Host "  nginx instalado em $NginxDir"
} else {
  Write-Host "  ja existe em $NginxDir - a configuracao dos outros sites sera preservada"
}
$confDir = Join-Path $NginxDir "conf"
New-Item -ItemType Directory -Path (Join-Path $NginxDir "logs") -Force | Out-Null

# -- 2. Aplicar a configuracao do sistema -------------------------------------
Etapa "2/6  Configuracao"
$escolhido = Join-Path $kit "nginx\sgconexos-$Modo.conf"
if (-not (Test-Path $escolhido)) { Falhar "Nao achei $escolhido." }

$destinoConf = Join-Path $confDir "sgconexos.conf"
if ((Test-Path $destinoConf) -and -not $instalacaoNova) {
  $bkp = "$destinoConf.bkp-" + (Get-Date -Format "yyyyMMdd-HHmmss")
  Copy-Item $destinoConf $bkp
  Write-Host "  configuracao anterior salva em $(Split-Path -Leaf $bkp)"
}
Copy-Item $escolhido $destinoConf -Force
Copy-Item (Join-Path $kit "nginx\sgconexos-comum.conf") $confDir -Force

if ($Modo -eq "https" -and (Get-Content $destinoConf -Raw) -match "conexos\.empresa\.com\.br") {
  Falhar "O arquivo nginx\sgconexos-https.conf ainda esta com os valores de exemplo. Edite-o ANTES de rodar este script: ajuste os tres pontos marcados <<< AJUSTAR >>> (server_name, ssl_certificate, ssl_certificate_key) e rode de novo. Secao 5.2 do procedimento."
}

# O nginx.conf principal precisa incluir a configuracao do sistema. Numa
# instalacao nova usamos o modelo do kit; num nginx que ja existe NAO mexemos no
# arquivo dos outros sites - so apontamos o que falta.
$nginxConf = Join-Path $confDir "nginx.conf"
if ($instalacaoNova) {
  Copy-Item (Join-Path $kit "nginx\nginx.conf.exemplo") $nginxConf -Force
  Write-Host "  nginx.conf do kit aplicado (instalacao nova)"
} elseif ((Get-Content $nginxConf -Raw) -notmatch "include\s+sgconexos\.conf\s*;") {
  Falhar "Este nginx ja existia e o nginx.conf dele NAO inclui a configuracao do sistema. Nao vamos alterar o arquivo dos outros sites automaticamente: acrescente a linha 'include sgconexos.conf;' dentro do bloco http { } de $nginxConf e rode este script de novo."
} else {
  Write-Host "  nginx.conf ja inclui sgconexos.conf"
}

# -- 3. Validar a configuracao ------------------------------------------------
# nginx -t aponta erro de sintaxe e certificado ilegivel ANTES de subir. Subir
# com configuracao invalida deixaria o sistema fora do ar sem aviso.
Etapa "3/6  Validando (nginx -t)"
& $nginxExe -t -p "$NginxDir" 2>&1 | ForEach-Object { Write-Host "  $_" }
if ($LASTEXITCODE -ne 0) { Falhar "A configuracao do nginx nao passou na validacao (acima)." }

# -- 4. Registrar o servico ---------------------------------------------------
# O nginx para Windows nao se registra como servico sozinho; sem servico ele nao
# sobe no boot e morre no logoff. Usamos o mesmo NSSM da aplicacao.
Etapa "4/6  Servico '$Servico'"
$nssm = Join-Path $AppDir "nssm.exe"
if (-not (Test-Path $nssm)) { $nssm = Join-Path $kit "app\nssm.exe" }
if (-not (Test-Path $nssm)) { Falhar "nssm.exe nao encontrado (nem em $AppDir, nem no kit)." }

if (Get-Service -Name $Servico -ErrorAction SilentlyContinue) {
  Write-Host "  servico ja existe - parando e reconfigurando"
  & $nssm stop $Servico | Out-Null
  & $nssm remove $Servico confirm | Out-Null
  Start-Sleep -Seconds 2
}
# Sobra de execucao manual seguraria a porta 80 e o servico nao subiria.
Get-Process nginx -ErrorAction SilentlyContinue | Stop-Process -Force
& $nssm install $Servico $nginxExe | Out-Null
& $nssm set $Servico AppDirectory  $NginxDir | Out-Null
& $nssm set $Servico AppParameters ('-p "' + $NginxDir + '"') | Out-Null
& $nssm set $Servico DisplayName   "nginx (SGConexos)" | Out-Null
& $nssm set $Servico Description   "Proxy reverso do Sistema de Gestao de Conexos" | Out-Null
& $nssm set $Servico Start         SERVICE_AUTO_START | Out-Null
& $nssm set $Servico AppExit Default Restart | Out-Null
& $nssm set $Servico AppRestartDelay 5000 | Out-Null
# O nginx sobe um processo mestre e um worker. Sem derrubar a arvore inteira, o
# worker fica orfao segurando a porta e o proximo start falha.
& $nssm set $Servico AppKillProcessTree 1 | Out-Null
& $nssm set $Servico AppStdout (Join-Path $NginxDir "logs\servico-out.log") | Out-Null
& $nssm set $Servico AppStderr (Join-Path $NginxDir "logs\servico-err.log") | Out-Null
& $nssm start $Servico | Out-Null

# -- 5. Firewall --------------------------------------------------------------
# Libera SO a porta do nginx. A porta da aplicacao (3000) fica fechada de
# proposito: com HOST=127.0.0.1 no .env ela nem escuta na rede.
Etapa "5/6  Firewall"
$portas = if ($Modo -eq "https") { @(80, 443) } else { @(80) }
foreach ($p in $portas) {
  $nome = "SGConexos (nginx TCP $p)"
  Get-NetFirewallRule -DisplayName $nome -ErrorAction SilentlyContinue |
    Remove-NetFirewallRule -ErrorAction SilentlyContinue
  New-NetFirewallRule -DisplayName $nome -Direction Inbound -Action Allow `
    -Protocol TCP -LocalPort $p | Out-Null
  Write-Host "  porta $p liberada"
}
if (Get-NetFirewallRule -DisplayName "Sistema de Gestao de Conexos" -ErrorAction SilentlyContinue) {
  Aviso "Existe regra de firewall abrindo a porta da aplicacao (de uma instalacao anterior)."
  Aviso "Com o nginx na frente ela nao e mais necessaria - considere remove-la."
}

# -- 6. Conferir --------------------------------------------------------------
Etapa "6/6  Conferindo"
$esquema = if ($Modo -eq "https") { "https" } else { "http" }
$url = "${esquema}://localhost/health"
$ok = $false
foreach ($tentativa in 1..10) {
  Start-Sleep -Seconds 2
  try {
    $r = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 5
    if ($r.StatusCode -eq 200) {
      Write-Host "  $url respondeu 200" -ForegroundColor Green; $ok = $true; break
    }
  } catch {
    # Em HTTPS o certificado e emitido para o nome DNS real, nao para
    # "localhost": erro de certificado AQUI e esperado e prova que o nginx
    # respondeu. A conferencia de verdade e o passo 3, pelo endereco real.
    if ($_.Exception.Message -match "SSL|certificad|confian|trust") {
      Write-Host "  nginx respondeu em HTTPS (certificado nao vale para 'localhost' - normal)" -ForegroundColor Green
      $ok = $true; break
    }
  }
}
if (-not $ok) {
  Aviso "Nao consegui confirmar por $url."
  Aviso "Veja $NginxDir\logs\error.log e $NginxDir\logs\servico-err.log."
}

Write-Host "`n=== Passo 2 concluido ===" -ForegroundColor Green
Write-Host "Proximo: 3-verificar.ps1 -Url <endereco real do sistema>`n"
