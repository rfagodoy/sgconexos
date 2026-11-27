<#
  Verifica uma instalacao do SGConexos no servidor (rode DEPOIS do setup.exe).
  Confere: serviço, porta/health, firewall, logs e arquivos. Nao altera nada.

      powershell -ExecutionPolicy Bypass -File "<pasta do sistema>\verificar-instalacao.ps1"

  Desde a 1.4.28 o script vai junto na pasta do sistema e confere a PROPRIA
  pasta onde esta (-Dir so e preciso para conferir outra). Rode no PowerShell
  aberto com "Executar como administrador".
#>
param(
  [int]$Porta = 3000,
  [string]$Dir = ""
)
if (-not $Dir) {
  $Dir = if (Test-Path (Join-Path $PSScriptRoot "start-server.mjs")) { $PSScriptRoot } else { "C:\Program Files\SGConexos" }
}
$ok = 0; $falhas = 0
function Checar($nome, $cond, $detalhe = "") {
  if ($cond) { Write-Host ("  [OK]    {0} {1}" -f $nome, $detalhe) -ForegroundColor Green; $script:ok++ }
  else { Write-Host ("  [FALHA] {0} {1}" -f $nome, $detalhe) -ForegroundColor Red; $script:falhas++ }
}

Write-Host "`n=== Verificacao da instalacao do SGConexos ===`n" -ForegroundColor Cyan

# 1. Serviço do Windows
$svc = Get-Service -Name "SGConexos" -ErrorAction SilentlyContinue
Checar "Servico 'SGConexos' existe" ($null -ne $svc)
if ($svc) {
  Checar "Servico esta em execucao (Running)" ($svc.Status -eq "Running") ("- status: " + $svc.Status)
  Checar "Servico com inicio automatico" ($svc.StartType -eq "Automatic") ("- " + $svc.StartType)
}

# 2. Health / porta HTTP
try {
  $h = Invoke-WebRequest ("http://localhost:{0}/health" -f $Porta) -UseBasicParsing -TimeoutSec 6
  $json = $h.Content | ConvertFrom-Json
  Checar "Endpoint /health responde 200" ($h.StatusCode -eq 200) ("- versao: " + $json.version)
} catch { Checar "Endpoint /health responde 200" $false ("- " + $_.Exception.Message) }

# 3. Login (SSR) renderiza
try {
  $p = Invoke-WebRequest ("http://localhost:{0}/login" -f $Porta) -UseBasicParsing -TimeoutSec 8
  Checar "Tela de login carrega" (($p.StatusCode -eq 200) -and ($p.Content -like "*Acesso ao sistema*"))
} catch { Checar "Tela de login carrega" $false ("- " + $_.Exception.Message) }

# 4. Regra de firewall
$fw = Get-NetFirewallRule -DisplayName "Sistema de Gestao de Conexos" -ErrorAction SilentlyContinue
Checar "Regra de firewall criada" ($null -ne $fw)

# 5. Arquivos instalados
Checar "Pasta da aplicacao existe" (Test-Path $Dir) ("- " + $Dir)
Checar ".env gerado" (Test-Path (Join-Path $Dir ".env"))
Checar "node.exe embutido" (Test-Path (Join-Path $Dir "node.exe"))
Checar "Pasta de logs" (Test-Path (Join-Path $Dir "logs"))
$logs = Get-ChildItem (Join-Path $Dir "logs") -Filter *.log -ErrorAction SilentlyContinue
Checar "Ha arquivo de log" ($logs.Count -gt 0)

# Sem "Executar como administrador" o Windows nega a leitura do .env, das
# permissoes e da pasta de logs (de proposito, desde a 1.4.28): as conferencias
# abaixo dariam falso resultado.
$ehAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Checar "PowerShell aberto como administrador" $ehAdmin $(if (-not $ehAdmin) { "- feche e abra de novo com 'Executar como administrador'" } else { "" })

