<#
  SGConexos - Passo 3: conferir a instalacao de ponta a ponta. NAO altera nada.

      powershell -ExecutionPolicy Bypass -File 3-verificar.ps1 -Url https://conexos.empresa.com.br
      powershell -ExecutionPolicy Bypass -File 3-verificar.ps1 -Url http://servidor -IgnorarCertificado

  Confere, alem do obvio (servicos no ar), as tres coisas que costumam passar
  despercebidas numa instalacao atras de proxy:
    - a porta da aplicacao NAO esta exposta na rede (senao da para contornar o
      nginx, e com ele o HTTPS e as regras de acesso);
    - o nginx repassa X-Forwarded-Proto (sem ele o cookie de sessao vai sem a
      marca Secure mesmo em HTTPS, e nada na tela denuncia);
    - o limite de envio foi ampliado (o padrao de 1 MB quebra a importacao).
#>
param(
  [Parameter(Mandatory = $true)][string]$Url,
  [string]$AppDir   = "C:\SGConexos",
  [string]$NginxDir = "C:\nginx",
  [switch]$IgnorarCertificado
)
$ok = 0; $falhas = 0; $avisos = 0
function Checar($nome, $cond, $detalhe = "") {
  if ($cond) { Write-Host ("  [OK]    {0} {1}" -f $nome, $detalhe) -ForegroundColor Green; $script:ok++ }
  else { Write-Host ("  [FALHA] {0} {1}" -f $nome, $detalhe) -ForegroundColor Red; $script:falhas++ }
}
function Alertar($nome, $detalhe = "") {
  Write-Host ("  [AVISO] {0} {1}" -f $nome, $detalhe) -ForegroundColor Yellow; $script:avisos++
}

