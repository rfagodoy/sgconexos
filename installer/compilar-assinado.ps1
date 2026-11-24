<#
  Compila o instalador ASSINADO (issue #33; 1.4.28: sem senha na linha de comando).

  Caminho recomendado — certificado instalado no Windows (token USB do
  emissor, ou .pfx importado uma vez em "Certificados - Usuário atual >
  Pessoal"). Assina pela IMPRESSÃO DIGITAL; nenhuma senha passa por aqui:

    pwsh installer\compilar-assinado.ps1 -Impressao 0123ABCD...

  (A impressão digital aparece em certmgr.msc > o certificado > Detalhes >
  Impressão digital, ou: Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert.)

  Caminho alternativo — só um arquivo .pfx:

    pwsh installer\compilar-assinado.ps1 -Pfx C:\caminho\certificado.pfx

  A senha é pedida na hora (SecureString), o certificado é importado
  TEMPORARIAMENTE no repositório do usuário atual, sem permitir exportar a
  chave, a assinatura usa a impressão digital dele e, no fim (com ou sem
  erro), o certificado sai do repositório. Até a 1.4.27 a senha ia em
  "/p SENHA" na linha do signtool: ficava visível na lista de processos e no
  log do ISCC.

  Limites: com -Pfx, enquanto a compilação roda, o certificado fica no
  repositório do usuário e qualquer programa rodando como este usuário pode
  usá-lo para assinar (não exportá-lo). Para o uso contínuo, prefira o
  certificado instalado de vez (ou o token) e -Impressao.

  Assina o setup.exe E o desinstalador (bloco #ifdef SIGN do sgconexos.iss),
  com carimbo de tempo: a assinatura continua válida depois que o certificado
  vencer. No fim, confere a assinatura NO ARQUIVO gerado. Já houve nota dizendo
  "assinado" sem estar (ver memória do instalador), por isso a conferência.

  Antes, como sempre: montar-payload.ps1 a partir da main já mesclada.

  Sem certificado, o caminho continua o de sempre: ISCC.exe installer\sgconexos.iss
  (sai sem assinar, com o aviso do SmartScreen).
#>
[CmdletBinding(DefaultParameterSetName = "Impressao")]
param(
  # Impressão digital (SHA-1, 40 hexadecimais) do certificado em Cert:\CurrentUser\My
  # ou Cert:\LocalMachine\My.
  [Parameter(Mandatory, ParameterSetName = "Impressao")] [string] $Impressao,
  [Parameter(Mandatory, ParameterSetName = "Pfx")] [string] $Pfx,
  # Pasta de saída. Padrão: installer\Output, a mesma da compilação normal.
  [string] $Saida,
  [string] $Carimbo = "http://timestamp.digicert.com"
)
$ErrorActionPreference = "Stop"

$iss = Join-Path $PSScriptRoot "sgconexos.iss"
$importado = $null

try {
  if ($PSCmdlet.ParameterSetName -eq "Pfx") {
    if (-not (Test-Path $Pfx)) { throw "Certificado não encontrado: $Pfx" }
    $Pfx = (Resolve-Path $Pfx).Path
    $senha = Read-Host "Senha do certificado" -AsSecureString
    # Sem -Exportable: a chave entra no repositório sem poder ser exportada.
    $importado = Import-PfxCertificate -FilePath $Pfx -CertStoreLocation Cert:\CurrentUser\My -Password $senha
    $senha.Dispose()
    if (-not $importado) { throw "Não foi possível importar o certificado (senha errada?)." }
    $importado = @($importado) | Where-Object { $_.HasPrivateKey } | Select-Object -First 1
    if (-not $importado) { throw "O .pfx não traz a chave privada do certificado." }
    $Impressao = $importado.Thumbprint
    Write-Host "Certificado importado temporariamente (sai do repositório no fim)."
  }

  $Impressao = ($Impressao -replace '[^0-9A-Fa-f]', '').ToUpperInvariant()
  if ($Impressao.Length -ne 40) { throw "Impressão digital inválida: informe os 40 caracteres hexadecimais." }
  $cert = @(Get-ChildItem Cert:\CurrentUser\My, Cert:\LocalMachine\My -ErrorAction SilentlyContinue |
            Where-Object { $_.Thumbprint -eq $Impressao }) | Select-Object -First 1
  if (-not $cert) { throw "Nenhum certificado com a impressão $Impressao em Cert:\CurrentUser\My nem em Cert:\LocalMachine\My." }
  if (-not $cert.HasPrivateKey) { throw "O certificado $Impressao está instalado sem a chave privada (ou o token não está conectado)." }

  # Serve para assinar código?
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
  # /sha1 escolhe o certificado pela impressão digital: nada de senha aqui.
  $cmd = "`$q$($signtool.FullName)`$q sign /fd sha256 /sha1 $Impressao /tr $Carimbo /td sha256 `$f"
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
} finally {
  # O certificado importado do .pfx não fica no repositório.
  if ($importado) {
    Remove-Item -Path ("Cert:\CurrentUser\My\" + $importado.Thumbprint) -DeleteKey -ErrorAction SilentlyContinue
    if (Test-Path ("Cert:\CurrentUser\My\" + $importado.Thumbprint)) {
      Write-Warning "O certificado $($importado.Thumbprint) continua em Cert:\CurrentUser\My: remova-o à mão (certmgr.msc)."
    } else {
      Write-Host "Certificado temporário removido do repositório."
    }
  }
}
