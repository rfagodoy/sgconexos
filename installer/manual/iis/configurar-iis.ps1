<#
  SGConexos - publicar o sistema pelo IIS, com HTTPS, em um comando.

  O IIS passa a atender https://<nome> e repassa para o servico SGConexos,
  que continua rodando na porta local (3000). Faz, nesta ordem:

    1. confere/instala o IIS, o URL Rewrite e o ARR (baixa da Microsoft se
       faltar e o servidor tiver internet);
    2. liga o proxy do ARR (timeout de 1 h, sem buffer) e autoriza os
       cabecalhos X-Forwarded-*;
    3. cria a pasta do site so com o web.config, o pool e o site "SGConexos",
       com as ligacoes http (80) e https (443, SNI) para o nome informado;
    4. liga o certificado (procura sozinho um que sirva para o nome);
    5. TESTA o acesso pelo IIS;
    6. so se o teste passou: faz o sistema escutar apenas em 127.0.0.1
       (HOST no .env), fecha a porta 3000 no firewall, reinicia o servico e
       testa de novo. Se o segundo teste falhar, desfaz o passo 6.

  USO (PowerShell como Administrador):

    powershell -ExecutionPolicy Bypass -File configurar-iis.ps1 -Nome sgconexos.empresa.com.br

  Parametros opcionais:
    -Certificado <impressao digital>  usa este certificado (Cert:\LocalMachine\My)
    -Pfx <arquivo.pfx>                importa o certificado deste arquivo (pede a senha)
    -PastaSite <pasta>                pasta do site no IIS (padrao C:\inetpub\sgconexos)
    -PastaInstaladores <pasta>        onde estao os .msi do URL Rewrite e do ARR, se
                                      o servidor nao tiver internet
    -ManterPortaAberta                nao fecha a porta 3000 (o sistema continua
                                      acessivel tambem por http://servidor:3000)
    -Remover                          desfaz tudo: remove o site e volta ao acesso
                                      direto pela porta

  Pode ser executado de novo sem problema (por exemplo, para trocar o nome ou
  o certificado). Nao mexe nos outros sites do IIS.
#>
param(
  [string]$Nome,
  [string]$Certificado,
  [string]$Pfx,
  [string]$PastaSite = "C:\inetpub\sgconexos",
  [string]$PastaInstaladores,
  [switch]$ManterPortaAberta,
  [switch]$Remover,
  [string]$Servico = "SGConexos"
)
$ErrorActionPreference = "Stop"
$SITE = "SGConexos"
$POOL = "SGConexos"
$REGRA_FW_APP = "Sistema de Gestao de Conexos"   # a mesma que o setup.exe cria
$REGRA_FW_IIS = "SGConexos (IIS TCP 80, 443)"
$APPID_IIS = "{4dc3e181-e14b-4a21-b022-59fc669b0914}"
$appcmd = Join-Path $env:windir "system32\inetsrv\appcmd.exe"

function Etapa($t) { Write-Host "`n== $t ==" -ForegroundColor Cyan }
function Ok($t)    { Write-Host "  OK  $t" -ForegroundColor Green }
function Info($t)  { Write-Host "      $t" }
function Aviso($t) { Write-Host "  !!  $t" -ForegroundColor Yellow }
function Falhar($m) { Write-Host "`nERRO: $m`n" -ForegroundColor Red; exit 1 }

# Comando nativo (netsh, appcmd) sem deixar a saida de erro abortar o script:
# no PowerShell 5.1, com ErrorActionPreference=Stop, qualquer linha que o
# comando escreva no stderr vira erro fatal. Devolve o codigo de saida.
function Nativo([scriptblock]$b) {
  $eap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { & $b *> $null } finally { $ErrorActionPreference = $eap }
  return $LASTEXITCODE
}

# ── Pre-condicoes ────────────────────────────────────────────────────────────
$admin = ([Security.Principal.WindowsPrincipal] `
  [Security.Principal.WindowsIdentity]::GetCurrent()
).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Falhar "Abra o PowerShell como Administrador (botao direito > Executar como administrador) e rode de novo." }

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Pasta da aplicacao: o NSSM guarda no registro do servico.
$chaveSvc = "HKLM:\SYSTEM\CurrentControlSet\Services\$Servico\Parameters"
$appDir = $null
if (Test-Path $chaveSvc) { $appDir = (Get-ItemProperty $chaveSvc -ErrorAction SilentlyContinue).AppDirectory }
if (-not $appDir -or -not (Test-Path (Join-Path $appDir ".env"))) {
  Falhar "Nao encontrei a instalacao do SGConexos (servico '$Servico'). Instale o sistema primeiro (setup.exe) e rode este script depois."
}
$envArq = Join-Path $appDir ".env"

# O .env pode estar em ANSI ou UTF-8. Latin1 le e grava byte a byte, entao
# a senha do banco volta intacta em qualquer um dos dois.
$latin1 = [Text.Encoding]::GetEncoding(28591)
function LerEnv { [IO.File]::ReadAllText($envArq, $latin1) }
function GravarEnv($txt) { [IO.File]::WriteAllText($envArq, $txt, $latin1) }
function ValorEnv($chave) {
  foreach ($l in ((LerEnv) -split "`r?`n")) {
    if ($l -match "^\s*$chave\s*=\s*(.*)$") { return $Matches[1].Trim() }
  }
  return $null
}
function DefinirHost([bool]$soLocal) {
  $linhas = [Collections.Generic.List[string]]((LerEnv) -split "`r?`n")
  $novo = if ($soLocal) { "HOST=127.0.0.1" } else { "# HOST=127.0.0.1" }
  $achou = $false
  for ($i = 0; $i -lt $linhas.Count; $i++) {
    if ($linhas[$i] -match "^\s*#?\s*HOST\s*=") { $linhas[$i] = $novo; $achou = $true; break }
  }
  if (-not $achou) {
    while ($linhas.Count -gt 0 -and $linhas[$linhas.Count - 1] -eq "") { $linhas.RemoveAt($linhas.Count - 1) }
    $linhas.Add($novo)
  }
  GravarEnv (($linhas -join "`r`n") + "`r`n")
}

$porta = ValorEnv "PORT"
if (-not $porta) { $porta = "3000" }

function AppNoAr {
  for ($i = 0; $i -lt 30; $i++) {
    try {
      $r = Invoke-WebRequest "http://127.0.0.1:$porta/health" -UseBasicParsing -TimeoutSec 5
      if ($r.StatusCode -eq 200) { return $true }
    } catch {}
    Start-Sleep -Seconds 2
  }
  return $false
}

function ReiniciarServico {
  Restart-Service -Name $Servico -Force
  if (-not (AppNoAr)) { return $false }
  return $true
}

function AbrirPortaApp {
  Nativo { netsh advfirewall firewall delete rule name="$REGRA_FW_APP" } | Out-Null
  Nativo { netsh advfirewall firewall add rule name="$REGRA_FW_APP" dir=in action=allow protocol=TCP localport=$porta } | Out-Null
}

# ═════════════════════════════════════════════════════════════════════════════
#  -Remover: volta ao acesso direto pela porta
# ═════════════════════════════════════════════════════════════════════════════
if ($Remover) {
  Etapa "Removendo a publicacao pelo IIS"
  if (Test-Path $appcmd) {
    Import-Module WebAdministration
    $site = Get-Item "IIS:\Sites\$SITE" -ErrorAction SilentlyContinue
    if ($site) {
      foreach ($b in $site.bindings.Collection) {
        if ($b.protocol -eq "https") {
          $hp = ($b.bindingInformation -split ":", 2)[1]   # 443:nome
          $partes = $hp -split ":"
          Nativo { netsh http delete sslcert hostnameport="$($partes[1]):$($partes[0])" } | Out-Null
        }
      }
      Remove-Website -Name $SITE
      Ok "site '$SITE' removido"
    }
    if (Test-Path "IIS:\AppPools\$POOL") { Remove-WebAppPool -Name $POOL; Ok "pool '$POOL' removido" }
  }
  Nativo { netsh advfirewall firewall delete rule name="$REGRA_FW_IIS" } | Out-Null
  if (Test-Path $PastaSite) { Remove-Item $PastaSite -Recurse -Force; Ok "pasta $PastaSite removida" }

  DefinirHost $false
  AbrirPortaApp
  if (-not (ReiniciarServico)) { Falhar "O servico '$Servico' nao voltou. Veja $appDir\logs\servico-err.log." }
  Ok "sistema de volta ao acesso direto: http://$($env:COMPUTERNAME):$porta"
  Info "Os modulos URL Rewrite e ARR foram mantidos (outros sites podem usar)."
  exit 0
}

if (-not $Nome) {
  Falhar "Informe o nome pelo qual o sistema sera acessado. Exemplo:`n  powershell -ExecutionPolicy Bypass -File configurar-iis.ps1 -Nome sgconexos.empresa.com.br"
}
$Nome = $Nome.Trim().ToLower() -replace "^https?://", "" -replace "/.*$", ""
if ($Nome -notmatch "^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$") {
  Falhar "'$Nome' nao parece um nome DNS completo (ex.: sgconexos.empresa.com.br)."
}

$webConfigKit = Join-Path $PSScriptRoot "web.config"
if (-not (Test-Path $webConfigKit)) { Falhar "web.config nao encontrado ao lado deste script ($PSScriptRoot)." }

Write-Host ""
Write-Host "Publicar o SGConexos pelo IIS" -ForegroundColor White
Info "endereco:   https://$Nome"
Info "aplicacao:  $appDir (porta $porta)"
Info "site IIS:   $PastaSite"

# ── 1. IIS e modulos ─────────────────────────────────────────────────────────
Etapa "1/6  IIS, URL Rewrite e ARR"

if (-not (Get-Service W3SVC -ErrorAction SilentlyContinue)) {
  Info "IIS nao instalado - instalando (pode levar alguns minutos)..."
  if (Get-Command Install-WindowsFeature -ErrorAction SilentlyContinue) {
    $r = Install-WindowsFeature Web-Server, Web-Mgmt-Console, Web-Scripting-Tools
    if (-not $r.Success) { Falhar "Nao foi possivel instalar o IIS. Instale a funcao 'Servidor Web (IIS)' pelo Gerenciador do Servidor e rode de novo." }
  } else {
    Enable-WindowsOptionalFeature -Online -All -NoRestart `
      -FeatureName IIS-WebServerRole, IIS-WebServer, IIS-ManagementConsole, IIS-ManagementScriptingTools | Out-Null
  }
}
# O modulo WebAdministration (usado para criar o site) vem nas "ferramentas de
# script" do IIS, que nem toda instalacao do IIS inclui.
if (-not (Get-Module -ListAvailable WebAdministration)) {
  Info "instalando as ferramentas de script do IIS..."
  if (Get-Command Install-WindowsFeature -ErrorAction SilentlyContinue) {
    Install-WindowsFeature Web-Scripting-Tools | Out-Null
  } else {
    Enable-WindowsOptionalFeature -Online -All -NoRestart -FeatureName IIS-ManagementScriptingTools | Out-Null
  }
}
Ok "IIS instalado"

function SecaoExiste($secao) {
  return ((Nativo { & $appcmd list config -section:$secao }) -eq 0)
}

$msis = @(
  @{ Nome = "URL Rewrite 2.1"; Secao = "system.webServer/rewrite/allowedServerVariables";
     Arquivo = "rewrite_amd64_en-US.msi";
     Url = "https://download.microsoft.com/download/1/2/8/128E2E22-C1B9-44A4-BE2A-5859ED1D4592/rewrite_amd64_en-US.msi";
     Pagina = "https://www.iis.net/downloads/microsoft/url-rewrite" },
  @{ Nome = "Application Request Routing 3.0"; Secao = "system.webServer/proxy";
     Arquivo = "requestRouter_amd64.msi";
     Url = "https://download.microsoft.com/download/E/9/8/E9849D6A-020E-47E4-9FD0-A023E99B54EB/requestRouter_amd64.msi";
     Pagina = "https://www.iis.net/downloads/microsoft/application-request-routing" }
)
# Assinatura digital do instalador, conferida ANTES de executa-lo (1.4.33). O
# .msi roda como Administrador: tem de estar integro (assinatura "Valid", que
# cobre o arquivo inteiro e a cadeia ate uma raiz em que o Windows confia) e
# ter sido assinado pela Microsoft, por um certificado emitido pela Microsoft.
# Ate a 1.4.32 o arquivo baixado (ou achado em -PastaInstaladores) era
# executado sem conferencia nenhuma. Devolve "" quando esta certo; senao, o
# motivo.
function MotivoAssinaturaInvalida([string]$arquivo) {
  try { $sig = Get-AuthenticodeSignature -FilePath $arquivo -ErrorAction Stop }
  catch { return "nao foi possivel ler a assinatura digital ($($_.Exception.Message))" }
  if ($sig.Status -ne "Valid") {
    return "a assinatura digital nao e valida (situacao: $($sig.Status)). O arquivo pode estar corrompido, incompleto ou ter sido alterado"
  }
  $cert = $sig.SignerCertificate
  if (-not $cert -or $cert.Subject -notmatch "(^|,\s*)O=Microsoft Corporation(,|$)" -or
      $cert.Issuer -notmatch "(^|,\s*)O=Microsoft Corporation(,|$)") {
    return "o arquivo nao foi assinado pela Microsoft (assinado por: $($cert.Subject))"
  }
  return ""
}

foreach ($m in $msis) {   # nesta ordem: o ARR exige o URL Rewrite
  if (SecaoExiste $m.Secao) { Ok "$($m.Nome) instalado"; continue }
  $msi = $null
  $baixado = $false
  if ($PastaInstaladores) {
    $msi = Get-ChildItem $PastaInstaladores -Filter "*.msi" |
           Where-Object { $_.Name -like ($m.Arquivo -replace "_en-US", "*" -replace "_amd64", "*") } |
           Select-Object -First 1 -ExpandProperty FullName
  }
  if (-not $msi) {
    $tmp = Join-Path $env:TEMP "sgconexos-iis"
    New-Item -ItemType Directory $tmp -Force | Out-Null
    $msi = Join-Path $tmp $m.Arquivo
    Info "baixando $($m.Nome) da Microsoft..."
    try { Invoke-WebRequest $m.Url -OutFile $msi -UseBasicParsing }
    catch {
      Falhar ("Nao consegui baixar o $($m.Nome) (o servidor tem acesso a internet?).`n" +
              "Baixe o instalador em $($m.Pagina), copie para uma pasta do servidor e rode de novo com`n" +
              "  -PastaInstaladores <pasta>")
    }
    $baixado = $true
  }
  $motivo = MotivoAssinaturaInvalida $msi
  if ($motivo) {
    # O baixado que nao passou nao fica no disco para ser executado por engano.
    if ($baixado) { Remove-Item $msi -Force -ErrorAction SilentlyContinue }
    Falhar ("O instalador do $($m.Nome) NAO foi executado: $motivo.`n" +
            "  arquivo: $msi`n" +
            "Baixe-o de novo da pagina oficial ($($m.Pagina)), copie para uma pasta do servidor e rode com`n" +
            "  -PastaInstaladores <pasta>")
  }
  Ok "assinatura digital do instalador conferida (Microsoft Corporation)"
  Info "instalando $($m.Nome)..."
  $p = Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait -PassThru
  if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) { Falhar "A instalacao do $($m.Nome) falhou (codigo $($p.ExitCode))." }
  if (-not (SecaoExiste $m.Secao)) { Falhar "O $($m.Nome) foi instalado, mas o IIS ainda nao o reconhece. Reinicie o servidor e rode de novo." }
  Ok "$($m.Nome) instalado agora"
}

