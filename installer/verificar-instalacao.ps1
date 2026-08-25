<#
  Verifica uma instalacao do SGConexos no servidor (rode DEPOIS do setup.exe).
  Confere: serviço, porta/health, firewall, logs e arquivos. Nao altera nada.

      powershell -ExecutionPolicy Bypass -File verificar-instalacao.ps1 [-Porta 3000] [-Dir "C:\Program Files\SGConexos"]
#>
param(
  [int]$Porta = 3000,
  [string]$Dir = "C:\Program Files\SGConexos"
)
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