if ($IgnorarCertificado) {
  # So para o teste: aceita certificado que o servidor ainda nao confia (comum
  # com certificado corporativo recem-instalado).
  [System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
  [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
}
$Url = $Url.TrimEnd("/")

Write-Host "`n=== Verificacao da instalacao do SGConexos ===`n" -ForegroundColor Cyan

# -- 1. Servicos --------------------------------------------------------------
Write-Host "1. Servicos do Windows"
foreach ($n in @("SGConexos", "nginx")) {
  $s = Get-Service -Name $n -ErrorAction SilentlyContinue
  Checar "Servico '$n' existe" ($null -ne $s)
  if ($s) {
    Checar "  '$n' em execucao" ($s.Status -eq "Running") ("- " + $s.Status)
    Checar "  '$n' com inicio automatico" ($s.StartType -eq "Automatic") ("- " + $s.StartType)
  }
}

# -- 2. Aplicacao (direto, sem passar pelo nginx) -----------------------------
Write-Host "`n2. Aplicacao"
$porta = "3000"
$envFile = Join-Path $AppDir ".env"
$hostEnv = ""
if (Test-Path $envFile) {
  foreach ($l in Get-Content $envFile) {
    if ($l -match '^\s*PORT\s*=\s*(\S+)') { $porta = $Matches[1] }
    if ($l -match '^\s*HOST\s*=\s*(\S+)') { $hostEnv = $Matches[1] }
  }
}
Checar ".env presente" (Test-Path $envFile) ("- " + $envFile)
try {
  $h = Invoke-WebRequest "http://127.0.0.1:$porta/health" -UseBasicParsing -TimeoutSec 8
  $v = ($h.Content | ConvertFrom-Json).version
  Checar "Aplicacao responde em 127.0.0.1:$porta" ($h.StatusCode -eq 200) ("- versao " + $v)
} catch { Checar "Aplicacao responde em 127.0.0.1:$porta" $false ("- " + $_.Exception.Message) }

# A porta da aplicacao nao pode ser alcancavel pelo IP da rede: se for, qualquer
# estacao acessa o sistema por HTTP puro, sem passar pelo nginx.
$ipRede = (Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -ne "127.0.0.1" -and $_.PrefixOrigin -ne "WellKnown" } |
  Select-Object -First 1).IPAddress
if ($ipRede) {
  $exposta = Test-NetConnection -ComputerName $ipRede -Port ([int]$porta) `
             -InformationLevel Quiet -WarningAction SilentlyContinue
  Checar "Porta $porta NAO exposta na rede ($ipRede)" (-not $exposta) `
    $(if ($exposta) { "- defina HOST=127.0.0.1 no .env e reinicie o servico" } else { "" })
} else {
  Alertar "Nao identifiquei o IP de rede para testar a exposicao da porta $porta"
}
Checar "HOST=127.0.0.1 no .env" ($hostEnv -eq "127.0.0.1") `
  $(if ($hostEnv) { "- valor atual: $hostEnv" } else { "- ausente" })

# Seguranca da instalacao (1.4.28): conta do servico, quem le o .env, login do banco.
$conta = (Get-CimInstance Win32_Service -Filter "Name='SGConexos'" -ErrorAction SilentlyContinue).StartName
Checar "Servico roda como Servico Local" ($conta -eq "NT AUTHORITY\LocalService") ("- conta: " + $conta)
# Sem "Executar como administrador" o Windows nega a leitura do .env, das
# permissoes e da pasta de logs (de proposito, desde a 1.4.28): as conferencias
# abaixo dariam falso resultado.
$ehAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Checar "PowerShell aberto como administrador" $ehAdmin $(if (-not $ehAdmin) { "- feche e abra de novo com 'Executar como administrador'" } else { "" })
if (Test-Path $envFile) {
  $amplas = @("S-1-1-0", "S-1-5-11", "S-1-5-32-545")   # Todos, Usuarios autenticados, Usuarios
  # Sem conseguir LER as permissoes ou o .env nao da para afirmar nada: e falha, nao OK.
  try {
    $abertas = (Get-Acl $envFile -ErrorAction Stop).Access | Where-Object {
      try { $amplas -contains $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value }
      catch { $false }
    }
    Checar ".env NAO legivel por usuarios comuns" (-not $abertas)
  } catch {
    Checar ".env NAO legivel por usuarios comuns" $false "- nao foi possivel ler as permissoes (rode como administrador)"
  }
  $usuarioDb = ""
  try {
    foreach ($l in (Get-Content $envFile -ErrorAction Stop)) { if ($l -match '^\s*SQLSERVER_USER\s*=\s*(\S+)') { $usuarioDb = $Matches[1] } }
    if ($usuarioDb) { Checar "Login do banco nao e o 'sa'" ($usuarioDb -ine "sa") ("- " + $usuarioDb) }
    else { Checar "Login do banco nao e o 'sa'" $false "- SQLSERVER_USER ausente no .env" }
  } catch {
    Checar "Login do banco nao e o 'sa'" $false "- nao foi possivel ler o .env (rode como administrador)"
  }
}

# -- 3. Configuracao do nginx -------------------------------------------------
Write-Host "`n3. Configuracao do nginx"
$comum = Join-Path $NginxDir "conf\sgconexos-comum.conf"
$site  = Join-Path $NginxDir "conf\sgconexos.conf"
Checar "sgconexos.conf aplicado" (Test-Path $site) ("- " + $site)
Checar "sgconexos-comum.conf aplicado" (Test-Path $comum)
if (Test-Path $comum) {
  $c = Get-Content $comum -Raw
  # Sem este cabecalho o cookie de sessao perde a marca Secure em HTTPS.
  Checar "  repassa X-Forwarded-Proto" ($c -match "X-Forwarded-Proto")
  # Sem tempo folgado, importacao e exportacao morrem no meio.
  $to = if ($c -match "proxy_read_timeout\s+(\d+)s") { [int]$Matches[1] } else { 60 }
  Checar "  proxy_read_timeout folgado" ($to -ge 1800) ("- ${to}s")
}
if (Test-Path $site) {
  $s = Get-Content $site -Raw
  # O padrao do nginx (1 MB) quebra a importacao de planilha grande.
  $mb = if ($s -match "client_max_body_size\s+(\d+)m") { [int]$Matches[1] } else { 1 }
  Checar "  client_max_body_size ampliado" ($mb -ge 256) ("- ${mb}m")
}

# -- 4. Sistema pelo endereco real (ponta a ponta) ----------------------------
Write-Host "`n4. Acesso pelo endereco de producao"
try {
  $h = Invoke-WebRequest "$Url/health" -UseBasicParsing -TimeoutSec 15
  $v = ($h.Content | ConvertFrom-Json).version
  Checar "$Url/health responde 200" ($h.StatusCode -eq 200) ("- versao " + $v)
} catch { Checar "$Url/health responde 200" $false ("- " + $_.Exception.Message) }

try {
  $p = Invoke-WebRequest "$Url/login" -UseBasicParsing -TimeoutSec 20
  Checar "Tela de login carrega pelo nginx" `
    (($p.StatusCode -eq 200) -and ($p.Content -like "*Acesso ao sistema*"))
} catch { Checar "Tela de login carrega pelo nginx" $false ("- " + $_.Exception.Message) }

if ($Url.StartsWith("https://")) {
  # Redirecionamento de HTTP para HTTPS: quem digitar o endereco sem https
  # precisa cair no HTTPS, e nao numa pagina de erro.
  $semTls = $Url -replace "^https://", "http://"
  try {
    $r = Invoke-WebRequest $semTls -UseBasicParsing -TimeoutSec 10 -MaximumRedirection 0 `
         -ErrorAction SilentlyContinue
    Checar "HTTP redireciona para HTTPS" ($r.StatusCode -in 301, 302) ("- " + $r.StatusCode)
  } catch {
    $st = $_.Exception.Response.StatusCode.value__
    Checar "HTTP redireciona para HTTPS" ($st -in 301, 302) ("- " + $st)
  }
} else {
  Alertar "Sistema servido em HTTP" "- o cookie de sessao trafega em texto claro na rede"
}