# ── 2. Configuracao de nivel de servidor ─────────────────────────────────────
Etapa "2/6  Proxy do ARR"
# timeout de 1 h: importacao grande leva ~28 min. Buffer 0: o canal de avisos
# em tempo real (text/event-stream) nao pode ficar retido. preserveHostHeader:
# a aplicacao enxerga o endereco publico.
$rc = Nativo { & $appcmd set config -section:system.webServer/proxy /enabled:"True" /timeout:"01:00:00" /responseBufferLimit:"0" /preserveHostHeader:"True" /commit:apphost }
if ($rc -ne 0) { Falhar "appcmd nao conseguiu ligar o proxy do ARR." }
Ok "proxy ligado (timeout 1 h, sem buffer)"
$vars = (& $appcmd list config -section:system.webServer/rewrite/allowedServerVariables) -join "`n"
foreach ($v in @("HTTP_X_FORWARDED_PROTO", "HTTP_X_FORWARDED_HOST")) {
  if ($vars -notmatch [regex]::Escape("name=`"$v`"")) {
    $rc = Nativo { & $appcmd set config -section:system.webServer/rewrite/allowedServerVariables /+"[name='$v']" /commit:apphost }
    if ($rc -ne 0) { Falhar "appcmd nao conseguiu autorizar $v." }
  }
}
Ok "cabecalhos X-Forwarded-Proto e X-Forwarded-Host autorizados"

# ── 3. Certificado ───────────────────────────────────────────────────────────
Etapa "3/6  Certificado"

function ServeParaNome($c) {
  $nomes = @()
  if ($c.DnsNameList) { $nomes += $c.DnsNameList | ForEach-Object { $_.Unicode } }
  if ($c.Subject -match "CN=([^,]+)") { $nomes += $Matches[1].Trim() }
  foreach ($n in $nomes) {
    $n = $n.ToLower()
    if ($n -eq $Nome) { return $true }
    if ($n.StartsWith("*.") -and ($Nome -replace "^[^.]+", "*") -eq $n) { return $true }
  }
  return $false
}

$cert = $null
if ($Pfx) {
  if (-not (Test-Path $Pfx)) { Falhar "Arquivo $Pfx nao encontrado." }
  $senha = Read-Host "Senha do arquivo $([IO.Path]::GetFileName($Pfx))" -AsSecureString
  try {
    $cert = Import-PfxCertificate -FilePath $Pfx -CertStoreLocation Cert:\LocalMachine\My -Password $senha
  } catch { Falhar "Nao foi possivel importar o .pfx (senha errada?): $($_.Exception.Message)" }
  $cert = $cert | Where-Object { $_.HasPrivateKey } | Select-Object -First 1
  Ok "certificado importado do .pfx"
} elseif ($Certificado) {
  $tp = ($Certificado -replace "[^0-9A-Fa-f]", "").ToUpper()
  $cert = Get-Item "Cert:\LocalMachine\My\$tp" -ErrorAction SilentlyContinue
  if (-not $cert) { Falhar "Certificado $tp nao encontrado em Certificados (Computador local) > Pessoal." }
} else {
  $agora = Get-Date
  $cert = Get-ChildItem Cert:\LocalMachine\My |
          Where-Object { $_.HasPrivateKey -and $_.NotAfter -gt $agora -and (ServeParaNome $_) } |
          Sort-Object NotAfter -Descending | Select-Object -First 1
  if (-not $cert) {
    $lista = Get-ChildItem Cert:\LocalMachine\My | Where-Object { $_.HasPrivateKey } |
             ForEach-Object { "    $($_.Thumbprint)  $($_.Subject)  (vence $($_.NotAfter.ToString('dd/MM/yyyy')))" }
    if (-not $lista) { $lista = @("    (nenhum certificado com chave privada)") }
    Falhar ("Nenhum certificado valido para '$Nome' em Certificados (Computador local) > Pessoal.`n" +
            "Certificados com chave privada neste servidor:`n" + ($lista -join "`n") + "`n`n" +
            "Importe o certificado (.pfx) rodando de novo com  -Pfx <arquivo.pfx>,`n" +
            "ou indique um da lista com  -Certificado <impressao digital>.")
  }
}
if (-not $cert.HasPrivateKey) { Falhar "O certificado $($cert.Thumbprint) nao tem a chave privada. Importe o .pfx (com -Pfx)." }
if ($cert.NotAfter -lt (Get-Date)) { Falhar "O certificado $($cert.Thumbprint) venceu em $($cert.NotAfter.ToString('dd/MM/yyyy'))." }
if (-not (ServeParaNome $cert)) { Aviso "o certificado $($cert.Subject) nao parece ser para '$Nome'; o navegador vai acusar erro." }
Ok "$($cert.Subject)  (vence $($cert.NotAfter.ToString('dd/MM/yyyy')))"
Info "impressao digital $($cert.Thumbprint)"

