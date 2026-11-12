<#
  SGConexos - conferir (e, se pedido, ajustar) o nginx que publica o sistema.

  O SGConexos atras de um nginx precisa de quatro ajustes que o padrao do
  nginx nao tem (Instalacao em Producao, Anexo C; PROCEDIMENTO-INSTALACAO 5.6):

    CORPO   client_max_body_size >= 1024m    (padrao 1m: importacao da 413)
    TEMPO   proxy_read/send_timeout >= 3600s (padrao 60s: importacao da 504)
    BUFFER  proxy_buffering off              (avisos em tempo real param)
            proxy_request_buffering off
    PROTO   proxy_set_header X-Forwarded-Proto (cookie de sessao sem Secure)

  e o acesso por http redirecionado para https (REDIR80).

  MODOS
    -Modo Verificar   acha o nginx DESTE servidor que repassa para a porta do
                      SGConexos e diz o que falta. Nao altera nada.
    -Modo Aplicar     aplica o que falta: guarda copia de cada arquivo,
                      altera, valida com "nginx -t" e recarrega. Se a
                      validacao ou a recarga falhar, devolve os arquivos.
    -Modo Testar -Url https://nome
                      para nginx em OUTRO servidor: testa pelo endereco
                      (envio de 2 MB, redirecionamento e HTTPS). Nao altera nada.

  -Saida <arquivo>    grava o resultado em CHAVE=VALOR (usado pelo instalador).

  Uso a mao (PowerShell como Administrador), na pasta do SGConexos:
    powershell -ExecutionPolicy Bypass -File proxy\nginx-sgconexos.ps1
    powershell -ExecutionPolicy Bypass -File proxy\nginx-sgconexos.ps1 -Modo Aplicar
    powershell -ExecutionPolicy Bypass -File proxy\nginx-sgconexos.ps1 -Modo Testar -Url https://sgconexos.empresa.com.br
#>
param(
  [ValidateSet("Verificar", "Aplicar", "Testar")]
  [string]$Modo = "Verificar",
  [string]$Saida,
  [int]$Porta = 0,
  [string]$Url,
  # Para testes: usa este nginx em vez de procurar os processos em execucao.
  [string]$NginxExe,
  [string]$Prefixo,
  [string]$Conf
)
$ErrorActionPreference = "Stop"
$latin1 = [Text.Encoding]::GetEncoding(28591)

$resultado = [ordered]@{}
function Resultado($k, $v) { $resultado[$k] = $v }
function Gravar {
  if ($Saida) {
    $linhas = $resultado.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }
    [IO.File]::WriteAllLines($Saida, [string[]]$linhas, [Text.Encoding]::ASCII)
  }
}
function Dizer($t, $cor = "Gray") { Write-Host $t -ForegroundColor $cor }
function Ascii($t) {
  # O instalador le a saida como ASCII; acentos viram a letra sem acento.
  $n = ([string]$t).Normalize([Text.NormalizationForm]::FormD)
  (($n.ToCharArray() | Where-Object {
    [Globalization.CharUnicodeInfo]::GetUnicodeCategory($_) -ne [Globalization.UnicodeCategory]::NonSpacingMark
  }) -join "") -replace "[^\x20-\x7E]", " " -replace "\s+", " "
}
function Terminar($status, $detalhe = "") {
  Resultado "STATUS" $status
  if ($detalhe) { Resultado "DETALHE" (Ascii $detalhe) }
  Gravar
  exit 0
}

# Porta do SGConexos: a do .env da pasta onde este script esta (..\.env).
if ($Porta -le 0) {
  $Porta = 3000
  $envArq = Join-Path (Split-Path -Parent $PSScriptRoot) ".env"
  if (Test-Path $envArq) {
    foreach ($l in [IO.File]::ReadAllLines($envArq, $latin1)) {
      if ($l -match "^\s*PORT\s*=\s*(\d+)\s*$") { $Porta = [int]$Matches[1] }
    }
  }
}

$ITENS = [ordered]@{
  CORPO  = "client_max_body_size 1024m (envio da planilha na importacao)"
  TEMPO  = "proxy_read_timeout e proxy_send_timeout 3600s (operacoes longas)"
  BUFFER = "proxy_buffering off e proxy_request_buffering off (avisos em tempo real)"
  PROTO  = "proxy_set_header X-Forwarded-Proto `$scheme (cookie de sessao seguro)"
  REDIR80 = "acesso por http redirecionado para https"
}