# -- 5. Cadastros basicos -----------------------------------------------------
# "Servico no ar" nao prova que o sistema e usavel: uma base sem os cadastros
# sobe verde e so quebra quando alguem tenta lancar um conexo. E uma funcao sem
# classificacao de calculo faz o RF007 errar SEM exibir erro.
Write-Host "`n5. Cadastros basicos"
$nodeExe = Join-Path $AppDir "node.exe"
$confCad = Join-Path $AppDir "conferir-cadastros.mjs"
if ((Test-Path $nodeExe) -and (Test-Path $confCad)) {
  Push-Location $AppDir
  & $nodeExe "conferir-cadastros.mjs" | ForEach-Object { Write-Host ("  " + $_) }
  $rcCad = $LASTEXITCODE
  Pop-Location
  Checar "Cadastros basicos completos" ($rcCad -eq 0)
} else {
  Alertar "Nao consegui conferir os cadastros" "- node.exe ou conferir-cadastros.mjs ausente em $AppDir"
}

# -- 6. Logs ------------------------------------------------------------------
Write-Host "`n6. Logs"
$logsApp = Get-ChildItem (Join-Path $AppDir "logs") -Filter "sgconexos-*.log" -ErrorAction SilentlyContinue
Checar "Aplicacao esta gravando log" ($logsApp.Count -gt 0) ("- " + (Join-Path $AppDir "logs"))
$erroSvc = Join-Path $AppDir "logs\servico-err.log"
if ((Test-Path $erroSvc) -and (Get-Item $erroSvc).Length -gt 0) {
  Alertar "Ha conteudo em servico-err.log" "- vale uma olhada: $erroSvc"
}
Checar "nginx esta gravando log de acesso" `
  (Test-Path (Join-Path $NginxDir "logs\sgconexos-acesso.log"))

Write-Host ""
if ($falhas -eq 0 -and $avisos -eq 0) {
  Write-Host ("=== TUDO OK ({0} verificacoes) ===" -f $ok) -ForegroundColor Green
} elseif ($falhas -eq 0) {
  Write-Host ("=== {0} OK, {1} aviso(s) - ver acima ===" -f $ok, $avisos) -ForegroundColor Yellow
} else {
  Write-Host ("=== {0} OK, {1} FALHA(S), {2} aviso(s) - ver acima ===" -f $ok, $falhas, $avisos) -ForegroundColor Red
  exit 1
}
