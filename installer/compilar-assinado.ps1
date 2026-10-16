<#
  Compila o instalador ASSINADO (issue #33).

    pwsh installer\compilar-assinado.ps1 -Pfx C:\caminho\certificado.pfx

  A senha do .pfx é pedida na hora (não fica no histórico do terminal). Para
  rodar sem pergunta, passe -Senha.

  Assina o setup.exe E o desinstalador (bloco #ifdef SIGN do sgconexos.iss),
  com carimbo de tempo: a assinatura continua válida depois que o certificado
  vencer. No fim, confere a assinatura NO ARQUIVO gerado. Já houve nota dizendo
  "assinado" sem estar (ver memória do instalador), por isso a conferência.

  Antes, como sempre: montar-payload.ps1 a partir da main já mesclada.

  Sem certificado, o caminho continua o de sempre: ISCC.exe installer\sgconexos.iss
  (sai sem assinar, com o aviso do SmartScreen).
#>
param(
  [Parameter(Mandatory)] [string] $Pfx,
  [string] $Senha,
  # Pasta de saída. Padrão: installer\Output, a mesma da compilação normal.
  [string] $Saida,
  [string] $Carimbo = "http://timestamp.digicert.com"
)
$ErrorActionPreference = "Stop"

$iss = Join-Path $PSScriptRoot "sgconexos.iss"
if (-not (Test-Path $Pfx)) { throw "Certificado não encontrado: $Pfx" }
$Pfx = (Resolve-Path $Pfx).Path

if (-not $Senha) {
  $s = Read-Host "Senha do certificado" -AsSecureString
  $Senha = [Runtime.InteropServices.Marshal]::PtrToStringBSTR(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
}

# O certificado abre com essa senha e serve para assinar código?
$cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($Pfx, $Senha)
$ehCodigo = $cert.Extensions | Where-Object { $_ -is [System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension] } |
  ForEach-Object { $_.EnhancedKeyUsages } | Where-Object { $_.Value -eq "1.3.6.1.5.5.7.3.3" }
if (-not $ehCodigo) { throw "O certificado não é de assinatura de código (falta o uso 'Code Signing')." }
if ($cert.NotAfter -lt (Get-Date)) { throw "O certificado venceu em $($cert.NotAfter)." }
Write-Host "Certificado: $($cert.Subject), válido até $($cert.NotAfter.ToString('dd/MM/yyyy'))"

# signtool vem do Windows SDK; pega a versão mais nova para x64.
$signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $signtool) { throw "signtool.exe não encontrado. Instale o Windows SDK (componente 'Signing Tools')." }

$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
          "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "ISCC.exe (Inno Setup 6) não encontrado." }

# $q e $f são substituídos pelo Inno (aspas e o arquivo a assinar). Aspas de
# verdade aqui não servem: o PowerShell as escapa com \" ao chamar o ISCC, que
# não entende e parte o argumento ("more than one script filename").
$cmd = "`$q$($signtool.FullName)`$q sign /fd sha256 /f `$q$Pfx`$q /p $Senha /tr $Carimbo /td sha256 `$f"
$parametros = @("/Q", "/DSIGN", "/Ssgconexos=$cmd")
if ($Saida) { $parametros += "/O$Saida" }
$parametros += $iss
& $iscc @parametros
if ($LASTEXITCODE -ne 0) { throw "ISCC falhou (código $LASTEXITCODE)." }

$versao = (Select-String -Path $iss -Pattern '#define AppVersion "([^"]+)"').Matches[0].Groups[1].Value
$pasta = if ($Saida) { $Saida } else { Join-Path $PSScriptRoot "Output" }
$exe = Join-Path $pasta "sgconexos-setup-$versao.exe"
$sig = Get-AuthenticodeSignature $exe
if (-not $sig.SignerCertificate -or $sig.SignerCertificate.Thumbprint -ne $cert.Thumbprint) {
  throw "O arquivo gerado NÃO está assinado com este certificado ($($sig.Status))."
}
if (-not $sig.TimeStamperCertificate) { throw "Assinado, mas sem carimbo de tempo." }
Write-Host "Assinado: $exe"
Write-Host "  Situação: $($sig.Status) $(if ($sig.Status -ne 'Valid') { '(esperado se o certificado for de teste)' })"
Write-Host "  SHA-256:  $((Get-FileHash $exe -Algorithm SHA256).Hash)"