# ═════════════════════════════════════════════════════════════════════════════
#  Modo Testar: nginx em outro servidor, so pelo endereco
# ═════════════════════════════════════════════════════════════════════════════
if ($Modo -eq "Testar") {
  if (-not $Url) { Dizer "Informe o endereco: -Url https://nome-do-sistema" Red; exit 1 }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  # O certificado e validado de verdade: certificado nao confiavel e um
  # problema que a TI precisa saber, nao algo a contornar no teste.
  $base = $Url.TrimEnd("/")
  $faltam = @()
  function Codigo($bloco) {
    try { $r = & $bloco; return @{ C = [int]$r.StatusCode; R = $r } }
    catch {
      if ($_.Exception.Response) { return @{ C = [int]$_.Exception.Response.StatusCode; R = $_.Exception.Response } }
      return @{ C = 0; R = $null; E = $_.Exception.Message }
    }
  }
  Dizer "`nTestando $base" Cyan
  $h = Codigo { Invoke-WebRequest "$base/health" -UseBasicParsing -TimeoutSec 20 }
  if ($h.C -ne 200) {
    $msg = if ($h.C -eq 0) { "nao respondeu ($($h.E)). Confira o nome, a rede e se o certificado e confiavel neste computador." } else { "respondeu $($h.C)." }
    Dizer "  $base/health $msg" Red
    Terminar "ERRO" "health $($h.C) $($h.E)"
  }
  Dizer "  OK  o sistema responde" Green
  if ($base -like "https:*") {
    if ($h.R.Headers["Strict-Transport-Security"]) { Dizer "  OK  o proxy informa que o acesso e https (X-Forwarded-Proto)" Green }
    else { Dizer "  !!  falta: $($ITENS.PROTO)" Yellow; $faltam += "PROTO" }
  }
  $corpo = New-Object byte[] 2000000
  $p = Codigo { Invoke-WebRequest "$base/health" -Method Post -Body $corpo -ContentType "application/octet-stream" -UseBasicParsing -TimeoutSec 60 }
  if ($p.C -eq 413) { Dizer "  !!  falta: $($ITENS.CORPO) - um envio de 2 MB foi recusado (413)" Yellow; $faltam += "CORPO" }
  else { Dizer "  OK  envio de 2 MB aceito" Green }
  if ($base -like "https:*") {
    $http = "http:" + $base.Substring(6)
    $r = Codigo { Invoke-WebRequest "$http/" -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 20 }
    $loc = if ($r.R) { [string]$r.R.Headers["Location"] } else { "" }
    if (($r.C -eq 301 -or $r.C -eq 302 -or $r.C -eq 307 -or $r.C -eq 308) -and $loc -like "https:*") {
      Dizer "  OK  http redireciona para https" Green
    } else { Dizer "  !!  falta: $($ITENS.REDIR80) (http respondeu $($r.C))" Yellow; $faltam += "REDIR80" }
  }
  Dizer "  ..  o tempo limite (3600s) nao da para testar pelo endereco: confira na configuracao." Gray
  Resultado "FALTA" ($faltam -join ",")
  if ($faltam) { Terminar "FALTA" } else { Terminar "OK" }
}

