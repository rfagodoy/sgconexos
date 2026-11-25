<#
  SGConexos - permissoes, conta do servico e chaves do .env (1.4.28).

  NAO e para rodar sozinho: 1-instalar-app.ps1 e atualizar-versao.ps1 carregam
  este arquivo (". .\seguranca-comum.ps1") e chamam as funcoes abaixo. Ficam
  num lugar so para a instalacao e a atualizacao aplicarem exatamente o mesmo.

  O que se aplica, em qualquer pasta de instalacao (C:\SGConexos, D:\...):

    pasta do sistema   Administradores e SYSTEM: controle total;
                       Servico Local (o servico) e Usuarios: ler e executar;
                       heranca do disco removida. Fora de "Arquivos de
                       Programas", a pasta herdaria do disco a permissao de
                       qualquer usuario GRAVAR nela - e trocar um arquivo dela
                       e rodar codigo como o servico.
    logs\ e tmp\       Administradores e SYSTEM: controle total;
                       Servico Local: modificar. Usuarios: nada.
    .env               Administradores e SYSTEM: controle total;
                       Servico Local: ler. Mais ninguem.

  Contas por SID, que vale em Windows de qualquer idioma.
#>

$SID_ADMINS   = "*S-1-5-32-544"
$SID_SYSTEM   = "*S-1-5-18"
$SID_SERVICO  = "*S-1-5-19"      # NT AUTHORITY\LocalService
$SID_USUARIOS = "*S-1-5-32-545"
$CONTA_SERVICO = "NT AUTHORITY\LocalService"

# icacls com conferencia do codigo de saida. Ate a 1.4.27 o resultado era
# ignorado e uma falha deixava o arquivo aberto sem ninguem saber.
function Invoke-SgIcacls([string]$Alvo, [string[]]$Parametros) {
  $saida = & icacls.exe $Alvo @Parametros 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "icacls falhou em '$Alvo' (codigo $LASTEXITCODE): $($saida -join ' ')"
  }
}

function Remove-SgPermissoesAmplas([string]$Alvo, [switch]$TambemUsuarios) {
  $p = @("/remove:g", "*S-1-1-0", "/remove:g", "*S-1-5-11")
  if ($TambemUsuarios) { $p += @("/remove:g", $SID_USUARIOS) }
  Invoke-SgIcacls $Alvo $p
}

# Pasta do sistema, logs\ e tmp\. Cria logs\ e tmp\ se faltarem.
# -SoAdministradores: para a copia de seguranca da versao anterior, que leva o
# .env junto e nao precisa ser lida por mais ninguem.
function Set-SgPermissoesPasta([string]$Destino, [switch]$SoAdministradores) {
  if ($SoAdministradores) {
    Invoke-SgIcacls $Destino @("/inheritance:r",
      "/grant:r", "${SID_ADMINS}:(OI)(CI)F",
      "/grant:r", "${SID_SYSTEM}:(OI)(CI)F")
    Remove-SgPermissoesAmplas $Destino -TambemUsuarios
    return
  }
  Invoke-SgIcacls $Destino @("/inheritance:r",
    "/grant:r", "${SID_ADMINS}:(OI)(CI)F",
    "/grant:r", "${SID_SYSTEM}:(OI)(CI)F",
    "/grant:r", "${SID_SERVICO}:(OI)(CI)RX",
    "/grant:r", "${SID_USUARIOS}:(OI)(CI)RX")
  Remove-SgPermissoesAmplas $Destino
  foreach ($sub in @("logs", "tmp")) {
    $p = Join-Path $Destino $sub
    New-Item -ItemType Directory -Path $p -Force | Out-Null
    Invoke-SgIcacls $p @("/inheritance:r",
      "/grant:r", "${SID_ADMINS}:(OI)(CI)F",
      "/grant:r", "${SID_SYSTEM}:(OI)(CI)F",
      "/grant:r", "${SID_SERVICO}:(OI)(CI)M")
    Remove-SgPermissoesAmplas $p -TambemUsuarios
  }
}

function Set-SgPermissoesEnv([string]$Arquivo) {
  Invoke-SgIcacls $Arquivo @("/inheritance:r",
    "/grant:r", "${SID_ADMINS}:F",
    "/grant:r", "${SID_SYSTEM}:F",
    "/grant:r", "${SID_SERVICO}:R")
  Remove-SgPermissoesAmplas $Arquivo -TambemUsuarios
}