# ── 4. Site ──────────────────────────────────────────────────────────────────
Etapa "4/6  Site '$SITE' no IIS"
Import-Module WebAdministration

# Outro site ja responde por este nome? O IIS nao deixaria os dois subirem.
foreach ($s in Get-ChildItem IIS:\Sites) {
  if ($s.Name -eq $SITE) { continue }
  foreach ($b in $s.bindings.Collection) {
    $info = $b.bindingInformation.ToLower()
    if ($info -like "*:80:$Nome" -or $info -like "*:443:$Nome") {
      Falhar "O site '$($s.Name)' do IIS ja responde por '$Nome' ($($b.protocol) $($b.bindingInformation)). Remova essa ligacao dele e rode de novo."
    }
  }
}

New-Item -ItemType Directory $PastaSite -Force | Out-Null
$wcDestino = Join-Path $PastaSite "web.config"
$wc = [IO.File]::ReadAllText($webConfigKit, [Text.Encoding]::UTF8)
$wc = $wc.Replace("http://127.0.0.1:3000{C:1}", "http://127.0.0.1:" + $porta + "{C:1}")
if ((Test-Path $wcDestino) -and ([IO.File]::ReadAllText($wcDestino, [Text.Encoding]::UTF8) -ne $wc)) {
  Copy-Item $wcDestino "$wcDestino.anterior" -Force
  Info "web.config anterior guardado como web.config.anterior"
}
[IO.File]::WriteAllText($wcDestino, $wc, (New-Object Text.UTF8Encoding $false))
& icacls $PastaSite /grant "*S-1-5-32-568:(OI)(CI)RX" | Out-Null   # IIS_IUSRS, em qualquer idioma
Ok "pasta $PastaSite com o web.config (repasse para 127.0.0.1:$porta)"