# ═════════════════════════════════════════════════════════════════════════════
#  Achar o nginx deste servidor
# ═════════════════════════════════════════════════════════════════════════════
function Arg($linha, $opcao) {
  if ($linha -match "\s$opcao\s+`"([^`"]+)`"") { return $Matches[1] }
  if ($linha -match "\s$opcao\s+(\S+)") { return $Matches[1] }
  return $null
}
$instancias = @()
if ($NginxExe) {
  $pre = if ($Prefixo) { $Prefixo } else { Split-Path -Parent $NginxExe }
  $instancias += @{ Exe = $NginxExe; Prefixo = $pre; Conf = $Conf }
} else {
  $procs = @(Get-CimInstance Win32_Process -Filter "Name='nginx.exe'" -ErrorAction SilentlyContinue)
  foreach ($p in $procs) {
    if (-not $p.ExecutablePath) { continue }
    $cl = " " + [string]$p.CommandLine
    $pre = Arg $cl "-p"
    if (-not $pre) { $pre = Split-Path -Parent $p.ExecutablePath }
    $c = Arg $cl "-c"
    $chave = "$($p.ExecutablePath)|$pre|$c".ToLower()
    if (-not ($instancias | Where-Object { $_.Chave -eq $chave })) {
      $instancias += @{ Exe = $p.ExecutablePath; Prefixo = $pre.TrimEnd("\", "/"); Conf = $c; Chave = $chave }
    }
  }
}
if (-not $instancias) { Dizer "Nenhum nginx em execucao neste servidor." ; Terminar "SEM_NGINX" }

# ═════════════════════════════════════════════════════════════════════════════
#  Leitura da configuracao (com os include expandidos)
# ═════════════════════════════════════════════════════════════════════════════
# Cada palavra guarda arquivo e linha: e isso que permite alterar o arquivo
# certo, inclusive quando o bloco do SGConexos esta num arquivo incluido.

function Tokens($arquivo) {
  $txt = [IO.File]::ReadAllText($arquivo, $latin1)
  $lista = New-Object Collections.Generic.List[object]
  $i = 0; $linha = 1; $n = $txt.Length
  while ($i -lt $n) {
    $ch = $txt[$i]
    if ($ch -eq "`n") { $linha++; $i++; continue }
    if ([char]::IsWhiteSpace($ch)) { $i++; continue }
    if ($ch -eq "#") { while ($i -lt $n -and $txt[$i] -ne "`n") { $i++ }; continue }
    if ($ch -eq "{" -or $ch -eq "}" -or $ch -eq ";") {
      $lista.Add(@{ T = [string]$ch; F = $arquivo; L = $linha; S = $true }); $i++; continue
    }
    $ini = $linha; $sb = New-Object Text.StringBuilder
    if ($ch -eq '"' -or $ch -eq "'") {
      $q = $ch; $i++
      while ($i -lt $n -and $txt[$i] -ne $q) {
        if ($txt[$i] -eq "\" -and $i + 1 -lt $n) { [void]$sb.Append($txt[$i + 1]); $i += 2; continue }
        if ($txt[$i] -eq "`n") { $linha++ }
        [void]$sb.Append($txt[$i]); $i++
      }
      $i++
    } else {
      while ($i -lt $n -and -not [char]::IsWhiteSpace($txt[$i]) -and "{};".IndexOf($txt[$i]) -lt 0) {
        [void]$sb.Append($txt[$i]); $i++
      }
    }
    $lista.Add(@{ T = $sb.ToString(); F = $arquivo; L = $ini; S = $false })
  }
  return , $lista
}

function Expandir($arquivo, $dirConf, $profundidade) {
  if ($profundidade -gt 20) { throw "include em ciclo a partir de $arquivo" }
  $tk = Tokens $arquivo
  $saida = New-Object Collections.Generic.List[object]
  $i = 0
  while ($i -lt $tk.Count) {
    $t = $tk[$i]
    if (-not $t.S -and $t.T -eq "include" -and $i + 2 -lt $tk.Count -and $tk[$i + 2].T -eq ";" -and -not $tk[$i + 1].S) {
      $alvo = $tk[$i + 1].T
      if (-not [IO.Path]::IsPathRooted($alvo)) { $alvo = Join-Path $dirConf $alvo }
      $arquivos = @(Get-ChildItem -Path $alvo -File -ErrorAction SilentlyContinue | Sort-Object FullName)
      foreach ($a in $arquivos) { $saida.AddRange((Expandir $a.FullName $dirConf ($profundidade + 1))) }
      $i += 3; continue
    }
    $saida.Add($t); $i++
  }
  return , $saida
}

# Arvore: cada no = @{ Nome; Args; Filhos; F; L; AbreF; AbreL; FechaF; FechaL; Pai }
function Arvore($tk) {
  $raiz = @{ Nome = "(raiz)"; Args = @(); Filhos = New-Object Collections.Generic.List[object]; Pai = $null }
  $atual = $raiz; $palavras = @()
  foreach ($t in $tk) {
    if (-not $t.S) { $palavras += $t; continue }
    if ($t.T -eq ";") {
      if ($palavras) {
        $atual.Filhos.Add(@{ Nome = $palavras[0].T; Args = @($palavras | Select-Object -Skip 1 | ForEach-Object { $_.T });
                             F = $palavras[0].F; L = $palavras[0].L; FimL = $t.L; FimF = $t.F; Filhos = $null; Pai = $atual })
      }
      $palavras = @()
    } elseif ($t.T -eq "{") {
      $no = @{ Nome = $palavras[0].T; Args = @($palavras | Select-Object -Skip 1 | ForEach-Object { $_.T });
               F = $palavras[0].F; L = $palavras[0].L; AbreF = $t.F; AbreL = $t.L;
               Filhos = New-Object Collections.Generic.List[object]; Pai = $atual }
      $atual.Filhos.Add($no); $atual = $no; $palavras = @()
    } elseif ($t.T -eq "}") {
      $atual.FechaF = $t.F; $atual.FechaL = $t.L; $atual = $atual.Pai; $palavras = @()
    }
  }
  return $raiz
}

# "return , @(...)": sem a virgula, uma lista de UM item sai da funcao como o
# item solto, e $lista[-1] passa a indexar a tabela em vez da lista.
function Diretivas($bloco, $nome) { return , @($bloco.Filhos | Where-Object { $null -eq $_.Filhos -and $_.Nome -eq $nome }) }
function Blocos($bloco, $nome) { return , @($bloco.Filhos | Where-Object { $null -ne $_.Filhos -and $_.Nome -eq $nome }) }
# Argumento de volta ao texto do nginx: vazio ou com espaco/especial vai entre aspas.
function Q($a) { if ($a -eq "" -or $a -match "[\s;{}#'`"]") { '"' + ($a -replace '"', '\"') + '"' } else { $a } }
function LocationsDe($bloco) {
  $r = @()
  foreach ($l in (Blocos $bloco "location")) { $r += $l; $r += LocationsDe $l }
  return , $r
}

function Tamanho($v) {   # bytes; 0 = sem limite
  if ($v -match "^(\d+)([kKmMgG]?)$") {
    $n = [double]$Matches[1]
    switch ($Matches[2].ToLower()) { "k" { $n *= 1KB } "m" { $n *= 1MB } "g" { $n *= 1GB } }
    return $n
  }
  return -1
}
function Segundos($v) {
  $total = 0.0
  foreach ($m in [regex]::Matches($v, "(\d+)(ms|s|m|h|d|w|M|y)?")) {
    $n = [double]$m.Groups[1].Value
    switch -CaseSensitive ($m.Groups[2].Value) {
      "ms" { $n /= 1000 } "m" { $n *= 60 } "h" { $n *= 3600 } "d" { $n *= 86400 }
      "w" { $n *= 604800 } "M" { $n *= 2592000 } "y" { $n *= 31536000 }
    }
    $total += $n
  }
  return $total
}

# O valor que vale para a location: o mais interno que define a diretiva.
function Efetivo($nome, $loc) {
  $b = $loc
  while ($b) {
    $d = Diretivas $b $nome
    if ($d) { return @{ Valor = ($d[-1].Args -join " "); No = $d[-1]; Bloco = $b } }
    $b = $b.Pai
  }
  return $null
}
# proxy_set_header nao soma entre niveis: vale o conjunto do nivel mais interno
# que tiver algum.
function NivelCabecalhos($loc) {
  $b = $loc
  while ($b) {
    if (Diretivas $b "proxy_set_header") { return $b }
    $b = $b.Pai
  }
  return $null
}

function Analisar($inst) {
  $pre = $inst.Prefixo
  $conf = $inst.Conf
  if (-not $conf) { $conf = Join-Path $pre "conf\nginx.conf" }
  elseif (-not [IO.Path]::IsPathRooted($conf)) { $conf = Join-Path $pre $conf }
  if (-not (Test-Path $conf)) { return @{ Erro = "configuracao $conf nao encontrada" } }
  $dirConf = Split-Path -Parent (Resolve-Path $conf).Path
  $raiz = Arvore (Expandir (Resolve-Path $conf).Path $dirConf 0)
  $http = (Blocos $raiz "http") | Select-Object -First 1
  if (-not $http) { return @{ Conf = $conf; Alvos = @() } }

  $padraoPorta = "^(https?://)?(127\.0\.0\.1|localhost|\[::1\]):$Porta(/.*)?$"
  $upstreams = @()
  foreach ($u in (Blocos $http "upstream")) {
    foreach ($s in (Diretivas $u "server")) {
      if ($s.Args[0] -match "^(127\.0\.0\.1|localhost|\[::1\]):$Porta$") { $upstreams += $u.Args[0] }
    }
  }
  $alvos = @()
  foreach ($srv in (Blocos $http "server")) {
    foreach ($loc in (LocationsDe $srv)) {
      foreach ($pp in (Diretivas $loc "proxy_pass")) {
        $dest = $pp.Args[0]
        $host_ = ($dest -replace "^https?://", "") -replace "/.*$", ""
        if ($dest -match $padraoPorta -or $upstreams -contains $host_) {
          $alvos += @{ Server = $srv; Loc = $loc; Http = $http }
        }
      }
    }
  }
  return @{ Conf = $conf; Http = $http; Alvos = $alvos }
}

function NomesDe($srv) { return , @((Diretivas $srv "server_name") | ForEach-Object { $_.Args } | Where-Object { $_ -and $_ -ne "_" }) }
function EscutaHttps($srv) {
  foreach ($l in (Diretivas $srv "listen")) { if (($l.Args -join " ") -match "(^|:)443\b|\bssl\b") { return $true } }
  return $false
}
function Escuta80($srv) {
  $ls = Diretivas $srv "listen"
  if (-not $ls) { return $true }   # sem listen = porta 80
  foreach ($l in $ls) { if ($l.Args[0] -match "(^|:)80$") { return $true } }
  return $false
}

function Faltas($a) {
  $loc = $a.Loc; $srv = $a.Server
  $f = [ordered]@{}
  $cmbs = Efetivo "client_max_body_size" $loc
  $t = if ($cmbs) { Tamanho $cmbs.Valor } else { 1MB }
  if (-not ($t -eq 0 -or $t -ge 1GB)) { $f.CORPO = $true }
  foreach ($d in "proxy_read_timeout", "proxy_send_timeout") {
    $e = Efetivo $d $loc
    $s = if ($e) { Segundos $e.Valor } else { 60 }
    if ($s -lt 3600) { $f.TEMPO = $true }
  }
  foreach ($d in "proxy_buffering", "proxy_request_buffering") {
    $e = Efetivo $d $loc
    if (-not $e -or $e.Valor -ne "off") { $f.BUFFER = $true }
  }
  $nivel = NivelCabecalhos $loc
  $temProto = $false
  if ($nivel) {
    foreach ($h in (Diretivas $nivel "proxy_set_header")) { if ($h.Args[0] -ieq "X-Forwarded-Proto") { $temProto = $true } }
  }
  if (-not $temProto) { $f.PROTO = $true }
  if (EscutaHttps $srv) {
    $nomes = NomesDe $srv
    if ($nomes) {
      $redir = $false; $outro80 = $false
      foreach ($s2 in (Blocos $a.Http "server")) {
        if ($s2 -eq $srv -or -not (Escuta80 $s2)) { continue }
        if (-not ((NomesDe $s2) | Where-Object { $nomes -contains $_ })) { continue }
        $ret = Diretivas $s2 "return"
        if ($ret | Where-Object { ($_.Args -join " ") -match "^30[1278]\s+https://" }) { $redir = $true } else { $outro80 = $true }
      }
      if (-not $redir) { if ($outro80) { $f.REDIR80_MANUAL = $true } else { $f.REDIR80 = $true } }
    }
  }
  return $f
}

$escolhida = $null; $analise = $null
foreach ($inst in $instancias) {
  try { $an = Analisar $inst } catch { $an = @{ Erro = $_.Exception.Message } }
  if ($an.Erro) { Dizer "nginx $($inst.Exe): $($an.Erro)" Yellow; continue }
  if ($an.Alvos) { $escolhida = $inst; $analise = $an; break }
}
if (-not $escolhida) {
  Dizer "Ha nginx neste servidor, mas nenhum repassa para a porta $Porta do SGConexos."
  Terminar "NAO_PUBLICA"
}
Resultado "NGINX" $escolhida.Exe
Resultado "CONF" $analise.Conf

$faltaTotal = [ordered]@{}
foreach ($a in $analise.Alvos) { foreach ($k in (Faltas $a).Keys) { $faltaTotal[$k] = $true } }
Resultado "ARQUIVO" ($analise.Alvos[0].Loc.F)
$codigos = @($faltaTotal.Keys | Where-Object { $_ -ne "REDIR80_MANUAL" })
Resultado "FALTA" ($codigos -join ",")
if ($faltaTotal.Contains("REDIR80_MANUAL")) { Resultado "AVISO" "REDIR80_MANUAL" }

Dizer "`nnginx: $($escolhida.Exe)  (configuracao $($analise.Conf))" Cyan
Dizer "Bloco do SGConexos em $($analise.Alvos[0].Loc.F), linha $($analise.Alvos[0].Loc.L)"
foreach ($k in $ITENS.Keys) {
  if ($faltaTotal.Contains($k)) { Dizer "  !!  falta: $($ITENS[$k])" Yellow } else { Dizer "  OK  $($ITENS[$k])" Green }
}
if ($faltaTotal.Contains("REDIR80_MANUAL")) {
  Dizer "  ..  ha um bloco na porta 80 para este nome que nao redireciona; ajuste-o a mao." Yellow
}

if ($Modo -eq "Verificar" -or -not $codigos) {
  if ($codigos) { Terminar "FALTA" } else { Terminar "OK" }
}

# ═════════════════════════════════════════════════════════════════════════════
#  Aplicar
# ═════════════════════════════════════════════════════════════════════════════
$MARCA = "# [SGConexos $(Get-Date -Format 'dd/MM/yyyy')]"
$insercoes = @{}     # arquivo -> lista de @{ Depois = linha; Linhas = string[] }
$comentar = @{}      # arquivo -> linhas a comentar
function Inserir($f, $depois, [string[]]$linhas) {
  if (-not $insercoes.ContainsKey($f)) { $insercoes[$f] = New-Object Collections.Generic.List[object] }
  $insercoes[$f].Add(@{ Depois = $depois; Linhas = $linhas })
}
function Comentar($no) {
  if ($no.L -ne $no.FimL -or $no.F -ne $no.FimF) { throw "a diretiva $($no.Nome) em $($no.F):$($no.L) ocupa mais de uma linha; ajuste a mao." }
  if (-not $comentar.ContainsKey($no.F)) { $comentar[$no.F] = New-Object Collections.Generic.List[int] }
  $comentar[$no.F].Add($no.L)
}
function AbreSozinho($bloco) {
  # A chave de abertura precisa terminar a linha (nada depois dela na mesma linha).
  $outros = @($bloco.Filhos | Where-Object { $_.F -eq $bloco.AbreF -and $_.L -eq $bloco.AbreL })
  if ($outros -or ($bloco.FechaF -eq $bloco.AbreF -and $bloco.FechaL -eq $bloco.AbreL)) {
    throw "o bloco $($bloco.Nome) em $($bloco.AbreF):$($bloco.AbreL) esta numa linha so; ajuste a mao."
  }
}

try {
  $feitas = @{}
  foreach ($a in $analise.Alvos) {
    $loc = $a.Loc; $srv = $a.Server
    $f = Faltas $a
    $novas = @()
    $trocar = @()
    if ($f.CORPO)  { $trocar += @{ N = "client_max_body_size"; V = "1024m" } }
    if ($f.TEMPO)  { $trocar += @{ N = "proxy_read_timeout"; V = "3600s" }; $trocar += @{ N = "proxy_send_timeout"; V = "3600s" } }
    if ($f.BUFFER) { $trocar += @{ N = "proxy_buffering"; V = "off" }; $trocar += @{ N = "proxy_request_buffering"; V = "off" } }
    foreach ($t in $trocar) {
      foreach ($d in (Diretivas $loc $t.N)) { Comentar $d }
      $novas += "$($t.N) $($t.V);"
    }
    if ($f.PROTO) {
      $nivel = NivelCabecalhos $loc
      $linhaProto = 'proxy_set_header X-Forwarded-Proto $scheme;'
      if (-not $nivel -or $nivel -eq $loc) { $novas += $linhaProto }
      elseif ($nivel -eq $srv) {
        AbreSozinho $srv
        Inserir $srv.AbreF $srv.AbreL @("    $MARCA cabecalho exigido pelo SGConexos", "    $linhaProto")
      } else {
        # Cabecalhos no nivel http: definir um na location descartaria os
        # herdados. Copia os herdados para a location, junto com o novo.
        foreach ($h in (Diretivas $nivel "proxy_set_header")) { $novas += "proxy_set_header $(($h.Args | ForEach-Object { Q $_ }) -join ' ');" }
        $novas += $linhaProto
      }
    }
    if ($novas) {
      $chave = "$($loc.AbreF)|$($loc.AbreL)"
      if (-not $feitas.ContainsKey($chave)) {
        AbreSozinho $loc
        # Recuo do bloco + 4, para as linhas novas ficarem alinhadas com as dele.
        $linhaLoc = ([IO.File]::ReadAllLines($loc.F, $latin1))[$loc.L - 1]
        $recuo = ([regex]::Match($linhaLoc, "^\s*").Value) + "    "
        Inserir $loc.AbreF $loc.AbreL (@("$recuo$MARCA ajustes exigidos pelo SGConexos (Instalacao em Producao, Anexo C)") + ($novas | ForEach-Object { "$recuo$_" }))
        $feitas[$chave] = $true
      }
    }
    if ($f.REDIR80) {
      $chave = "redir|$($srv.FechaF)|$($srv.FechaL)"
      if (-not $feitas.ContainsKey($chave)) {
        $nomes = (NomesDe $srv) -join " "
        # Mesmo endereco do bloco https (ex.: 10.0.0.5:443 -> 10.0.0.5:80).
        $escuta = "80"
        $l1 = (Diretivas $srv "listen") | Select-Object -First 1
        if ($l1 -and $l1.Args[0] -match "^(.+):\d+$") { $escuta = "$($Matches[1]):80" }
        Inserir $srv.FechaF $srv.FechaL @(
          "",
          "$MARCA acesso por http vai para https",
          "server {",
          "    listen      $escuta;",
          "    server_name $nomes;",
          "    return 301  https://`$host`$request_uri;",
          "}"
        )
        $feitas[$chave] = $true
      }
    }
  }
} catch {
  Dizer "`nNao foi possivel ajustar automaticamente: $($_.Exception.Message)" Red
  Terminar "ERRO" $_.Exception.Message
}

$arquivos = @($insercoes.Keys) + @($comentar.Keys) | Sort-Object -Unique
$carimbo = Get-Date -Format "yyyyMMdd-HHmmss"
$copias = @{}
foreach ($arq in $arquivos) {
  $copia = "$arq.antes-sgconexos-$carimbo"
  Copy-Item $arq $copia -Force
  $copias[$arq] = $copia
  $txt = [IO.File]::ReadAllText($arq, $latin1)
  $nl = if ($txt.Contains("`r`n")) { "`r`n" } else { "`n" }
  $linhas = [Collections.Generic.List[string]]($txt -split "`r?`n")
  if ($comentar.ContainsKey($arq)) {
    foreach ($n in $comentar[$arq]) { $linhas[$n - 1] = "# [SGConexos] substituida: " + $linhas[$n - 1] }
  }
  if ($insercoes.ContainsKey($arq)) {
    # De baixo para cima, para as linhas de cima nao mudarem de numero.
    foreach ($ins in ($insercoes[$arq] | Sort-Object { $_.Depois } -Descending)) {
      $linhas.InsertRange($ins.Depois, [string[]]$ins.Linhas)
    }
  }
  [IO.File]::WriteAllText($arq, ($linhas -join $nl), $latin1)
}
Resultado "BACKUP" (($copias.Values) -join ";")

function Nginx([string[]]$argumentos) {
  # Barra normal: uma barra invertida no fim do argumento escaparia a aspa no Windows.
  $todos = @("-p", (($escolhida.Prefixo -replace "\\", "/").TrimEnd("/") + "/"))
  if ($escolhida.Conf) { $todos += @("-c", $escolhida.Conf) }
  $todos += $argumentos
  $eap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  try { $saidaN = & $escolhida.Exe @todos 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $eap }
  return @{ Codigo = $LASTEXITCODE; Texto = ($saidaN -join " ") }
}
function Devolver {
  foreach ($k in $copias.Keys) { Copy-Item $copias[$k] $k -Force }
}

Push-Location $escolhida.Prefixo
try {
  $teste = Nginx @("-t")
  if ($teste.Codigo -ne 0) {
    Devolver
    Dizer "`nnginx -t recusou a configuracao ajustada; os arquivos foram devolvidos:`n$($teste.Texto)" Red
    Terminar "ERRO" ("nginx -t recusou: " + $teste.Texto)
  }
  $rec = Nginx @("-s", "reload")
  if ($rec.Codigo -ne 0) {
    Devolver
    Dizer "`nA recarga do nginx falhou; os arquivos foram devolvidos:`n$($rec.Texto)" Red
    Terminar "ERRO" ("nginx -s reload falhou: " + $rec.Texto)
  }
} finally { Pop-Location }

foreach ($k in $copias.Keys) { Dizer "  copia do original: $($copias[$k])" }
Dizer "`nAjustes aplicados, validados (nginx -t) e recarregados." Green
Terminar "APLICADO"