# Copia o .env preenchido pela TI para a pasta do sistema SEM que o conteudo
# passe por um arquivo aberto: cria o destino vazio, restringe, e so entao
# grava os bytes. Regravar um arquivo existente mantem a permissao dele.
function Copy-SgEnvProtegido([string]$Origem, [string]$Destino) {
  $bytes = [IO.File]::ReadAllBytes($Origem)
  [IO.File]::WriteAllBytes($Destino, [byte[]]@())
  Set-SgPermissoesEnv $Destino
  [IO.File]::WriteAllBytes($Destino, $bytes)
}

# Servico Local, e nao Sistema Local (LocalSystem), que e a conta mais
# poderosa do Windows. O servico so le a pasta e o .env, grava em logs\ e
# tmp\, escuta numa porta acima de 1024 e fala com o SQL Server por login SQL.
#
# Pelo WMI (Win32_Service.Change), e nao pelo "nssm set ... ObjectName": a
# senha da conta e vazia, e argumento vazio para programa externo muda de
# comportamento entre as versoes do PowerShell. Equivale a, no cmd:
#   nssm set SGConexos ObjectName "NT AUTHORITY\LocalService" ""
function Set-SgContaServico([string]$Servico) {
  $svc = Get-CimInstance Win32_Service -Filter "Name='$Servico'"
  if (-not $svc) { throw "servico '$Servico' nao encontrado." }
  $r = Invoke-CimMethod -InputObject $svc -MethodName Change `
         -Arguments @{ StartName = $CONTA_SERVICO; StartPassword = "" }
  if ($r.ReturnValue -ne 0) {
    throw "nao foi possivel configurar o servico '$Servico' para a conta Servico Local (Win32_Service.Change devolveu $($r.ReturnValue))."
  }
}

# Chaves que a 1.4.28 passou a querer no .env, acrescentadas so quando faltam.
#   SG_PASTA_TEMP         arquivos temporarios (exportacao, importacao) dentro
#                         da instalacao, com a permissao restrita de tmp\.
#   SQLSERVER_TRUST_CERT  sem ela, o db-setup e as rotinas passaram a VALIDAR o
#                         certificado do SQL Server; um .env antigo sem a chave
#                         sempre aceitou o autoassinado, e a linha mantem isso.
function Add-SgChavesEnv([string]$Arquivo, [string]$Destino) {
  $txt = [IO.File]::ReadAllText($Arquivo)
  $novas = ""
  if ($txt -notmatch '(?m)^\s*SG_PASTA_TEMP\s*=') {
    $novas += "# Pasta dos arquivos temporarios do sistema (exportacao, importacao).`r`n"
    $novas += "SG_PASTA_TEMP=" + (Join-Path $Destino "tmp") + "`r`n"
  }
  if ($txt -notmatch '(?m)^\s*SQLSERVER_TRUST_CERT\s*=') {
    $novas += "# Aceita o certificado autoassinado do SQL Server (era o padrao implicito).`r`n"
    $novas += "SQLSERVER_TRUST_CERT=true`r`n"
  }
  if ($novas) {
    $sep = if ($txt.EndsWith("`n")) { "" } else { "`r`n" }
    [IO.File]::AppendAllText($Arquivo, $sep + "`r`n# --- acrescentado pelo kit 1.4.28 ---`r`n" + $novas)
    Write-Host "  .env complementado (SG_PASTA_TEMP / SQLSERVER_TRUST_CERT)"
  }
}

# O login do .env e o "sa"? So avisa: quem decide o login e a TI. O db-setup
# tambem avisa quando o login (com outro nome) e sysadmin.
function Test-SgLoginSa([hashtable]$Cfg) {
  if ($Cfg["SQLSERVER_USER"] -and ($Cfg["SQLSERVER_USER"] -ieq "sa")) {
    Write-Host ""
    Write-Host "ATENCAO: o .env usa o login 'sa', que tem controle total do SQL Server." -ForegroundColor Yellow
    Write-Host "  O sistema so precisa de db_owner no proprio banco. Peca ao DBA para rodar" -ForegroundColor Yellow
    Write-Host "  scripts\criar-login-sgconexos.sql e troque o login no .env" -ForegroundColor Yellow
    Write-Host "  (PROCEDIMENTO-INSTALACAO.md, secao 3.1)." -ForegroundColor Yellow
  }
}