if (-not (Test-Path "IIS:\AppPools\$POOL")) { New-WebAppPool -Name $POOL | Out-Null }
Set-ItemProperty "IIS:\AppPools\$POOL" -Name managedRuntimeVersion -Value ""
Ok "pool '$POOL' (sem codigo gerenciado)"

if (-not (Test-Path "IIS:\Sites\$SITE")) {
  New-Website -Name $SITE -PhysicalPath $PastaSite -ApplicationPool $POOL -HostHeader $Nome -Port 80 -IPAddress "*" | Out-Null
}
Set-ItemProperty "IIS:\Sites\$SITE" -Name physicalPath -Value $PastaSite
Set-ItemProperty "IIS:\Sites\$SITE" -Name applicationPool -Value $POOL

# Ligacoes antigas (de um nome anterior) saem, junto com o certificado delas.
foreach ($b in (Get-Item "IIS:\Sites\$SITE").bindings.Collection) {
  if ($b.protocol -eq "https") {
    $partes = (($b.bindingInformation -split ":", 2)[1]) -split ":"
    Nativo { netsh http delete sslcert hostnameport="$($partes[1]):$($partes[0])" } | Out-Null
  }
}
Set-ItemProperty "IIS:\Sites\$SITE" -Name bindings -Value @(
  @{ protocol = "http";  bindingInformation = "*:80:$Nome" },
  @{ protocol = "https"; bindingInformation = "*:443:$Nome"; sslFlags = 1 }
)
Nativo { netsh http delete sslcert hostnameport="${Nome}:443" } | Out-Null
$rc = Nativo { netsh http add sslcert hostnameport="${Nome}:443" certhash=$($cert.Thumbprint) certstorename=MY appid="$APPID_IIS" }
if ($rc -ne 0) { Falhar "Nao foi possivel associar o certificado a ${Nome}:443 (netsh http add sslcert)." }
Ok "ligacoes: http 80 e https 443 (SNI) para $Nome"