# 5b. Seguranca (1.4.28): conta do servico, quem le o .env e os logs, login do banco.
$conta = (Get-CimInstance Win32_Service -Filter "Name='SGConexos'" -ErrorAction SilentlyContinue).StartName
Checar "Servico roda como Servico Local" ($conta -eq "NT AUTHORITY\LocalService") ("- conta: " + $conta)
# Dono da pasta (1.4.33): o dono pode sempre reescrever as permissoes, entao
# tem de ser o grupo Administradores (ou SYSTEM) - o instalador troca o dono
# da pasta inteira a cada instalacao e atualizacao.
try {
  $dono = (Get-Acl $Dir -ErrorAction Stop).GetOwner([Security.Principal.SecurityIdentifier]).Value
  Checar "Dono da pasta do sistema e Administradores" (@("S-1-5-32-544", "S-1-5-18") -contains $dono) ("- " + $dono)
} catch {
  Checar "Dono da pasta do sistema e Administradores" $false "- nao foi possivel ler o dono (rode como administrador)"
}
$amplas = @("S-1-1-0", "S-1-5-11", "S-1-5-32-545")   # Todos, Usuarios autenticados, Usuarios
# O .env, os logs e as copias do .env que o "instalar do zero" guarda.
$alvos = @((Join-Path $Dir ".env"), (Join-Path $Dir "logs"))
$alvos += @(Get-ChildItem $Dir -Filter ".env.anterior-*" -Force -File -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
foreach ($alvo in $alvos) {
  if (-not (Test-Path $alvo)) { continue }
  $nomeAlvo = Split-Path -Leaf $alvo
  # Sem conseguir LER as permissoes nao da para afirmar nada: e falha, nao OK.
  try { $acl = Get-Acl $alvo -ErrorAction Stop }
  catch {
    Checar ("{0} NAO legivel por usuarios comuns" -f $nomeAlvo) $false "- nao foi possivel ler as permissoes (rode como administrador)"
    continue
  }
  $abertas = $acl.Access | Where-Object {
    try { $amplas -contains $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value }
    catch { $false }
  }
  Checar ("{0} NAO legivel por usuarios comuns" -f $nomeAlvo) (-not $abertas)
}
$usuarioDb = ""
$envArq = Join-Path $Dir ".env"
if (Test-Path $envArq) {
  try {
    foreach ($l in (Get-Content $envArq -Encoding UTF8 -ErrorAction Stop)) { if ($l -match '^\s*SQLSERVER_USER\s*=\s*(\S+)') { $usuarioDb = $Matches[1] } }
    if ($usuarioDb) { Checar "Login do banco nao e o 'sa'" ($usuarioDb -ine "sa") ("- " + $usuarioDb) }
    else { Checar "Login do banco nao e o 'sa'" $false "- SQLSERVER_USER ausente no .env" }
  } catch {
    Checar "Login do banco nao e o 'sa'" $false "- nao foi possivel ler o .env (rode como administrador)"
  }
}

# 6. Cadastros basicos no banco. "Servico no ar" nao prova que o sistema e
# usavel: uma base sem os cadastros sobe verde e so quebra quando alguem tenta
# lancar um conexo. E funcao sem classificacao de calculo faz o RF007 errar sem
# exibir erro.
$node = Join-Path $Dir "node.exe"
$conf = Join-Path $Dir "conferir-cadastros.mjs"
if ((Test-Path $node) -and (Test-Path $conf)) {
  Push-Location $Dir
  & $node "conferir-cadastros.mjs" | ForEach-Object { Write-Host ("  " + $_) }
  $rcCad = $LASTEXITCODE
  Pop-Location
  Checar "Cadastros basicos no banco" ($rcCad -eq 0)
} else {
  Write-Host "  [PULADO] conferencia de cadastros (node.exe ou script ausente)" -ForegroundColor DarkGray
}

Write-Host ""
if ($falhas -eq 0) { Write-Host ("=== TUDO OK ({0} verificacoes) ===" -f $ok) -ForegroundColor Green }
else { Write-Host ("=== {0} OK, {1} FALHA(S) — ver acima ===" -f $ok, $falhas) -ForegroundColor Yellow }