if (-not (Get-NetFirewallRule -DisplayName $REGRA_FW_IIS -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $REGRA_FW_IIS -Direction Inbound -Action Allow -Protocol TCP -LocalPort 80, 443 | Out-Null
}
Ok "firewall: portas 80 e 443 liberadas"

Start-Service W3SVC
Restart-WebAppPool -Name $POOL -ErrorAction SilentlyContinue
Start-Website -Name $SITE -ErrorAction SilentlyContinue
if ((Get-Website -Name $SITE).State -ne "Started") { Falhar "O site '$SITE' nao iniciou. Abra o Gerenciador do IIS para ver o motivo." }
Ok "site iniciado"

# ── 5. Teste ─────────────────────────────────────────────────────────────────
# O teste vai ao IIS DESTE servidor, sem depender do DNS: curl --resolve manda
# o nome certo (SNI e Host) para 127.0.0.1.
$curl = Get-Command curl.exe -ErrorAction SilentlyContinue
function TestarIIS([string]$esquema) {
  $p = if ($esquema -eq "https") { 443 } else { 80 }
  $caminho = if ($esquema -eq "https") { "/health" } else { "/" }
  if ($curl) {
    $eap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      $saida = & $curl.Source -sk --max-time 20 --resolve "${Nome}:${p}:127.0.0.1" -o - -w "`n%{http_code}" "${esquema}://$Nome$caminho"
    } finally { $ErrorActionPreference = $eap }
    $linhas = @($saida)
    if ($linhas.Count -eq 0) { return @{ Codigo = 0; Corpo = "" } }
    return @{ Codigo = [int]$linhas[-1]; Corpo = (($linhas | Select-Object -SkipLast 1) -join "`n") }
  }
  try {
    # Regra compilada: no PowerShell 5.1 um scriptblock como callback roda numa
    # thread sem runspace e derruba a conexao. O teste e no proprio servidor,
    # logo apos instalar o certificado, que pode ainda nao ser confiavel aqui.
    if (-not ("SgAceitaCertificado" -as [type])) {
      Add-Type -TypeDefinition @"
using System.Net;
public static class SgAceitaCertificado {
  public static void Ligar() { ServicePointManager.ServerCertificateValidationCallback = delegate { return true; }; }
}
"@
    }
    [SgAceitaCertificado]::Ligar()
    $r = Invoke-WebRequest "${esquema}://$Nome$caminho" -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 20 -ErrorAction Stop
    return @{ Codigo = [int]$r.StatusCode; Corpo = $r.Content }
  } catch {
    if ($_.Exception.Response) { return @{ Codigo = [int]$_.Exception.Response.StatusCode; Corpo = "" } }
    return @{ Codigo = 0; Corpo = $_.Exception.Message }
  }
}

function TesteCompleto {
  $h = TestarIIS "https"
  if ($h.Codigo -ne 200 -or $h.Corpo -notmatch '"status"') {
    Aviso "https://$Nome/health respondeu $($h.Codigo)"
    return $false
  }
  Ok "https://$Nome/health responde 200 (a aplicacao, pelo IIS)"
  $r = TestarIIS "http"
  if ($r.Codigo -eq 301) { Ok "http://$Nome redireciona para https" }
  else { Aviso "http://$Nome respondeu $($r.Codigo) (esperado 301 para https)" }
  return $true
}

Etapa "5/6  Testando o acesso pelo IIS"
if (-not (AppNoAr)) { Falhar "O servico '$Servico' nao responde em http://127.0.0.1:$porta/health. Veja $appDir\logs\servico-err.log." }
Ok "servico SGConexos no ar (127.0.0.1:$porta)"
if (-not (TesteCompleto)) {
  Falhar ("O IIS nao entregou a aplicacao. Nada foi mudado no SGConexos (a porta $porta continua como estava).`n" +
          "Veja a secao 'Problemas comuns' do documento Instalacao em Producao.")
}

# ── 6. Fechar a porta direta ─────────────────────────────────────────────────
Etapa "6/6  Acesso so pelo IIS"
if ($ManterPortaAberta) {
  Aviso "-ManterPortaAberta: o sistema continua acessivel tambem por http://$($env:COMPUTERNAME):$porta (sem HTTPS)."
} elseif ((ValorEnv "HOST") -eq "127.0.0.1") {
  Ok "o sistema ja escuta so em 127.0.0.1"
} else {
  # A copia de antes fica na MEMORIA (1.4.28). Um arquivo .env.antes-iis ao lado
  # nasceria com a permissao da pasta (Usuarios leem) e levaria a senha do
  # banco junto. Regravar o mesmo .env mantem a permissao restrita dele.
  $envAntes = LerEnv
  DefinirHost $true
  Nativo { netsh advfirewall firewall delete rule name="$REGRA_FW_APP" } | Out-Null
  Info "HOST=127.0.0.1 no .env; reiniciando o servico..."
  $voltou = ReiniciarServico
  if ($voltou) { $voltou = TesteCompleto }
  if (-not $voltou) {
    GravarEnv $envAntes
    AbrirPortaApp
    ReiniciarServico | Out-Null
    Falhar "Depois de fechar a porta $porta o acesso pelo IIS parou. A configuracao anterior foi restaurada."
  }
  Ok "porta $porta fechada para a rede: o acesso e so por https://$Nome"
}

Write-Host ""
Write-Host "Pronto. O sistema esta publicado em  https://$Nome" -ForegroundColor Green
Write-Host ""
Info "Confira de uma estacao: abra https://$Nome no navegador."
Info "(O nome precisa apontar para este servidor no DNS.)"
Write-Host ""
Info "Para o login com a conta Microsoft (Entra ID), use:"
Info "  Endereco publico ......... https://$Nome"
Info "  Endereco de retorno ...... https://$Nome/auth/sso/callback"
Write-Host ""
