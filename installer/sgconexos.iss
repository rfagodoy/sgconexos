; ============================================================================
;  Instalador do Sistema de Gestão de Conexos (SGConexos)
;  Inno Setup 6 — compile com ISCC.exe sgconexos.iss (ver LEIA-ME.md)
;
;  Antes de compilar, rode  montar-payload.ps1  para gerar a pasta payload\
;  (app buildado + node_modules de produção + node.exe + nssm.exe + db/).
;
;  Assume que o SQL Server 2016+ JÁ EXISTE — na própria máquina ou em outro
;  servidor da rede. O assistente coleta a conexão, TESTA antes de instalar e
;  só então cria/configura o banco. Instalar o SQL Express fica para uma versão
;  futura.
;
;  ATENÇÃO — ESTE ARQUIVO É UTF-8 COM BOM. O Inno só lê o .iss como UTF-8 se o
;  BOM estiver presente; sem ele, todo texto acentuado do assistente aparece
;  embaralhado para o cliente. Se seu editor remover o BOM ao salvar, os textos
;  das telas vão quebrar.
; ============================================================================

#define AppName "SGConexos"
#define AppNomeLongo "Sistema de Gestao de Conexos"
#define AppVersion "1.4.30"
#define AppPublisher "Record"
#define ServiceName "SGConexos"

[Setup]
AppId={{7C2E9A10-9C3B-4E2A-8B1D-5A2F0C4E9B10}
AppName={#AppNomeLongo}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
; No modo silencioso nao ha tela de pasta: a atualizacao tem de acontecer na
; pasta da instalacao encontrada, senao o setup instalaria uma segunda copia em
; "Arquivos de Programas" e o servico continuaria apontando para a antiga.
DefaultDirName={code:PastaPadrao}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
OutputBaseFilename=sgconexos-setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
; Precisa de admin: instala serviço do Windows e abre o firewall.
PrivilegesRequired=admin
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
; Logotipo Conexus: icone do setup.exe e imagens do assistente.
SetupIconFile=sgconexos.ico
WizardImageFile=assistente-grande.bmp
WizardSmallImageFile=assistente-pequeno.bmp
DisableWelcomePage=no
UninstallDisplayName={#AppNomeLongo}
; A pasta escolhida pode já existir (atualização de uma instalação manual);
; quem avisa sobre isso é a nossa tela de instalação anterior, com contexto.
DirExistsWarning=no

; --- Assinatura de codigo (opcional) ---------------------------------------
; Sem assinar, o Windows SmartScreen mostra "editor desconhecido". Com um
; certificado de assinatura de codigo instalado no Windows (token, ou .pfx
; importado), compile assim para assinar o setup.exe E o desinstalador:
;
;   ISCC /DSIGN ^
;     /Ssgconexos="signtool.exe sign /fd sha256 /sha1 IMPRESSAO_DIGITAL /tr http://timestamp.digicert.com /td sha256 $f" ^
;     installer\sgconexos.iss
;
; (signtool.exe vem do Windows SDK.) Sem /DSIGN, compila normal, sem assinar.
; Atalho: installer\compilar-assinado.ps1 -Impressao <impressao digital> monta
; esta linha, acha o signtool e confere a assinatura no exe gerado. A senha do
; certificado nunca vai na linha de comando (1.4.28).
#ifdef SIGN
SignTool=sgconexos
SignedUninstaller=yes
#endif

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Files]
; Todo o conteúdo montado por montar-payload.ps1
Source: "payload\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Dirs]
; Pastas graváveis pelo serviço: logs e arquivos temporários (exportação,
; importação). As permissões são aplicadas em ProtegerPastas (1.4.28): só
; Administradores, SYSTEM e a conta do serviço (Serviço Local) entram nelas.
Name: "{app}\logs"
Name: "{app}\tmp"

[Icons]
Name: "{group}\Abrir o {#AppName} no navegador"; Filename: "{code:GetUrl}"
Name: "{group}\Pasta de logs"; Filename: "{app}\logs"
Name: "{group}\Desinstalar o {#AppName}"; Filename: "{uninstallexe}"

[Run]
; Configuração do banco, criação do serviço e firewall acontecem em [Code]
; (CurStepChanged/ssPostInstall). Ficaram lá porque aqui não dá para verificar
; se cada passo deu certo: com Flags runhidden, uma falha do db-setup ou um
; "serviço já existe" passavam batidos e o instalador dizia "concluído" com o
; sistema quebrado — foi exatamente o que aconteceu em campo.
Filename: "{code:GetUrl}"; Description: "Abrir o {#AppName} no navegador"; \
  Flags: postinstall shellexec skipifsilent; Check: InstalacaoOk

[UninstallRun]
Filename: "{app}\nssm.exe"; Parameters: "stop {#ServiceName}"; Flags: runhidden waituntilterminated; RunOnceId: "StopSvc"
Filename: "{app}\nssm.exe"; Parameters: "remove {#ServiceName} confirm"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveSvc"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#AppNomeLongo}"""; Flags: runhidden waituntilterminated; RunOnceId: "DelFw"
Filename: "{sys}\schtasks.exe"; Parameters: "/Delete /TN ""SGConexos\Backup diario"" /F"; Flags: runhidden waituntilterminated; RunOnceId: "DelBackup"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\logs"
Type: filesandordirs; Name: "{app}\tmp"
; O .env NÃO é apagado aqui: ele guarda servidor, usuário e senha do banco, e
; quem desinstala para reinstalar perderia tudo isso sem perceber. A pergunta é
; feita em CurUninstallStepChanged, e só então o arquivo é removido.

[Code]
const
  SERVICO = 'SGConexos';
  REGRA_FW = 'Sistema de Gestao de Conexos';
  CHAVE_SERVICO = 'SYSTEM\CurrentControlSet\Services\SGConexos';
  CHAVE_DESINST = 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{7C2E9A10-9C3B-4E2A-8B1D-5A2F0C4E9B10}_is1';
  DRIVE_REMOVIVEL = 2;
  DRIVE_FIXO      = 3;
  DRIVE_REDE      = 4;
  DRIVE_CDROM     = 5;
  GB = 1073741824;
  { Contas por SID, que vale em Windows de qualquer idioma (1.4.28). }
  SID_ADMINS  = '*S-1-5-32-544';
  SID_SYSTEM  = '*S-1-5-18';
  SID_SERVICO = '*S-1-5-19';      { NT AUTHORITY\LocalService: a conta do serviço }
  SID_USUARIOS = '*S-1-5-32-545';
  CONTA_SERVICO = 'NT AUTHORITY\LocalService';

{ GetDriveType do Windows: é o que distingue disco local de unidade mapeada.
  Instalar em unidade de rede compila e copia, mas o serviço nunca sobe — ele
  roda como Serviço Local, que não enxerga mapeamento de usuário. }
function GetDriveTypeW(lpRootPathName: String): Cardinal;
  external 'GetDriveTypeW@kernel32.dll stdcall';

var
  { --- instalação anterior detectada --- }
  AntAchou, AntServico, AntRodando, AntNginx: Boolean;
  { A regra do firewall da porta do sistema existia antes desta instalação?
    (1.4.12) Na atualização, ausente = a TI fechou a porta de propósito. }
  AntRegraFw: Boolean;
  AntPasta, AntVersao, AntUninstall, AntTipo: String;

  { --- atualização --- }
  { `.env` da instalação encontrada, lido inteiro. Numa atualização ele é a
    FONTE da configuração: o assistente não pergunta nada de banco, e o arquivo
    é preservado como está — só as chaves que a versão nova passou a exigir são
    acrescentadas ao fim. Reescrever do zero apagaria ajustes que o cliente
    tenha feito à mão (SMTP, HEAP_MB, porta). }
  EnvAnterior: TArrayOfString;
  EnvLido: Boolean;
  { Caminho do backup .bak feito antes das migrations; '' quando não houve. }
  BackupFeito: String;
  { Pasta com a cópia dos arquivos da versão anterior, para desfazer a troca se
    o serviço não subir. '' quando não houve. }
  RollbackPasta: String;
  ModoSilencioso: Boolean;
  { Descartavel: Exec exige um var para o codigo de saida. }
  CodigoIgnorado: Integer;

  { --- páginas --- }
  PagAnterior: TWizardPage;
  { Redefinir a senha do admin na atualização (1.4.12). Desmarcada por padrão:
    a senha inicial é conhecida (o fornecedor a informa), então só volta a ela
    quando alguém pede, no servidor, como administrador. }
  PagAdmin: TWizardPage;
  ChkSenhaAdmin: TNewCheckBox;

  { Atualização com o .env usando login sysadmin (o "sa", em geral): oferece
    passar para o login dedicado (1.4.28). Marcada por padrão. }
  PagLoginApp: TWizardPage;
  ChkTrocarLogin: TNewCheckBox;
  LblLoginApp: TNewStaticText;
  LoginEnvVerificado, LoginEnvSysadmin: Boolean;
  { Arquivo temporário com o login de instalação, só durante o db-setup. }
  ArqCredSetup: String;
  RbAtualizar, RbLimpo: TNewRadioButton;

  LblDiscos: TNewStaticText;

  PagLocal: TWizardPage;
  RbBancoLocal, RbBancoRemoto: TNewRadioButton;

  PagServidor: TWizardPage;
  EdHost, EdPorta, EdInstancia: TNewEdit;
  RbInstPadrao, RbInstNomeada: TNewRadioButton;
  ChkConfiarCert: TNewCheckBox;

  PagLogin: TInputQueryWizardPage;

  PagBanco: TWizardPage;
  EdBanco: TNewEdit;
  RbCriarBanco, RbBancoExiste: TNewRadioButton;

  PagTeste: TWizardPage;
  BtnTestar: TNewButton;
  MemoTeste: TNewMemo;
  ChkIgnorarTeste: TNewCheckBox;
  TesteOk: Boolean;
  TesteAssinatura: String;

  PagApp: TWizardPage;
  EdPortaApp: TNewEdit;
  RbDireto, RbNginx: TNewRadioButton;
  ChkBackup: TNewCheckBox;

  PagSmtp: TInputQueryWizardPage;

  { --- resultado da instalação --- }
  BancoFalhou, ServicoFalhou: Boolean;

{ ========================================================================== }
{  Utilidades                                                                 }
{ ========================================================================== }

{ Pasta padrao da instalacao. Numa atualizacao (inclusive silenciosa) e a pasta
  ja existente; numa instalacao nova, "Arquivos de Programas". }
function PastaPadrao(Param: String): String;
begin
  if AntPasta <> '' then
    Result := AntPasta
  else
    Result := ExpandConstant('{autopf}\{#AppName}');
end;

function EhAtualizar(): Boolean;
begin
  { No modo silencioso não há radio button: achou instalação, é atualização. }
  if ModoSilencioso then begin
    Result := AntAchou;
    exit;
  end;
  Result := AntAchou and (RbAtualizar <> nil) and RbAtualizar.Checked;
end;

{ --------------------------------------------------------------------------
  Versão: comparação numérica campo a campo.

  Comparar como TEXTO erraria justamente onde importa: '1.10.0' < '1.9.0' na
  ordem alfabética. Devolve -1, 0 ou 1.
  -------------------------------------------------------------------------- }
function CampoVersao(const V: String; N: Integer): Integer;
var
  S: String;
  i, p: Integer;
begin
  S := V;
  for i := 1 to N do begin
    p := Pos('.', S);
    if p = 0 then begin
      if i = N then break;
      S := '';
      break;
    end;
    if i = N then S := Copy(S, 1, p - 1)
    else S := Copy(S, p + 1, MaxInt);
  end;
  { Corta sufixo de pré-lançamento ('1.2.0-rc1' -> '1.2.0'). }
  p := Pos('-', S);
  if p > 0 then S := Copy(S, 1, p - 1);
  Result := StrToIntDef(Trim(S), 0);
end;

function CompararVersao(const A, B: String): Integer;
var
  i, ca, cb: Integer;
begin
  Result := 0;
  for i := 1 to 4 do begin
    ca := CampoVersao(A, i);
    cb := CampoVersao(B, i);
    if ca > cb then begin Result := 1; exit; end;
    if ca < cb then begin Result := -1; exit; end;
  end;
end;

{ --------------------------------------------------------------------------
  `.env` da instalação encontrada.
  -------------------------------------------------------------------------- }
procedure LerEnvAnterior();
begin
  EnvLido := False;
  SetArrayLength(EnvAnterior, 0);
  if AntPasta = '' then exit;
  EnvLido := LoadStringsFromFile(AddBackslash(AntPasta) + '.env', EnvAnterior);
end;

{ Valor de uma chave do `.env` lido, ou '' se não existir. }
function EnvValor(const Chave: String): String;
var
  i, p: Integer;
  L: String;
begin
  Result := '';
  for i := 0 to GetArrayLength(EnvAnterior) - 1 do begin
    L := Trim(EnvAnterior[i]);
    if (L = '') or (Copy(L, 1, 1) = '#') then continue;
    p := Pos('=', L);
    if p = 0 then continue;
    if CompareText(Trim(Copy(L, 1, p - 1)), Chave) = 0 then begin
      Result := Trim(Copy(L, p + 1, MaxInt));
      { Mesma leitura dos .mjs: aspas em volta do valor não fazem parte dele. }
      if (Length(Result) >= 2) and (Copy(Result, 1, 1) = '"') and
         (Copy(Result, Length(Result), 1) = '"') then
        Result := Copy(Result, 2, Length(Result) - 2);
      exit;
    end;
  end;
end;

function EnvTemChave(const Chave: String): Boolean;
var
  i, p: Integer;
  L: String;
begin
  Result := False;
  for i := 0 to GetArrayLength(EnvAnterior) - 1 do begin
    L := Trim(EnvAnterior[i]);
    if (L = '') or (Copy(L, 1, 1) = '#') then continue;
    p := Pos('=', L);
    if p = 0 then continue;
    if CompareText(Trim(Copy(L, 1, p - 1)), Chave) = 0 then begin
      Result := True;
      exit;
    end;
  end;
end;

{ Chaves que a atualizacao acrescenta ao .env quando faltarem.
  GERADO de src/config/variaveis-ambiente.ts por `npm run gen:env`.
  Fica AQUI, e nao no topo, porque a procedure gerada chama EnvTemChave:
  no Pascal Script do Inno o que e usado tem de estar declarado antes. }
#include "env-complementar.iss"

function BancoRemoto(): Boolean;
begin
  Result := (RbBancoRemoto <> nil) and RbBancoRemoto.Checked;
end;

function InstanciaNome(): String;
begin
  if (RbInstNomeada <> nil) and RbInstNomeada.Checked then
    Result := Trim(EdInstancia.Text)
  else
    Result := '';
end;

function CriarBanco(): Boolean;
begin
  Result := (RbCriarBanco <> nil) and RbCriarBanco.Checked;
end;

{ --------------------------------------------------------------------------
  Porta da aplicação e uso de nginx.

  ⚠️ Numa ATUALIZAÇÃO as telas de banco e de aplicação são puladas, então os
  campos do assistente estão vazios: os dois valores têm de vir do `.env` que
  já está na máquina. Sem isto o firewall abriria a porta errada e o atalho do
  menu Iniciar apontaria para `http://localhost:/`.

  `HOST=127.0.0.1` no `.env` é a marca de "está atrás do nginx" — é exatamente
  o que o instalador grava nesse caso.
  -------------------------------------------------------------------------- }
function UsaNginx(): Boolean;
begin
  if EhAtualizar and EnvLido then begin
    Result := (EnvValor('HOST') = '127.0.0.1');
    exit;
  end;
  Result := (RbNginx <> nil) and RbNginx.Checked;
end;

function PortaApp(): String;
begin
  if EhAtualizar and EnvLido then begin
    Result := EnvValor('PORT');
    if Result = '' then Result := '3000';
    exit;
  end;
  Result := Trim(EdPortaApp.Text);
end;

{ Endereço no formato que os provedores OLE DB e o driver do Node entendem. }
function FonteDados(): String;
begin
  if InstanciaNome <> '' then
    Result := Trim(EdHost.Text) + '\' + InstanciaNome
  else
    Result := Trim(EdHost.Text) + ',' + Trim(EdPorta.Text);
end;

function GetUrl(Param: String): String;
begin
  { Com nginx na frente, quem atende o usuário é a porta 80, não a do Node. }
  if UsaNginx then
    Result := 'http://localhost/'
  else
    Result := 'http://localhost:' + PortaApp + '/';
end;

function InstalacaoOk(): Boolean;
begin
  Result := (not BancoFalhou) and (not ServicoFalhou);
end;

{ Banco do sistema: na atualização vem do .env; na instalação nova, da tela. }
function NomeBanco(): String;
begin
  if EhAtualizar and EnvLido then
    Result := RemoveQuotes(EnvValor('SQLSERVER_DATABASE'))
  else if EdBanco <> nil then
    Result := Trim(EdBanco.Text)
  else
    Result := '';
end;

{ Login dedicado com que o sistema roda (1.4.28): "<banco>_app" — para o banco
  padrão, sgconexos_app, o mesmo nome do Anexo A do manual. Um por banco: QAS e
  produção no mesmo SQL Server não dividem login nem senha. }
function LoginApp(): String;
begin
  Result := Copy(NomeBanco, 1, 124) + '_app';
end;

{ Valor de uma chave da string de conexão OLE DB. Com ";" ou aspas no meio, o
  valor vai entre aspas duplas (as internas dobradas); sem isso uma senha com
  ";" partiria a string e o teste diria "senha inválida". }
function ValorConexao(const V: String): String;
var
  S: String;
begin
  if (Pos(';', V) = 0) and (Pos('"', V) = 0) and (Pos('''', V) = 0) and
     (V = Trim(V)) then begin
    Result := V;
    exit;
  end;
  S := V;
  StringChangeEx(S, '"', '""', True);
  Result := '"' + S + '"';
end;

function Rotulo(Pag: TWizardPage; const Txt: String; Topo, Altura: Integer): TNewStaticText;
begin
  Result := TNewStaticText.Create(WizardForm);
  Result.Parent := Pag.Surface;
  Result.Left := 0;
  Result.Top := ScaleY(Topo);
  Result.Width := Pag.SurfaceWidth;
  Result.Height := ScaleY(Altura);
  Result.AutoSize := False;
  Result.WordWrap := True;
  Result.Caption := Txt;
end;

function Campo(Pag: TWizardPage; Topo, Esquerda, Largura: Integer): TNewEdit;
begin
  Result := TNewEdit.Create(WizardForm);
  Result.Parent := Pag.Surface;
  Result.Left := ScaleX(Esquerda);
  Result.Top := ScaleY(Topo);
  Result.Width := ScaleX(Largura);
end;

function Radio(Pag: TWizardPage; const Txt: String; Topo: Integer): TNewRadioButton;
begin
  Result := TNewRadioButton.Create(WizardForm);
  Result.Parent := Pag.Surface;
  Result.Left := 0;
  Result.Top := ScaleY(Topo);
  Result.Width := Pag.SurfaceWidth;
  Result.Caption := Txt;
end;

{ Lê uma chave do .env de uma instalação existente, para pré-preencher as telas
  e o cliente não ter que redigitar servidor, banco e usuário. }
function LerEnv(const Arquivo, Chave: String): String;
var
  Linhas: TArrayOfString;
  i: Integer;
  s: String;
begin
  Result := '';
  if not FileExists(Arquivo) then exit;
  if not LoadStringsFromFile(Arquivo, Linhas) then exit;
  for i := 0 to GetArrayLength(Linhas) - 1 do begin
    s := Trim(Linhas[i]);
    if (s = '') or (Copy(s, 1, 1) = '#') then continue;
    if Pos(Uppercase(Chave) + '=', Uppercase(s)) = 1 then begin
      Result := Trim(Copy(s, Length(Chave) + 2, MaxInt));
      if (Length(Result) >= 2) and (Copy(Result, 1, 1) = '"') then
        Result := Copy(Result, 2, Length(Result) - 2);
      exit;
    end;
  end;
end;

function ServicoExiste(const Nome: String): Boolean;
begin
  Result := RegKeyExists(HKEY_LOCAL_MACHINE, 'SYSTEM\CurrentControlSet\Services\' + Nome);
end;

function ServicoRodando(const Nome: String): Boolean;
var
  Code: Integer;
begin
  Result := False;
  if not ServicoExiste(Nome) then exit;
  { findstr devolve 0 quando acha RUNNING na saída do sc query. }
  if Exec(ExpandConstant('{cmd}'), '/c sc query "' + Nome + '" | findstr /i "RUNNING" >nul',
          '', SW_HIDE, ewWaitUntilTerminated, Code) then
    Result := (Code = 0);
end;

{ Para o serviço e ESPERA ele realmente parar. Sem isso o node.exe continua
  em uso e a cópia dos arquivos falha no meio da instalação. }
function PararServico(const Nome: String): Boolean;
var
  Code, i: Integer;
begin
  Result := True;
  if not ServicoExiste(Nome) then exit;
  Exec(ExpandConstant('{sys}\sc.exe'), 'stop "' + Nome + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  for i := 1 to 40 do begin
    if not ServicoRodando(Nome) then exit;
    Sleep(500);
  end;
  Result := not ServicoRodando(Nome);
end;

procedure RemoverServico(const Nome, PastaNssm: String);
var
  Code: Integer;
  Nssm: String;
begin
  if not ServicoExiste(Nome) then exit;
  PararServico(Nome);
  Nssm := AddBackslash(PastaNssm) + 'nssm.exe';
  if (PastaNssm <> '') and FileExists(Nssm) then
    Exec(Nssm, 'remove "' + Nome + '" confirm', '', SW_HIDE, ewWaitUntilTerminated, Code)
  else
    Exec(ExpandConstant('{sys}\sc.exe'), 'delete "' + Nome + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

{ netsh "add rule" não substitui: cria outra regra com o mesmo nome. Sem apagar
  antes, as regras se acumulam a cada reinstalação. }
procedure RemoverFirewall();
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\netsh.exe'),
       'advfirewall firewall delete rule name="' + REGRA_FW + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function VersaoDaPasta(const Pasta: String): String;
var
  Linhas: TArrayOfString;
  i, p: Integer;
  s: String;
begin
  Result := '';
  if not LoadStringsFromFile(AddBackslash(Pasta) + 'package.json', Linhas) then exit;
  for i := 0 to GetArrayLength(Linhas) - 1 do begin
    s := Linhas[i];
    p := Pos('"version"', s);
    if p > 0 then begin
      s := Copy(s, p + 9, MaxInt);
      p := Pos(':', s);
      if p = 0 then exit;
      s := Trim(Copy(s, p + 1, MaxInt));
      s := RemoveQuotes(Trim(Copy(s, 1, Pos(',', s + ',') - 1)));
      Result := RemoveQuotes(Trim(s));
      exit;
    end;
  end;
end;

function EhInstalacaoSG(const Pasta: String): Boolean;
begin
  Result := (Pasta <> '') and FileExists(AddBackslash(Pasta) + 'start-server.mjs');
end;

{ ========================================================================== }
{  Detecção da instalação anterior                                            }
{ ========================================================================== }

{ "show rule" sai com 0 quando acha a regra e 1 quando não acha. }
function RegraFirewallExiste(): Boolean;
var
  Code: Integer;
begin
  Result := Exec(ExpandConstant('{sys}\netsh.exe'),
                 'advfirewall firewall show rule name="' + REGRA_FW + '"', '', SW_HIDE,
                 ewWaitUntilTerminated, Code) and (Code = 0);
end;

procedure DetectarAnterior();
var
  s: String;
begin
  AntAchou := False; AntPasta := ''; AntVersao := ''; AntUninstall := ''; AntTipo := '';
  AntServico := ServicoExiste(SERVICO);
  AntRodando := ServicoRodando(SERVICO);
  AntNginx := ServicoExiste('nginx');
  AntRegraFw := RegraFirewallExiste;

  { 1. A pasta pelo próprio serviço — o NSSM guarda AppDirectory no registro.
       É a única pista que funciona para a instalação manual, que não cria
       entrada em "Adicionar ou remover programas". }
  if AntServico then
    if RegQueryStringValue(HKEY_LOCAL_MACHINE, CHAVE_SERVICO + '\Parameters', 'AppDirectory', s) then
      if EhInstalacaoSG(s) then AntPasta := s;

  { 2. Entrada de desinstalação de um setup.exe anterior (mesmo AppId). }
  if RegQueryStringValue(HKEY_LOCAL_MACHINE, CHAVE_DESINST, 'UninstallString', s) and (s <> '') then begin
    AntUninstall := RemoveQuotes(s);
    if RegQueryStringValue(HKEY_LOCAL_MACHINE, CHAVE_DESINST, 'InstallLocation', s) then
      if (AntPasta = '') and EhInstalacaoSG(s) then AntPasta := RemoveBackslashUnlessRoot(s);
  end;

  { 3. Pastas conhecidas, para o caso de o serviço ter sido removido à mão. }
  if AntPasta = '' then begin
    if EhInstalacaoSG('C:\SGConexos') then AntPasta := 'C:\SGConexos'
    else if EhInstalacaoSG(ExpandConstant('{autopf}\SGConexos')) then AntPasta := ExpandConstant('{autopf}\SGConexos')
    else if EhInstalacaoSG(ExpandConstant('{autopf32}\SGConexos')) then AntPasta := ExpandConstant('{autopf32}\SGConexos');
  end;

  if AntPasta <> '' then AntVersao := VersaoDaPasta(AntPasta);
  if AntUninstall <> '' then AntTipo := 'instalação feita pelo instalador (setup.exe)'
  else AntTipo := 'instalação manual (kit em PowerShell)';

  AntAchou := AntServico or (AntPasta <> '') or (AntUninstall <> '');
end;

function ResumoAnterior(): String;
begin
  Result := 'O que foi encontrado nesta máquina:' + #13#10 + #13#10;
  Result := Result + '    • Tipo: ' + AntTipo + #13#10;
  if AntPasta <> '' then
    Result := Result + '    • Pasta: ' + AntPasta + #13#10
  else
    Result := Result + '    • Pasta: não localizada (só o serviço do Windows)' + #13#10;
  if AntVersao <> '' then
    Result := Result + '    • Versão instalada: ' + AntVersao + #13#10;
  if AntServico then begin
    if AntRodando then
      Result := Result + '    • Serviço "SGConexos": instalado e EM EXECUÇÃO' + #13#10
    else
      Result := Result + '    • Serviço "SGConexos": instalado e parado' + #13#10;
  end else
    Result := Result + '    • Serviço "SGConexos": não instalado' + #13#10;
  if AntNginx then
    Result := Result + '    • nginx: instalado como serviço (será preservado)' + #13#10;
end;

{ ========================================================================== }
{  Teste de conexão com o SQL Server                                          }
{ ========================================================================== }

{ Resolve o nome e testa a porta com um tempo-limite curto. O Test-NetConnection
  do PowerShell espera o timeout inteiro do TCP quando a porta está filtrada
  (mais de 20 s de tela travada); com TcpClient assíncrono o teto é nosso. }
function TestarRede(const Host, Porta: String; var Detalhe: String): Integer;
var
  Arq, Cmd: String;
  Code: Integer;
  Linhas: TArrayOfString;
  r: String;
begin
  Result := -1;  { -1 = indeterminado, 0 = DNS falhou, 1 = porta fechada, 2 = ok }
  Detalhe := '';
  Arq := ExpandConstant('{tmp}\teste-rede.txt');
  DeleteFile(Arq);
  Cmd := '-NoProfile -ExecutionPolicy Bypass -Command "' +
         '$r = ''INDEF''; ' +
         'try { [Net.Dns]::GetHostAddresses(''' + Host + ''') | Out-Null } catch { $r = ''DNS'' }; ' +
         'if ($r -eq ''INDEF'') { try { ' +
         '$c = New-Object Net.Sockets.TcpClient; ' +
         '$a = $c.BeginConnect(''' + Host + ''', ' + Porta + ', $null, $null); ' +
         'if ($a.AsyncWaitHandle.WaitOne(6000)) { $c.EndConnect($a); $r = ''OK'' } else { $r = ''PORTA'' }; ' +
         '$c.Close() } catch { $r = ''PORTA'' } }; ' +
         'Set-Content -Path ''' + Arq + ''' -Value $r -Encoding ASCII"';
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), Cmd,
              '', SW_HIDE, ewWaitUntilTerminated, Code) then exit;
  if not LoadStringsFromFile(Arq, Linhas) then exit;
  if GetArrayLength(Linhas) = 0 then exit;
  r := Trim(Linhas[0]);
  if CompareText(r, 'DNS') = 0 then Result := 0
  else if CompareText(r, 'PORTA') = 0 then Result := 1
  else if CompareText(r, 'OK') = 0 then Result := 2;
end;

{ Qual provedor OLE DB usar. Decidido pelo registro em vez de tentativa e erro:
  as mensagens do ADO são traduzidas pelo Windows e comparar texto para saber
  se "o provedor não existe" quebraria em máquina em outro idioma. }
function EscolherProvider(): String;
begin
  if RegKeyExists(HKEY_CLASSES_ROOT, 'MSOLEDBSQL') then Result := 'MSOLEDBSQL'
  else if RegKeyExists(HKEY_CLASSES_ROOT, 'SQLNCLI11') then Result := 'SQLNCLI11'
  else Result := 'SQLOLEDB';
end;

function StringConexao(const Catalogo: String): String;
var
  Prov: String;
begin
  Prov := EscolherProvider;
  Result := 'Provider=' + Prov + ';Data Source=' + FonteDados +
            ';Initial Catalog=' + Catalogo +
            ';User ID=' + ValorConexao(Trim(PagLogin.Values[0])) +
            ';Password=' + ValorConexao(PagLogin.Values[1]) + ';';
  { O SQLOLEDB antigo rejeita a chave; os modernos exigem quando o servidor usa
    certificado autoassinado, que é o caso da maioria das instalações. }
  if (Prov <> 'SQLOLEDB') and ChkConfiarCert.Checked then
    Result := Result + 'TrustServerCertificate=Yes;';
end;

{ Lê um escalar. Todas as consultas convertem para varchar na origem: um NULL
  ou um inteiro vindo como Variant estoura na conversão para String. }
function Escalar(Conn: Variant; const Sql: String; var Valor: String): Boolean;
var
  Rs: Variant;
begin
  Result := False;
  try
    Rs := Conn.Execute(Sql);
    if not Rs.EOF then begin
      Valor := Rs.Fields.Item[0].Value;
      Result := True;
    end;
  except
    Result := False;
  end;
end;

function TestarConexao(var Msg: String): Boolean;
var
  Conn: Variant;
  Erro, v, Detalhe, Aviso: String;
  Rede: Integer;
  Host, Banco: String;
begin
  Result := False;
  Aviso := '';
  Host := Trim(EdHost.Text);
  Banco := Trim(EdBanco.Text);

  { 1. Rede. Na instância nomeada a porta é dinâmica (quem informa é o SQL
       Server Browser), então só dá para conferir o nome do servidor. }
  Rede := TestarRede(Host, Trim(EdPorta.Text), Detalhe);
  if Rede = 0 then begin
    Msg := 'O servidor "' + Host + '" não foi encontrado na rede.' + #13#10 + #13#10 +
           'Confira se o nome está correto (ou use o endereço IP) e se esta máquina ' +
           'enxerga o servidor do banco.';
    exit;
  end;
  if (Rede = 1) and (InstanciaNome = '') then begin
    Msg := 'O servidor "' + Host + '" respondeu, mas a porta ' + Trim(EdPorta.Text) +
           ' não aceita conexão.' + #13#10 + #13#10 +
           'No servidor do banco, verifique:' + #13#10 +
           '    • o protocolo TCP/IP está habilitado no SQL Server Configuration Manager;' + #13#10 +
           '    • a porta ' + Trim(EdPorta.Text) + ' está liberada no firewall do Windows;' + #13#10 +
           '    • o serviço do SQL Server está em execução.';
    exit;
  end;

  { 2. Conexão. Vai direto ao banco quando ele já existe; ao master quando o
       instalador é quem vai criá-lo. }
  try
    Conn := CreateOleObject('ADODB.Connection');
    Conn.ConnectionTimeout := 10;
    if CriarBanco then
      Conn.Open(StringConexao('master'))
    else
      Conn.Open(StringConexao(Banco));
  except
    Erro := GetExceptionMessage;
    { A ordem importa: banco inexistente responde "Cannot open database ... The
      login failed", que também casa com o teste de credencial abaixo. Testado
      contra SQL Server 2022 — invertido, o cliente era mandado conferir a senha
      quando o problema era o banco não existir. }
    if (not CriarBanco) and (Pos(Banco, Erro) > 0) then
      Msg := 'Não foi possível abrir o banco "' + Banco + '".' + #13#10 + #13#10 +
             'Se ele ainda não existe, volte uma tela e marque "ainda não existe, ' +
             'criar agora". Se existe, confirme que este login tem acesso a ele.' + #13#10 + #13#10 +
             'Mensagem do servidor: ' + Erro
    else if (Pos('ogin', Erro) > 0) or (Pos('ogon', Erro) > 0) then
      Msg := 'Usuário ou senha inválidos para o SQL Server.' + #13#10 + #13#10 +
             'Confira o login e lembre-se de que ele precisa ser um login SQL — ' +
             'autenticação do Windows não é usada por esta versão.' + #13#10 + #13#10 +
             'Mensagem do servidor: ' + Erro
    else if InstanciaNome <> '' then
      Msg := 'Não foi possível conectar à instância "' + InstanciaNome + '".' + #13#10 + #13#10 +
             'Em instância nomeada, o serviço SQL Server Browser precisa estar em ' +
             'execução no servidor do banco e a porta UDP 1434 liberada no firewall.' + #13#10 + #13#10 +
             'Mensagem do servidor: ' + Erro
    else
      Msg := 'Não foi possível conectar ao SQL Server.' + #13#10 + #13#10 +
             'Mensagem do servidor: ' + Erro;
    exit;
  end;

  { 3. Versão mínima: o schema usa recursos de SQL Server 2016 (13.x). }
  if Escalar(Conn, 'select cast(serverproperty(''ProductVersion'') as varchar(30))', v) then begin
    if StrToIntDef(Copy(v, 1, Pos('.', v + '.') - 1), 99) < 13 then begin
      Msg := 'Conectado, mas este SQL Server é a versão ' + v + '.' + #13#10 + #13#10 +
             'O sistema exige SQL Server 2016 (13.x) ou superior.';
      exit;
    end;
    Aviso := Aviso + '    • Versão do SQL Server: ' + v + #13#10;
  end;

  { 4. Permissões — o erro que só apareceria lá na frente, com o banco pela
       metade, aparece aqui. }
  if CriarBanco then begin
    if Escalar(Conn, 'select cast(case when db_id(''' + Banco + ''') is null then 0 else 1 end as varchar(2))', v) and (v = '1') then
      Aviso := Aviso + '    • Atenção: o banco "' + Banco + '" JÁ existe neste servidor. ' +
               'O instalador vai apenas configurá-lo; nada será apagado.' + #13#10
    else begin
      { Falha ao LER a permissão não bloqueia: a conexão já provou que o servidor
        e o login estão certos, e barrar por uma verificação que nem rodou seria
        impedir uma instalação boa. Bloqueia só quando a resposta é um "não". }
      if not Escalar(Conn,
        'select cast(case when IS_SRVROLEMEMBER(''sysadmin'') = 1 or IS_SRVROLEMEMBER(''dbcreator'') = 1 ' +
        'or HAS_PERMS_BY_NAME(null, null, ''CREATE ANY DATABASE'') = 1 then 1 else 0 end as varchar(2))', v) then
        Aviso := Aviso + '    • Não foi possível verificar a permissão de criar bancos.' + #13#10
      else if v <> '1' then begin
        Msg := 'Conectado, mas o login "' + Trim(PagLogin.Values[0]) +
               '" não tem permissão para criar bancos de dados.' + #13#10 + #13#10 +
               'Peça ao administrador do SQL Server para criar o banco "' + Banco +
               '" e conceder db_owner nele — depois volte uma tela e marque ' +
               '"já existe, apenas configurar".';
        exit;
      end else
        Aviso := Aviso + '    • O login pode criar o banco "' + Banco + '".' + #13#10;
    end;
  end else begin
    if not Escalar(Conn,
      'select cast(case when IS_ROLEMEMBER(''db_owner'') = 1 or IS_SRVROLEMEMBER(''sysadmin'') = 1 ' +
      'then 1 else 0 end as varchar(2))', v) then
      Aviso := Aviso + '    • Não foi possível verificar se o login é db_owner.' + #13#10
    else if v <> '1' then begin
      Msg := 'Conectado ao banco "' + Banco + '", mas o login "' + Trim(PagLogin.Values[0]) +
             '" não é db_owner nele.' + #13#10 + #13#10 +
             'O instalador precisa criar tabelas e índices. Peça ao administrador do ' +
             'SQL Server para conceder db_owner neste banco.';
      exit;
    end else
      Aviso := Aviso + '    • Login com db_owner em "' + Banco + '".' + #13#10;
  end;

  { 5. Login do sistema (1.4.28). O login digitado só INSTALA; o sistema roda
       com um login próprio, com acesso apenas ao seu banco. Criá-lo exige
       ALTER ANY LOGIN (sysadmin ou securityadmin). Sem essa permissão a
       instalação segue com o login digitado — e aí ele não pode ser sysadmin. }
  if CompareText(Trim(PagLogin.Values[0]), LoginApp) = 0 then
    Aviso := Aviso + '    • O login informado já é o login próprio do sistema ("' + LoginApp +
             '"): é com ele que o sistema vai rodar.' + #13#10
  else if Escalar(Conn,
    'select cast(isnull(HAS_PERMS_BY_NAME(null, null, ''ALTER ANY LOGIN''), 0) as varchar(2))', v) and (v = '1') then
    Aviso := Aviso + '    • O instalador vai criar o login "' + LoginApp + '", com acesso só ao banco "' +
             Banco + '", e o sistema vai rodar com ele. O login "' + Trim(PagLogin.Values[0]) +
             '" é usado apenas durante a instalação e não fica gravado nesta máquina.' + #13#10
  else
    Aviso := Aviso + '    • ATENÇÃO: o login "' + Trim(PagLogin.Values[0]) + '" não pode criar logins ' +
             'no SQL Server, então o sistema vai rodar com ELE MESMO. Ele não deve ser sysadmin: ' +
             'o sistema só precisa de db_owner no banco "' + Banco + '". O ideal é o administrador do ' +
             'SQL Server criar o login "' + LoginApp + '" (manual de instalação, Anexo A) e você ' +
             'informá-lo aqui.' + #13#10;

  Msg := 'Conexão bem-sucedida.' + #13#10 + #13#10 + Aviso;
  Result := True;
end;

{ --------------------------------------------------------------------------
  Atualização: o login do .env é sysadmin? (1.4.28)

  "sa" responde sem conectar. Outro nome, só conectando com o próprio .env —
  se a conexão falhar aqui, a resposta é "não" e nada muda: a atualização
  segue como sempre, e o db-setup é que vai reclamar do banco. Calculado uma
  vez só (a conexão pode levar os 10 s do tempo-limite).
  -------------------------------------------------------------------------- }
function LoginEnvEhSysadmin(): Boolean;
var
  Conn: Variant;
  Prov, Cs, Fonte, Inst, Porta, v: String;
begin
  Result := False;
  { Antes do cache: quem escolheu "instalar do zero" e voltou para "Atualizar"
    ainda precisa da conferência. }
  if not (EhAtualizar and EnvLido) then exit;
  if LoginEnvVerificado then begin
    Result := LoginEnvSysadmin;
    exit;
  end;
  LoginEnvVerificado := True;
  LoginEnvSysadmin := False;
  if EnvValor('SQLSERVER_USER') = '' then exit;
  { O login já é o dedicado: nada a oferecer, mesmo que alguém o tenha feito sysadmin. }
  if CompareText(EnvValor('SQLSERVER_USER'), LoginApp) = 0 then exit;
  if CompareText(EnvValor('SQLSERVER_USER'), 'sa') = 0 then begin
    LoginEnvSysadmin := True;
    Result := True;
    exit;
  end;
  Inst := EnvValor('SQLSERVER_INSTANCE');
  Porta := EnvValor('SQLSERVER_PORT');
  if Porta = '' then Porta := '1433';
  Fonte := EnvValor('SQLSERVER_HOST');
  if Fonte = '' then Fonte := 'localhost';
  if Inst <> '' then Fonte := Fonte + '\' + Inst else Fonte := Fonte + ',' + Porta;
  Prov := EscolherProvider;
  Cs := 'Provider=' + Prov + ';Data Source=' + Fonte +
        ';Initial Catalog=' + ValorConexao(NomeBanco) +
        ';User ID=' + ValorConexao(EnvValor('SQLSERVER_USER')) +
        ';Password=' + ValorConexao(EnvValor('SQLSERVER_PASSWORD')) + ';';
  if (Prov <> 'SQLOLEDB') and (CompareText(EnvValor('SQLSERVER_TRUST_CERT'), 'false') <> 0) then
    Cs := Cs + 'TrustServerCertificate=Yes;';
  try
    Conn := CreateOleObject('ADODB.Connection');
    Conn.ConnectionTimeout := 10;
    Conn.Open(Cs);
    if Escalar(Conn, 'select cast(isnull(is_srvrolemember(''sysadmin''), 0) as varchar(2))', v) then
      LoginEnvSysadmin := (v = '1');
    Conn.Close;
  except
    Log('Login do .env: não foi possível conferir se é sysadmin: ' + GetExceptionMessage);
  end;
  Result := LoginEnvSysadmin;
end;

{ A atualização vai trocar o login do .env pelo dedicado? Sem ninguém para
  responder (modo silencioso), vale o padrão da caixa: trocar. }
function TrocarLoginNaAtualizacao(): Boolean;
begin
  Result := EhAtualizar and LoginEnvEhSysadmin and
            ((ChkTrocarLogin = nil) or ChkTrocarLogin.Checked);
end;

procedure TestarClick(Sender: TObject);
var
  Msg: String;
begin
  BtnTestar.Enabled := False;
  MemoTeste.Lines.Text := 'Testando a conexão com ' + FonteDados + '...';
  MemoTeste.Update;
  TesteOk := TestarConexao(Msg);
  MemoTeste.Lines.Text := Msg;
  BtnTestar.Enabled := True;
  ChkIgnorarTeste.Visible := not TesteOk;
  WizardForm.NextButton.Enabled := TesteOk or ChkIgnorarTeste.Checked;
end;

procedure IgnorarTesteClick(Sender: TObject);
begin
  WizardForm.NextButton.Enabled := TesteOk or ChkIgnorarTeste.Checked;
end;

procedure TipoInstanciaClick(Sender: TObject);
begin
  EdPorta.Enabled := RbInstPadrao.Checked;
  EdInstancia.Enabled := RbInstNomeada.Checked;
end;

{ ========================================================================== }
{  Montagem do assistente                                                     }
{ ========================================================================== }

{ --------------------------------------------------------------------------
  Modo silencioso: `setup.exe /SILENT` (ou /VERYSILENT).

  So faz sentido para ATUALIZAR: a instalacao do zero precisa de servidor,
  banco, usuario e senha, que nao existem em lugar nenhum ainda. Atualizar, ao
  contrario, ja tem tudo no `.env` da maquina — e e exatamente o caso de quem
  quer distribuir a nova versao por script ou GPO.

  Sem instalacao anterior detectada, o setup silencioso PARA com aviso, em vez
  de instalar pela metade com valores em branco.

  A guarda de versao tambem vale aqui, e sem ninguem para responder: versao
  igual ou mais antiga aborta com codigo de saida != 0, que e o que um script
  consegue checar.
  -------------------------------------------------------------------------- }
function InitializeSetup(): Boolean;
begin
  Result := True;
  ModoSilencioso := WizardSilent;
  if not ModoSilencioso then exit;

  DetectarAnterior;
  LerEnvAnterior;

  if (not AntAchou) or (AntPasta = '') then begin
    Log('Modo silencioso sem instalacao anterior detectada: abortando.');
    Result := False;
    exit;
  end;
  if not EnvLido then begin
    Log('Modo silencioso: .env nao encontrado em ' + AntPasta + ' — abortando.');
    Result := False;
    exit;
  end;
  if (AntVersao <> '') and (CompararVersao('{#AppVersion}', AntVersao) <= 0) then begin
    Log('Modo silencioso: versao instalada (' + AntVersao + ') e igual ou mais nova que ' +
        'a deste pacote ({#AppVersion}) — abortando.');
    Result := False;
    exit;
  end;
  Log('Modo silencioso: atualizando de ' + AntVersao + ' para {#AppVersion} em ' + AntPasta);
end;

procedure InitializeWizard();
var
  Env: String;
  v: String;
begin
  DetectarAnterior;
  LerEnvAnterior;

  { --- Instalação anterior ------------------------------------------------ }
  PagAnterior := CreateCustomPage(wpWelcome,
    'Instalação existente',
    'Já existe uma instalação do sistema nesta máquina');
  Rotulo(PagAnterior, ResumoAnterior, 0, 92);
  Rotulo(PagAnterior, 'O que você deseja fazer?', 100, 14);
  RbAtualizar := Radio(PagAnterior,
    'Atualizar a instalação existente (mantém a configuração e os dados)', 118);
  Rotulo(PagAnterior,
    'Os arquivos do sistema são substituídos na mesma pasta, o arquivo de configuração é ' +
    'mantido e só as atualizações pendentes do banco são aplicadas.', 136, 28);
  RbLimpo := Radio(PagAnterior,
    'Remover a instalação anterior e instalar do zero', 170);
  Rotulo(PagAnterior,
    'Remove o serviço, os arquivos e as regras de firewall da instalação anterior antes de ' +
    'instalar. Permite trocar a pasta ou o disco de instalação.', 188, 28);
  Rotulo(PagAnterior,
    'Em qualquer uma das opções, O BANCO DE DADOS NÃO É APAGADO: os dados continuam ' +
    'no SQL Server. O nginx, se existir, também é preservado.', 226, 32);
  RbAtualizar.Checked := True;

  { --- Conta admin (1.4.12) ------------------------------------------------- }
  PagAdmin := CreateCustomPage(PagAnterior.ID,
    'Conta de administração',
    'Senha da conta "admin"');
  Rotulo(PagAdmin,
    'Use esta opção se ninguém souber mais a senha da conta "admin", a conta de ' +
    'administração do sistema. Com o login pela conta Microsoft ligado, ela é a única ' +
    'que entra por usuário e senha.', 0, 44);
  ChkSenhaAdmin := TNewCheckBox.Create(WizardForm);
  ChkSenhaAdmin.Parent := PagAdmin.Surface;
  ChkSenhaAdmin.Left := 0;
  ChkSenhaAdmin.Top := ScaleY(56);
  ChkSenhaAdmin.Width := PagAdmin.SurfaceWidth;
  ChkSenhaAdmin.Caption := 'Redefinir a senha do admin para a senha inicial';
  ChkSenhaAdmin.Checked := False;
  Rotulo(PagAdmin,
    'Marcando, a conta "admin" volta à senha inicial (informada pelo fornecedor), é reativada, ' +
    'perde o bloqueio por tentativas erradas e quem estiver conectado com ela sai do sistema. ' +
    'No próximo acesso, o sistema exige a troca da senha.', 84, 44);
  Rotulo(PagAdmin,
    'ATENÇÃO: a senha inicial é conhecida por quem instala o sistema. Depois de instalar, ' +
    'entre logo com o admin e defina a senha nova. Deixe desmarcado se a senha atual é ' +
    'conhecida.', 136, 44);

  { --- Login do banco na atualização (1.4.28) -------------------------------
    Só aparece quando o .env usa um login sysadmin. Os textos com os nomes são
    preenchidos em CurPageChanged: o .env só é conferido quando a página vai
    ser mostrada. }
  PagLoginApp := CreateCustomPage(PagAdmin.ID,
    'Login do banco de dados',
    'O sistema acessa o SQL Server com um login de controle total');
  LblLoginApp := Rotulo(PagLoginApp, '', 0, 72);
  ChkTrocarLogin := TNewCheckBox.Create(WizardForm);
  ChkTrocarLogin.Parent := PagLoginApp.Surface;
  ChkTrocarLogin.Left := 0;
  ChkTrocarLogin.Top := ScaleY(80);
  ChkTrocarLogin.Width := PagLoginApp.SurfaceWidth;
  ChkTrocarLogin.Caption := 'Criar um login só do sistema e passar a usá-lo (recomendado)';
  ChkTrocarLogin.Checked := True;
  Rotulo(PagLoginApp,
    'O login novo tem acesso apenas ao banco do sistema (db_owner). A senha dele é gerada ' +
    'ao acaso e gravada só no arquivo de configuração (.env), que apenas Administradores e o ' +
    'serviço do sistema conseguem ler. O login atual não é alterado nem apagado: depois de ' +
    'conferir o sistema, o administrador do SQL Server pode trocar a senha dele.', 104, 58);
  Rotulo(PagLoginApp,
    'Se o login novo não puder ser criado, a atualização continua normalmente com o login atual.',
    168, 30);

  { --- Pasta de instalação: lista de discos ------------------------------- }
  LblDiscos := TNewStaticText.Create(WizardForm);
  LblDiscos.Parent := WizardForm.SelectDirPage;
  LblDiscos.Left := WizardForm.DiskSpaceLabel.Left;
  LblDiscos.Top := WizardForm.DiskSpaceLabel.Top + ScaleY(16);
  LblDiscos.Width := WizardForm.SelectDirBitmapImage.Left - WizardForm.DiskSpaceLabel.Left;
  LblDiscos.Height := ScaleY(90);
  LblDiscos.AutoSize := False;
  LblDiscos.WordWrap := True;

  { --- Onde fica o banco -------------------------------------------------- }
  PagLocal := CreateCustomPage(wpSelectDir,
    'Banco de dados',
    'Onde está o Microsoft SQL Server?');
  Rotulo(PagLocal,
    'O sistema guarda todos os dados em um banco SQL Server 2016 ou superior, que precisa ' +
    'estar instalado e em execução.', 0, 28);
  RbBancoLocal := Radio(PagLocal, 'Nesta mesma máquina', 40);
  RbBancoRemoto := Radio(PagLocal, 'Em outro servidor da rede', 64);
  Rotulo(PagLocal,
    'Em outro servidor, três coisas precisam estar prontas do lado do banco: o protocolo ' +
    'TCP/IP habilitado, a porta liberada no firewall e, em instância nomeada, o serviço ' +
    'SQL Server Browser em execução. O instalador confere tudo isso antes de continuar.', 92, 48);
  RbBancoLocal.Checked := True;

  { --- Servidor ----------------------------------------------------------- }
  PagServidor := CreateCustomPage(PagLocal.ID,
    'Banco de dados',
    'Endereço do servidor');
  Rotulo(PagServidor, 'Servidor (nome na rede ou endereço IP):', 0, 14);
  EdHost := Campo(PagServidor, 18, 0, 260);
  RbInstPadrao := Radio(PagServidor, 'Instância padrão, na porta:', 56);
  EdPorta := Campo(PagServidor, 76, 16, 70);
  RbInstNomeada := Radio(PagServidor, 'Instância nomeada:', 108);
  EdInstancia := Campo(PagServidor, 128, 16, 180);
  Rotulo(PagServidor,
    'Instância nomeada: o banco é acessado como SERVIDOR\NOME (ex.: SQLEXPRESS).', 154, 16);
  ChkConfiarCert := TNewCheckBox.Create(WizardForm);
  ChkConfiarCert.Parent := PagServidor.Surface;
  ChkConfiarCert.Left := 0;
  ChkConfiarCert.Top := ScaleY(176);
  ChkConfiarCert.Width := PagServidor.SurfaceWidth;
  ChkConfiarCert.Caption := 'Aceitar o certificado do SQL Server sem validar (autoassinado)';
  { Marcada por padrão (1.4.28, decisão revista): a maioria dos SQL Server
    instalados na empresa usa o certificado autoassinado que ele mesmo gera, e
    validar recusaria a conexão. A conexão continua criptografada; o que se
    perde é a garantia de que o servidor do outro lado é mesmo o SQL Server. }
  ChkConfiarCert.Checked := True;
  Rotulo(PagServidor,
    'A conexão é sempre criptografada. Marcado, o certificado do SQL Server não é conferido: ' +
    'é o necessário para o autoassinado, o mais comum. Desmarque se ele for de uma autoridade ' +
    'reconhecida por esta máquina — mais seguro, sobretudo com o banco em outro servidor.', 194, 44);
  RbInstPadrao.Checked := True;
  RbInstPadrao.OnClick := @TipoInstanciaClick;
  RbInstNomeada.OnClick := @TipoInstanciaClick;
  EdHost.Text := 'localhost';
  EdPorta.Text := '1433';
  EdInstancia.Enabled := False;

  { --- Login -------------------------------------------------------------- }
  { 1.4.28: este login só INSTALA (cria o banco, aplica as atualizações e cria
    o login do sistema). Ele não é gravado no .env: o sistema roda com o login
    dedicado "<banco>_app". Por isso o campo vem vazio, e não com "sa". }
  PagLogin := CreateInputQueryPage(PagServidor.ID,
    'Banco de dados', 'Login para a instalação',
    'Informe um login SQL Server (autenticação do Windows não é usada por esta versão) que ' +
    'possa criar o banco e logins — sysadmin, ou dbcreator com securityadmin. Ele é usado só ' +
    'durante a instalação e não fica gravado nesta máquina: o instalador cria um login próprio ' +
    'do sistema, com acesso apenas ao banco dele, e é com esse que o sistema roda.');
  PagLogin.Add('Usuário:', False);
  PagLogin.Add('Senha:', True);

  { --- O banco ------------------------------------------------------------ }
  PagBanco := CreateCustomPage(PagLogin.ID,
    'Banco de dados',
    'Nome do banco');
  Rotulo(PagBanco, 'Nome do banco de dados:', 0, 14);
  EdBanco := Campo(PagBanco, 18, 0, 200);
  EdBanco.Text := 'sgconexos';
  RbCriarBanco := Radio(PagBanco, 'Ainda não existe — criar agora', 56);
  Rotulo(PagBanco,
    'O login informado precisa ter permissão para criar bancos (dbcreator ou sysadmin).', 74, 16);
  RbBancoExiste := Radio(PagBanco, 'Já existe — apenas configurar', 100);
  Rotulo(PagBanco,
    'Use esta opção quando o administrador do SQL Server já tiver criado o banco. Basta ' +
    'que o login seja db_owner nele; o instalador não toca em mais nada do servidor.', 118, 30);
  Rotulo(PagBanco,
    'Em nenhum dos casos dados existentes são apagados: se o banco já tiver as tabelas do ' +
    'sistema, apenas as atualizações pendentes são aplicadas.', 156, 30);
  RbCriarBanco.Checked := True;

  { --- Teste de conexão --------------------------------------------------- }
  PagTeste := CreateCustomPage(PagBanco.ID,
    'Banco de dados',
    'Teste de conexão');
  Rotulo(PagTeste,
    'Antes de instalar qualquer coisa, vamos confirmar que o sistema consegue chegar ao ' +
    'banco com os dados informados.', 0, 28);
  BtnTestar := TNewButton.Create(WizardForm);
  BtnTestar.Parent := PagTeste.Surface;
  BtnTestar.Left := 0;
  BtnTestar.Top := ScaleY(36);
  BtnTestar.Width := ScaleX(120);
  BtnTestar.Height := ScaleY(25);
  BtnTestar.Caption := 'Testar conexão';
  BtnTestar.OnClick := @TestarClick;
  MemoTeste := TNewMemo.Create(WizardForm);
  MemoTeste.Parent := PagTeste.Surface;
  MemoTeste.Left := 0;
  MemoTeste.Top := ScaleY(72);
  MemoTeste.Width := PagTeste.SurfaceWidth;
  MemoTeste.Height := ScaleY(130);
  MemoTeste.ReadOnly := True;
  MemoTeste.ScrollBars := ssVertical;
  MemoTeste.WordWrap := True;
  ChkIgnorarTeste := TNewCheckBox.Create(WizardForm);
  ChkIgnorarTeste.Parent := PagTeste.Surface;
  ChkIgnorarTeste.Left := 0;
  ChkIgnorarTeste.Top := ScaleY(210);
  ChkIgnorarTeste.Width := PagTeste.SurfaceWidth;
  ChkIgnorarTeste.Caption := 'Continuar mesmo assim (o banco será configurado depois)';
  ChkIgnorarTeste.Visible := False;
  ChkIgnorarTeste.OnClick := @IgnorarTesteClick;

  { --- Aplicação ---------------------------------------------------------- }
  PagApp := CreateCustomPage(PagTeste.ID,
    'Aplicação',
    'Como o sistema será acessado');
  Rotulo(PagApp, 'Porta HTTP do sistema:', 0, 14);
  EdPortaApp := Campo(PagApp, 18, 0, 70);
  EdPortaApp.Text := '3000';
  RbDireto := Radio(PagApp, 'Acesso direto pela rede, nesta porta', 56);
  Rotulo(PagApp,
    'O sistema atende a rede diretamente e a porta é liberada no firewall do Windows.', 74, 16);
  RbNginx := Radio(PagApp, 'Atrás de proxy reverso já configurado (IIS ou nginx)', 100);
  Rotulo(PagApp,
    'O sistema escuta somente em 127.0.0.1 e a porta NÃO é aberta no firewall. ' +
    'Para publicar pelo IIS com HTTPS, escolha "Acesso direto" agora e, depois de instalar, ' +
    'rode iis\configurar-iis.ps1: ele configura o IIS, testa e só então fecha a porta ' +
    '(Instalação em Produção, Anexo B).', 118, 60);
  RbDireto.Checked := True;
  { Backup diário (1.2, issue #32). Marcado por padrão: o cliente que não quer
    desmarca; o que quer e não sabia que precisava fica protegido. }
  ChkBackup := TNewCheckBox.Create(WizardForm);
  ChkBackup.Parent := PagApp.Surface;
  ChkBackup.Left := 0;
  ChkBackup.Top := ScaleY(190);
  ChkBackup.Width := PagApp.SurfaceWidth;
  ChkBackup.Caption := 'Fazer backup diário do banco às 02:00, guardando os últimos 14 dias';
  ChkBackup.Checked := True;
  Rotulo(PagApp,
    'O arquivo fica na pasta de backup do SQL Server. Os dias mudam no .env (SG_BACKUP_DIAS).',
    210, 16);

  { --- SMTP --------------------------------------------------------------- }
  PagSmtp := CreateInputQueryPage(PagApp.ID,
    'E-mail (SMTP)', 'Envio de e-mails — opcional',
    'Deixe em branco se o cliente não for usar envio de e-mail. Pode ser configurado ' +
    'depois na tela de Administração.');
  PagSmtp.Add('Servidor SMTP:', False);
  PagSmtp.Add('Porta:', False);
  PagSmtp.Add('Usuário:', False);
  PagSmtp.Add('Senha:', True);
  PagSmtp.Add('E-mail remetente:', False);

  { --- Pré-preenchimento a partir da instalação encontrada ---------------- }
  if AntPasta <> '' then begin
    Env := AddBackslash(AntPasta) + '.env';
    if FileExists(Env) then begin
      v := LerEnv(Env, 'SQLSERVER_HOST');
      if v <> '' then begin
        EdHost.Text := v;
        if (CompareText(v, 'localhost') <> 0) and (CompareText(v, '127.0.0.1') <> 0) then
          RbBancoRemoto.Checked := True;
      end;
      v := LerEnv(Env, 'SQLSERVER_PORT');      if v <> '' then EdPorta.Text := v;
      v := LerEnv(Env, 'SQLSERVER_DATABASE');  if v <> '' then EdBanco.Text := v;
      { O usuário do .env NÃO é pré-preenchido (1.4.28): lá está o login com que
        o sistema roda, e esta tela pede o login de instalação. }
      v := LerEnv(Env, 'SQLSERVER_INSTANCE');
      if v <> '' then begin
        RbInstNomeada.Checked := True;
        EdInstancia.Text := v;
        TipoInstanciaClick(nil);
      end;
      v := LerEnv(Env, 'SQLSERVER_TRUST_CERT');
      if v <> '' then ChkConfiarCert.Checked := (CompareText(v, 'false') <> 0);
      v := LerEnv(Env, 'PORT');                if v <> '' then EdPortaApp.Text := v;
      v := LerEnv(Env, 'HOST');
      if (v = '127.0.0.1') or (CompareText(v, 'localhost') = 0) then RbNginx.Checked := True;
      { A senha é a única coisa que não reaproveitamos: ela vai ser digitada de
        novo, para o instalador não repassar segredo que ninguém conferiu. }
      v := LerEnv(Env, 'SMTP_HOST');
      if v <> '' then begin
        PagSmtp.Values[0] := v;
        PagSmtp.Values[1] := LerEnv(Env, 'SMTP_PORT');
        PagSmtp.Values[2] := LerEnv(Env, 'SMTP_USER');
        PagSmtp.Values[4] := LerEnv(Env, 'SMTP_FROM');
      end;
    end;
  end;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;

  if PageID = PagAnterior.ID then begin
    Result := not AntAchou;
    exit;
  end;
  { Instalação nova cria o admin com a senha inicial: nada a redefinir. }
  if PageID = PagAdmin.ID then begin
    Result := not AntAchou;
    exit;
  end;
  { Login sysadmin no .env: só na atualização, e só quando é o caso (1.4.28). }
  if PageID = PagLoginApp.ID then begin
    Result := not (EhAtualizar and LoginEnvEhSysadmin);
    exit;
  end;

  { --- ATUALIZAÇÃO: nada de banco é perguntado de novo ------------------
    O `.env` da instalação encontrada já tem servidor, banco, usuário e senha,
    e foi ele que subiu o sistema que está rodando agora. Perguntar tudo outra
    vez — inclusive obrigar a redigitar a senha do banco, que o instalador não
    consegue pré-preencher — transformava uma troca de versão em nove telas.

    O fluxo de atualização vira: detectou → confirma → instala.

    A pasta some pelo mesmo motivo de sempre: trocá-la deixaria duas cópias na
    máquina e o serviço apontando para a antiga. }
  if EhAtualizar then begin
    if (PageID = wpSelectDir) or
       (PageID = PagLocal.ID) or
       (PageID = PagServidor.ID) or
       (PageID = PagLogin.ID) or
       (PageID = PagBanco.ID) or
       (PageID = PagTeste.ID) or
       (PageID = PagApp.ID) or
       (PageID = PagSmtp.ID) then
      Result := True;
  end;
end;

function ListaDiscos(): String;
var
  i: Integer;
  Raiz: String;
  Livre, Total: Int64;
begin
  Result := 'Espaço nos discos locais desta máquina:' + #13#10;
  for i := 67 to 90 do begin   { C..Z }
    Raiz := Chr(i) + ':\';
    if GetDriveTypeW(Raiz) = DRIVE_FIXO then
      if GetSpaceOnDisk64(Raiz, Livre, Total) then
        Result := Result + '    ' + Chr(i) + ':  ' + IntToStr(Livre div GB) +
                  ' GB livres de ' + IntToStr(Total div GB) + ' GB' + #13#10;
  end;
  Result := Result + #13#10 +
    'O sistema ocupa cerca de 230 MB. O que cresce com o uso fica no SQL Server, ' +
    'não nesta pasta.';
end;

procedure CurPageChanged(CurPageID: Integer);
var
  Assinatura: String;
begin
  if CurPageID = wpSelectDir then
    LblDiscos.Caption := ListaDiscos
  else if CurPageID = PagLoginApp.ID then
    LblLoginApp.Caption :=
      'O arquivo de configuração (.env) liga o sistema ao SQL Server com o login "' +
      EnvValor('SQLSERVER_USER') + '", que é sysadmin: tem controle total do servidor de banco, ' +
      'inclusive dos outros bancos dele. Uma falha no sistema exporia o servidor inteiro.' + #13#10 + #13#10 +
      'O instalador pode criar o login "' + LoginApp + '", com acesso só ao banco "' + NomeBanco +
      '", e passar o sistema para ele.'
  else if CurPageID = PagServidor.ID then begin
    { Banco nesta máquina: o endereço é sempre localhost, mas a instância ainda
      pode ser nomeada (SQLEXPRESS é o caso mais comum). }
    if not BancoRemoto then begin
      EdHost.Text := 'localhost';
      EdHost.Enabled := False;
    end else
      EdHost.Enabled := True;
  end
  else if CurPageID = PagTeste.ID then begin
    Assinatura := FonteDados + '|' + PagLogin.Values[0] + '|' + PagLogin.Values[1] + '|' +
                  EdBanco.Text + '|' + IntToStr(Integer(CriarBanco)) + '|' +
                  IntToStr(Integer(ChkConfiarCert.Checked));
    { Voltou e mudou algum dado? O resultado anterior não vale mais. }
    if Assinatura <> TesteAssinatura then begin
      TesteAssinatura := Assinatura;
      TesteOk := False;
      MemoTeste.Lines.Text := '';
      ChkIgnorarTeste.Checked := False;
      ChkIgnorarTeste.Visible := False;
    end;
    WizardForm.NextButton.Enabled := TesteOk or ChkIgnorarTeste.Checked;
  end;
end;

function ValidarPasta(const Dir: String): String;
var
  T: Cardinal;
  Raiz: String;
begin
  Result := '';
  if Copy(Dir, 1, 2) = '\\' then begin
    Result := 'Não é possível instalar em uma pasta de rede.' + #13#10 + #13#10 +
              'O sistema roda como serviço do Windows, com a conta Serviço Local, que não ' +
              'enxerga pastas de rede nem unidades mapeadas. Escolha um disco local.';
    exit;
  end;
  if (Length(Dir) < 3) or (Copy(Dir, 2, 2) <> ':\') then begin
    Result := 'Informe um caminho completo, começando pela letra da unidade — por ' +
              'exemplo, D:\SGConexos.';
    exit;
  end;
  Raiz := Copy(Dir, 1, 3);
  T := GetDriveTypeW(Raiz);
  if T = DRIVE_REDE then
    Result := 'A unidade ' + Copy(Raiz, 1, 2) + ' é uma unidade de rede mapeada.' + #13#10 + #13#10 +
              'O serviço do Windows roda como Serviço Local e não enxerga mapeamentos de ' +
              'usuário: a instalação terminaria, mas o sistema não subiria. Escolha um disco local.'
  else if T = DRIVE_REMOVIVEL then
    Result := 'A unidade ' + Copy(Raiz, 1, 2) + ' é removível.' + #13#10 + #13#10 +
              'O sistema deixaria de funcionar assim que ela fosse retirada. Escolha um disco fixo.'
  else if T = DRIVE_CDROM then
    Result := 'A unidade ' + Copy(Raiz, 1, 2) + ' é somente leitura.'
  else if T <> DRIVE_FIXO then
    Result := 'A unidade ' + Copy(Raiz, 1, 2) + ' não é um disco local desta máquina.';
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Erro: String;
  p, Cmp: Integer;
begin
  Result := True;

  if CurPageID = PagAnterior.ID then begin
    { Atualizar = mesma pasta da instalação encontrada. }
    if EhAtualizar then begin
      if AntPasta = '' then begin
        MsgBox('O serviço "SGConexos" existe, mas a pasta da instalação não foi ' +
               'localizada, então não há o que atualizar.' + #13#10 + #13#10 +
               'Escolha "Remover a instalação anterior e instalar do zero".', mbError, MB_OK);
        Result := False;
        exit;
      end;

      { --- Versão do pacote contra a instalada ---------------------------
        Instalar uma versão IGUAL OU MAIS ANTIGA por cima é o defeito
        silencioso desta operação: os ARQUIVOS voltam, mas as migrations já
        aplicadas NÃO voltam — não existe caminho de volta em
        `schema_migrations`. O resultado é código velho lendo schema novo, que
        falha longe daqui e é difícil de ligar à causa.

        Reinstalar a MESMA versão é legítimo (reparar uma instalação), então
        avisa e deixa seguir. Mais antiga exige confirmação explícita. }
      if AntVersao <> '' then begin
        Cmp := CompararVersao('{#AppVersion}', AntVersao);

        if Cmp < 0 then begin
          if MsgBox('Este instalador é da versão {#AppVersion}, e a versão instalada é a ' +
                    AntVersao + ' — mais NOVA.' + #13#10 + #13#10 +
                    'Os arquivos do sistema voltariam para a versão {#AppVersion}, mas as ' +
                    'atualizações já aplicadas no banco de dados NÃO têm volta. O sistema ' +
                    'ficaria com o programa antigo sobre um banco novo, e passaria a falhar ' +
                    'de formas difíceis de diagnosticar.' + #13#10 + #13#10 +
                    'O recomendado é cancelar e usar o instalador da versão ' + AntVersao +
                    ' ou mais nova.' + #13#10 + #13#10 +
                    'Continuar mesmo assim?', mbError, MB_YESNO or MB_DEFBUTTON2) = IDNO then begin
            Result := False;
            exit;
          end;
        end

        else if Cmp = 0 then begin
          if MsgBox('A versão {#AppVersion} já está instalada.' + #13#10 + #13#10 +
                    'Prosseguir vai reinstalar os arquivos do sistema por cima dos atuais — ' +
                    'útil para reparar uma instalação com arquivo corrompido. A configuração ' +
                    'e os dados são mantidos.' + #13#10 + #13#10 +
                    'Deseja continuar?', mbConfirmation, MB_YESNO) = IDNO then begin
            Result := False;
            exit;
          end;
        end;
      end;

      WizardForm.DirEdit.Text := AntPasta;
    end;
  end

  else if CurPageID = wpSelectDir then begin
    Erro := ValidarPasta(WizardForm.DirEdit.Text);
    if Erro <> '' then begin
      MsgBox(Erro, mbError, MB_OK);
      Result := False;
    end;
  end

  else if CurPageID = PagServidor.ID then begin
    if Trim(EdHost.Text) = '' then begin
      MsgBox('Informe o nome ou o endereço IP do servidor do banco.', mbError, MB_OK);
      Result := False;
    end else if RbInstPadrao.Checked then begin
      p := StrToIntDef(Trim(EdPorta.Text), 0);
      if (p < 1) or (p > 65535) then begin
        MsgBox('Informe a porta do SQL Server (o padrão é 1433).', mbError, MB_OK);
        Result := False;
      end;
    end else if Trim(EdInstancia.Text) = '' then begin
      MsgBox('Informe o nome da instância (por exemplo, SQLEXPRESS).', mbError, MB_OK);
      Result := False;
    end;
  end

  else if CurPageID = PagLogin.ID then begin
    if (Trim(PagLogin.Values[0]) = '') or (PagLogin.Values[1] = '') then begin
      MsgBox('Informe o usuário e a senha do SQL Server.', mbError, MB_OK);
      Result := False;
    end;
  end

  else if CurPageID = PagBanco.ID then begin
    if Trim(EdBanco.Text) = '' then begin
      MsgBox('Informe o nome do banco de dados.', mbError, MB_OK);
      Result := False;
    end else if Pos(']', EdBanco.Text) > 0 then begin
      MsgBox('O nome do banco não pode conter o caractere "]".', mbError, MB_OK);
      Result := False;
    end;
  end

  else if CurPageID = PagTeste.ID then begin
    if not (TesteOk or ChkIgnorarTeste.Checked) then begin
      MsgBox('Clique em "Testar conexão" antes de continuar.', mbInformation, MB_OK);
      Result := False;
    end;
  end

  else if CurPageID = PagApp.ID then begin
    p := StrToIntDef(Trim(EdPortaApp.Text), 0);
    if (p < 1) or (p > 65535) then begin
      MsgBox('Informe a porta HTTP do sistema (o padrão é 3000).', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function UpdateReadyMemo(const Space, NewLine, MemoUserInfoInfo, MemoDirInfo,
  MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
var
  S: String;
begin
  S := '';
  if AntAchou then begin
    S := S + 'Instalação existente:' + NewLine;
    if EhAtualizar then
      S := S + Space + 'atualizar a instalação em ' + AntPasta + NewLine
    else begin
      S := S + Space + 'REMOVER a instalação em ' + AntPasta + NewLine;
      S := S + Space + 'e instalar do zero' + NewLine;
    end;
    S := S + Space + 'o banco de dados NÃO será apagado' + NewLine;
    if ChkSenhaAdmin.Checked then
      S := S + Space + 'senha do admin redefinida para a senha inicial (troca exigida no próximo acesso)' + NewLine;
    S := S + NewLine;
  end;

  { --- ATUALIZAÇÃO: o resumo descreve o que muda, não o que foi digitado ---
    As telas de banco não foram exibidas, então repetir aqui "servidor / banco /
    usuário" a partir de campos vazios mostraria informação em branco ou, pior,
    errada. O que interessa a quem atualiza é outra coisa: de qual versão para
    qual, o que acontece com a configuração, e o que será feito no banco. }
  if EhAtualizar then begin
    S := S + 'Atualização:' + NewLine;
    if AntVersao <> '' then
      S := S + Space + 'da versão ' + AntVersao + ' para a {#AppVersion}' + NewLine
    else
      S := S + Space + 'para a versão {#AppVersion}' + NewLine;
    S := S + Space + 'configuração (.env) mantida como está' + NewLine;
    if TrocarLoginNaAtualizacao then
      S := S + Space + 'login do banco: o sistema passa do "' + EnvValor('SQLSERVER_USER') +
           '" para o login próprio "' + LoginApp + '"' + NewLine;
    S := S + Space + 'backup do banco antes de alterá-lo' + NewLine;
    S := S + Space + 'atualizações pendentes do banco aplicadas' + NewLine;
    S := S + Space + 'serviço parado e reiniciado ao final, com a conta Serviço Local' + NewLine;
    S := S + Space + 'permissões da pasta do sistema restritas' + NewLine;
    if ChkSenhaAdmin.Checked then
      S := S + Space + 'senha do admin redefinida para a senha inicial (troca exigida no próximo acesso)' + NewLine;
    S := S + NewLine;
    S := S + 'Aplicação:' + NewLine;
    S := S + Space + 'porta HTTP: ' + PortaApp + ' (do .env atual)' + NewLine;
    if UsaNginx then
      S := S + Space + 'atrás de proxy reverso (escuta só em 127.0.0.1)' + NewLine
    else if AntServico and not AntRegraFw then
      S := S + Space + 'porta fechada no firewall pela TI (mantida fechada)' + NewLine
    else
      S := S + Space + 'acesso direto pela rede' + NewLine;
    S := S + Space + 'confere o nginx deste servidor, se houver, ao final' + NewLine;
    Result := S;
    exit;
  end;

  S := S + MemoDirInfo + NewLine + NewLine;

  S := S + 'Banco de dados:' + NewLine;
  if BancoRemoto then
    S := S + Space + 'servidor: ' + FonteDados + ' (outro servidor da rede)' + NewLine
  else
    S := S + Space + 'servidor: ' + FonteDados + ' (nesta máquina)' + NewLine;
  S := S + Space + 'banco: ' + Trim(EdBanco.Text);
  if CriarBanco then S := S + ' (criar agora)' else S := S + ' (já existe)';
  S := S + NewLine;
  S := S + Space + 'login de instalação: ' + Trim(PagLogin.Values[0]) + ' (não fica gravado)' + NewLine;
  S := S + Space + 'login do sistema: ' + LoginApp + ' (criado pelo instalador, acesso só a este banco)' + NewLine;
  if not TesteOk then
    S := S + Space + 'ATENÇÃO: a conexão não foi testada com sucesso' + NewLine;
  S := S + NewLine;

  S := S + 'Aplicação:' + NewLine;
  S := S + Space + 'porta HTTP: ' + Trim(EdPortaApp.Text) + NewLine;
  if UsaNginx then begin
    S := S + Space + 'atrás de proxy reverso (escuta só em 127.0.0.1)' + NewLine;
    S := S + Space + 'a porta NÃO será aberta no firewall' + NewLine;
  end else begin
    S := S + Space + 'acesso direto pela rede' + NewLine;
    S := S + Space + 'a porta será liberada no firewall do Windows' + NewLine;
  end;
  if ChkBackup.Checked then
    S := S + Space + 'backup diário do banco às 02:00, guardando 14 dias' + NewLine
  else
    S := S + Space + 'backup diário: não agendado' + NewLine;
  S := S + NewLine;

  S := S + 'E-mail (SMTP):' + NewLine;
  if Trim(PagSmtp.Values[0]) <> '' then
    S := S + Space + PagSmtp.Values[0] + ':' + PagSmtp.Values[1] + NewLine
  else
    S := S + Space + 'não configurado (pode ser feito depois na tela de Administração)' + NewLine;

  Result := S;
end;

{ ========================================================================== }
{  Instalação                                                                 }
{ ========================================================================== }

procedure Status(const Txt: String);
begin
  WizardForm.StatusLabel.Caption := Txt;
  WizardForm.StatusLabel.Update;
end;

{ --------------------------------------------------------------------------
  Permissões da instalação (1.4.28).

  Fora de "Arquivos de Programas" — em D:\SGConexos, por exemplo — a pasta
  herda do disco permissão que deixa qualquer usuário do servidor GRAVAR nela:
  trocar o start-server.mjs ou o node.exe é rodar código como o serviço. E o
  .env tem a senha do banco em texto puro. A cada instalação e atualização:

    pasta do sistema   Administradores e SYSTEM: controle total;
                       Serviço Local (o serviço) e Usuários: ler e executar;
                       herança do disco removida.
    logs\ e tmp\       Administradores e SYSTEM: controle total;
                       Serviço Local: modificar. Usuários: nada.
    .env               Administradores e SYSTEM: controle total;
                       Serviço Local: ler. Mais ninguém.

  O icacls que falha é avisado: até a 1.4.27 o código de saída era ignorado e
  a falha passava em silêncio.
  -------------------------------------------------------------------------- }
function Icacls(const Alvo, Params: String): Boolean;
var
  Code: Integer;
begin
  Result := Exec(ExpandConstant('{sys}\icacls.exe'), '"' + Alvo + '" ' + Params,
                 '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
  if not Result then
    Log('icacls falhou (codigo ' + IntToStr(Code) + '): "' + Alvo + '" ' + Params);
end;

{ Tira as permissões amplas que tenham sido dadas à mão (herança já removida). }
function TirarAmplas(const Alvo: String): Boolean;
begin
  Result := Icacls(Alvo, '/remove:g *S-1-1-0 /remove:g *S-1-5-11 /remove:g *S-1-5-32-545');
end;

function ProtegerPastas(): Boolean;
var
  App: String;
begin
  App := ExpandConstant('{app}');
  Status('Restringindo as permissões da pasta do sistema...');
  Result :=
    Icacls(App, '/inheritance:r' +
                ' /grant:r ' + SID_ADMINS + ':(OI)(CI)F' +
                ' /grant:r ' + SID_SYSTEM + ':(OI)(CI)F' +
                ' /grant:r ' + SID_SERVICO + ':(OI)(CI)RX' +
                ' /grant:r ' + SID_USUARIOS + ':(OI)(CI)RX') and
    Icacls(App, '/remove:g *S-1-1-0 /remove:g *S-1-5-11');
  ForceDirectories(App + '\logs');
  ForceDirectories(App + '\tmp');
  Result := Result and
    Icacls(App + '\logs', '/inheritance:r' +
                ' /grant:r ' + SID_ADMINS + ':(OI)(CI)F' +
                ' /grant:r ' + SID_SYSTEM + ':(OI)(CI)F' +
                ' /grant:r ' + SID_SERVICO + ':(OI)(CI)M') and
    TirarAmplas(App + '\logs') and
    Icacls(App + '\tmp', '/inheritance:r' +
                ' /grant:r ' + SID_ADMINS + ':(OI)(CI)F' +
                ' /grant:r ' + SID_SYSTEM + ':(OI)(CI)F' +
                ' /grant:r ' + SID_SERVICO + ':(OI)(CI)M') and
    TirarAmplas(App + '\tmp');
  if not Result then
    MsgBox('ATENÇÃO: não foi possível restringir as permissões da pasta do sistema:' + #13#10 +
           App + #13#10 + #13#10 +
           'Sem isso, outros usuários deste servidor podem conseguir alterar os arquivos do ' +
           'sistema ou ler os registros dele. O sistema foi instalado; peça ao administrador do ' +
           'Windows para conferir as permissões. O comando que falhou está no log do instalador.', mbCriticalError, MB_OK);
end;

{ Restringe um arquivo de segredos. `ComServico` dá leitura ao Serviço Local
  (o .env); sem ele, só Administradores e SYSTEM (o arquivo temporário com o
  login de instalação). }
function ProtegerArquivo(const Arq: String; ComServico: Boolean): Boolean;
var
  P: String;
begin
  P := '/inheritance:r /grant:r ' + SID_ADMINS + ':F /grant:r ' + SID_SYSTEM + ':F';
  if ComServico then P := P + ' /grant:r ' + SID_SERVICO + ':R';
  Result := Icacls(Arq, P) and TirarAmplas(Arq);
end;

{ Grava um arquivo com segredo SÓ DEPOIS de restringi-lo: cria vazio, aplica a
  permissão e então escreve. Reescrever um arquivo que já existe mantém a
  permissão dele. Devolve False, sem escrever nada, se a permissão falhar. }
function GravarProtegido(const Arq, Conteudo: String; ComServico: Boolean): Boolean;
begin
  Result := False;
  if not SaveStringToFile(Arq, '', False) then exit;
  if not ProtegerArquivo(Arq, ComServico) then exit;
  Result := SaveStringToFile(Arq, Conteudo, False);
end;

procedure AvisarEnvDesprotegido();
begin
  MsgBox('ATENÇÃO: não foi possível restringir o acesso ao arquivo de configuração:' + #13#10 +
         ExpandConstant('{app}\.env') + #13#10 + #13#10 +
         'Ele guarda a senha do banco de dados. Até que seja corrigido, outros usuários deste ' +
         'servidor podem conseguir lê-lo. Num PowerShell como Administrador:' + #13#10 + #13#10 +
         'icacls "' + ExpandConstant('{app}\.env') + '" /inheritance:r /grant:r *S-1-5-32-544:F ' +
         '/grant:r *S-1-5-18:F /grant:r *S-1-5-19:R', mbCriticalError, MB_OK);
end;

{ Copia um item da instalacao atual para a pasta de rollback. Aceita arquivo
  ou pasta; ausencia nao e erro (versao antiga pode nao ter o item). }
procedure GuardarParaRollback(const Nome: String);
var
  Origem, Destino: String;
begin
  Origem := AddBackslash(ExpandConstant('{app}')) + Nome;
  Destino := AddBackslash(RollbackPasta) + Nome;
  if DirExists(Origem) then begin
    CreateDir(Destino);
    Exec(ExpandConstant('{sys}\xcopy.exe'), '"' + Origem + '" "' + Destino + '" /E /I /Q /Y /H',
         '', SW_HIDE, ewWaitUntilTerminated, CodigoIgnorado);
  end else if FileExists(Origem) then
    FileCopy(Origem, Destino, False);
end;

{ Devolve os arquivos guardados. Chamado so quando o servico nao sobe depois da
  atualizacao — o cliente fica com a versao que estava funcionando. }
procedure DesfazerTroca();
begin
  if RollbackPasta = '' then exit;
  if not DirExists(RollbackPasta) then exit;
  Status('Desfazendo a troca de arquivos...');
  Exec(ExpandConstant('{sys}\xcopy.exe'),
       '"' + AddBackslash(RollbackPasta) + '*" "' + AddBackslash(ExpandConstant('{app}')) + '" /E /I /Q /Y /H',
       '', SW_HIDE, ewWaitUntilTerminated, CodigoIgnorado);
end;

{ Roda ANTES de copiar arquivo nenhum: é aqui que dá para parar o serviço (que
  mantém o node.exe em uso) e desmontar a instalação anterior. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';

  { O icacls funciona nesta máquina? (1.4.28) Sem ele o .env e a pasta ficariam
    abertos; melhor parar AQUI, antes de mexer em qualquer coisa. }
  if not GravarProtegido(ExpandConstant('{tmp}\teste-permissao.txt'), 'teste', True) then begin
    Result := 'O instalador não conseguiu aplicar permissões de arquivo nesta máquina (icacls).' + #13#10 + #13#10 +
              'Sem elas, a senha do banco ficaria legível para outros usuários do servidor, então a ' +
              'instalação foi interrompida antes de alterar qualquer coisa. Confira se o instalador ' +
              'está sendo executado como Administrador.';
    exit;
  end;
  DeleteFile(ExpandConstant('{tmp}\teste-permissao.txt'));

  if ServicoExiste(SERVICO) then begin
    Status('Parando o serviço do sistema...');
    if not PararServico(SERVICO) then begin
      Result := 'Não foi possível parar o serviço "' + SERVICO + '".' + #13#10 + #13#10 +
                'Pare o serviço pelo Gerenciador de Serviços do Windows e execute o ' +
                'instalador novamente.';
      exit;
    end;
  end;

  { --- ATUALIZACAO: guarda a versao anterior antes de trocar os arquivos ---
    So o que a troca sobrescreve: `dist`, `db`, os .mjs e o package.json. O
    node.exe, o nssm.exe e o node_modules pesam ~200 MB e mudam raramente — e
    o `.env` e a pasta `logs` nao sao tocados pela copia.

    Se o servico nao subir depois, `DesfazerTroca` devolve estes arquivos. Nao
    desfaz o BANCO: para isso existe o backup .bak, que e restaurado a mao —
    reverter migration automaticamente exigiria um "down" por migration que
    este projeto nao tem. }
  if EhAtualizar then begin
    Status('Guardando a versão anterior...');
    RollbackPasta := ExpandConstant('{app}\.versao-anterior');
    DelTree(RollbackPasta, True, True, True);
    CreateDir(RollbackPasta);
    GuardarParaRollback('dist');
    GuardarParaRollback('db');
    GuardarParaRollback('package.json');
    GuardarParaRollback('start-server.mjs');
    GuardarParaRollback('db-setup.mjs');
    GuardarParaRollback('conferir-cadastros.mjs');
  end;

  if AntAchou and not EhAtualizar then begin
    Status('Removendo a instalação anterior...');
    RemoverServico(SERVICO, AntPasta);
    RemoverFirewall;
    if AntUninstall <> '' then
      Exec(AntUninstall, '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART', '', SW_HIDE, ewWaitUntilTerminated, Code);
    { A instalação manual não tem desinstalador; e mesmo a do setup.exe pode
      deixar a pasta para trás. A guarda do start-server.mjs evita apagar uma
      pasta que não seja nossa, caso a detecção tenha errado. }
    if EhInstalacaoSG(AntPasta) and (CompareText(AntPasta, ExpandConstant('{app}')) <> 0) then
      DelTree(AntPasta, True, True, True);
  end;
end;

{ Pasta dos arquivos temporários do sistema (1.4.28): exportação e importação
  gravam aqui, e não na pasta temporária do Windows. Fica dentro da instalação,
  com a mesma permissão restrita da pasta de logs. }
function LinhaPastaTemp(): String;
begin
  Result := '# Pasta dos arquivos temporarios do sistema (exportacao, importacao).' + #13#10 +
            'SG_PASTA_TEMP=' + ExpandConstant('{app}\tmp') + #13#10;
end;

function MontarEnv(): String;
var
  S: String;
begin
  S := '# Gerado pelo instalador do SGConexos ' + '{#AppVersion}' + #13#10 +
       '# Contém a SENHA do banco: o acesso a este arquivo é restrito a' + #13#10 +
       '# Administradores e à conta que roda o serviço.' + #13#10 + #13#10 +
       'SQLSERVER_HOST=' + Trim(EdHost.Text) + #13#10 +
       'SQLSERVER_PORT=' + Trim(EdPorta.Text) + #13#10 +
       'SQLSERVER_DATABASE=' + Trim(EdBanco.Text) + #13#10 +
       { SQLSERVER_USER e SQLSERVER_PASSWORD NÃO são escritos aqui (1.4.28): quem
         grava é o db-setup, com o login dedicado que ele cria. O login digitado
         no assistente só instala e não vai para este arquivo. }
       'SQLSERVER_ENCRYPT=true' + #13#10;
  if ChkConfiarCert.Checked then
    S := S + 'SQLSERVER_TRUST_CERT=true' + #13#10
  else
    S := S + 'SQLSERVER_TRUST_CERT=false' + #13#10;
  if InstanciaNome <> '' then
    S := S + 'SQLSERVER_INSTANCE=' + InstanciaNome + #13#10;
  if not CriarBanco then
    S := S + '# O banco é criado pelo administrador do SQL Server, não pelo sistema.' + #13#10 +
             'SQLSERVER_CRIAR_BANCO=false' + #13#10;
  S := S + #13#10 + 'PORT=' + PortaApp + #13#10;
  if UsaNginx then
    S := S + '# Atrás do nginx: escutar só em localhost, para não ser possível' + #13#10 +
             '# contornar o proxy pela porta ' + PortaApp + '.' + #13#10 +
             'HOST=127.0.0.1' + #13#10;
  S := S + 'HEAP_MB=8192' + #13#10;
  S := S + '# Dias de backup diario guardados (tarefa "SGConexos\Backup diario").' + #13#10 +
           'SG_BACKUP_DIAS=14' + #13#10;
  S := S + '# Dias de log diario guardados em logs\ (0 = nao apagar).' + #13#10 +
           'SG_LOG_DIAS=90' + #13#10;
  S := S + LinhaPastaTemp;
  if Trim(PagSmtp.Values[0]) <> '' then
    S := S + #13#10 +
         'SMTP_HOST=' + Trim(PagSmtp.Values[0]) + #13#10 +
         'SMTP_PORT=' + Trim(PagSmtp.Values[1]) + #13#10 +
         'SMTP_USER=' + Trim(PagSmtp.Values[2]) + #13#10 +
         'SMTP_PASS=' + PagSmtp.Values[3] + #13#10 +
         'SMTP_FROM=' + Trim(PagSmtp.Values[4]) + #13#10;
  Result := S;
end;

function UltimasLinhas(const Arquivo: String; Quantas: Integer): String;
var
  Linhas: TArrayOfString;
  i, n: Integer;
begin
  Result := '';
  if LoadStringsFromFile(Arquivo, Linhas) then begin
    n := GetArrayLength(Linhas);
    for i := n - Quantas to n - 1 do
      if i >= 0 then Result := Result + Linhas[i] + #13#10;
  end;
  { Log ausente ou vazio quer dizer que o comando nem chegou a rodar. Dizer isso
    e melhor do que uma caixa de mensagem com um buraco no meio. }
  if Trim(Result) = '' then
    Result := '(o registro nao foi gerado — o comando de configuracao do banco ' +
              'nao chegou a ser executado)' + #13#10;
end;

{ Linhas entre um marcador "=== ... ===" do db-setup e o "===" seguinte. As
  linhas CHAVE=VALOR (SYSADMIN=1) ficam de fora: são para o instalador ler. }
function BlocoDoLog(const Arquivo, Marcador: String): String;
var
  Linhas: TArrayOfString;
  i: Integer;
  Dentro: Boolean;
begin
  Result := '';
  Dentro := False;
  if not LoadStringsFromFile(Arquivo, Linhas) then Exit;
  for i := 0 to GetArrayLength(Linhas) - 1 do begin
    if Pos(Marcador, Linhas[i]) > 0 then
      Dentro := True
    else if Dentro then begin
      if Pos('===', Linhas[i]) = 1 then Break;
      if Pos('SYSADMIN=', Linhas[i]) = 1 then continue;
      if Trim(Linhas[i]) <> '' then Result := Result + Linhas[i] + #13#10 + #13#10;
    end;
  end;
end;

{ O aviso do modo de recuperacao (1.4.1) que o db-setup deixa no log. Vazio
  quando nao ha aviso. }
function AvisoDeLogDeTransacoes(const Arquivo: String): String;
begin
  Result := BlocoDoLog(Arquivo, '=== AVISO: LOG DE TRANSACOES ===');
end;

{ O login de instalação que ficou no .env é sysadmin? O db-setup informa. }
function LogDizSysadmin(const Arquivo: String): Boolean;
var
  Linhas: TArrayOfString;
  i: Integer;
begin
  Result := False;
  if not LoadStringsFromFile(Arquivo, Linhas) then Exit;
  for i := 0 to GetArrayLength(Linhas) - 1 do
    if Trim(Linhas[i]) = 'SYSADMIN=1' then Result := True;
end;

{ O .env no disco já tem a chave? (EnvTemChave olha o .env de ANTES.) }
function EnvDoDiscoTemChave(const Chave: String): Boolean;
var
  Linhas: TArrayOfString;
  i, p: Integer;
  L: String;
begin
  Result := False;
  if not LoadStringsFromFile(ExpandConstant('{app}\.env'), Linhas) then Exit;
  for i := 0 to GetArrayLength(Linhas) - 1 do begin
    L := Trim(Linhas[i]);
    if (L = '') or (Copy(L, 1, 1) = '#') then continue;
    p := Pos('=', L);
    if (p > 0) and (CompareText(Trim(Copy(L, 1, p - 1)), Chave) = 0) then begin
      Result := True;
      exit;
    end;
  end;
end;

{ Executa o db-setup com as variaveis de ambiente da atualizacao. `Backup` e
  '1' ou '0' — ver SG_BACKUP_ANTES no db-setup.mjs.

  Cuidado com as aspas. O `cmd /c` tira a PRIMEIRA e a ULTIMA aspa da linha e
  executa o que sobra. Enquanto a linha comecava direto no caminho do node ela
  precisava de uma aspa a mais (o '""' antes do caminho) para sobrar uma depois
  da poda; com os `set` na frente, essa aspa extra passou a cair no MEIO do
  comando e o cmd respondia "A sintaxe do nome do arquivo, do nome do diretorio
  ou do rotulo do volume esta incorreta" sem nem rodar o db-setup — e sem abrir
  o arquivo de log, entao o log da instalacao ANTERIOR continuava la e o
  instalador mostrava um registro de sucesso velho junto da mensagem de falha.

  Por isso o log e apagado antes: se o cmd nao chegar a cria-lo, a mensagem de
  erro mostra vazio em vez de mentir com o conteudo da instalacao anterior. }
procedure RodarDbSetup(const ArqLog, Backup, LogSimple: String; var Code: Integer);
var
  Extra: String;
begin
  DeleteFile(ArqLog);
  { Login dedicado (1.4.28). Na linha de comando vão só o NOME do login e o
    CAMINHO do arquivo com o login de instalação — nunca uma senha. `set "X=Y"`
    protege o caminho de caracteres especiais do cmd. }
  Extra := '';
  if (not EhAtualizar) or TrocarLoginNaAtualizacao then
    Extra := Extra + 'set "SG_LOGIN_APP=' + LoginApp + '"&& ';
  if ArqCredSetup <> '' then
    Extra := Extra + 'set "SG_CREDENCIAIS_SETUP=' + ArqCredSetup + '"&& ';
  Exec(ExpandConstant('{cmd}'),
       '/c "set SG_VERSAO={#AppVersion}&& set SG_BACKUP_ANTES=' + Backup +
       '&& set SG_LOG_SIMPLE=' + LogSimple + '&& ' + Extra + '"' +
       ExpandConstant('{app}\node.exe') + '" "' + ExpandConstant('{app}\db-setup.mjs') +
       '" > "' + ArqLog + '" 2>&1"',
       ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code);
end;

{ Senha do admin de volta à inicial (1.4.12). Mesmo jeito de chamar o node
  que o RodarDbSetup, com a saída num log próprio. }
procedure RedefinirSenhaAdmin();
var
  Code: Integer;
  ArqLog: String;
begin
  Status('Redefinindo a senha do admin...');
  ArqLog := ExpandConstant('{app}\logs\redefinir-senha-admin.log');
  DeleteFile(ArqLog);
  Exec(ExpandConstant('{cmd}'),
       '/c ""' + ExpandConstant('{app}\node.exe') + '" "' +
       ExpandConstant('{app}\redefinir-senha-admin.mjs') + '" > "' + ArqLog + '" 2>&1"',
       ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code);
  if Code = 0 then
    Log('Senha do admin redefinida para a inicial.')
  else
    MsgBox('Não foi possível redefinir a senha do admin (código ' + IntToStr(Code) + ').' + #13#10 + #13#10 +
           'O sistema foi atualizado normalmente; só a senha não mudou. O motivo está em:' + #13#10 +
           ArqLog, mbError, MB_OK);
end;

procedure ConfigurarBanco();
var
  Code: Integer;
  ArqLog, LogSimple: String;
begin
  Status('Configurando o banco de dados...');
  ArqLog := ExpandConstant('{app}\logs\instalacao-banco.log');

  { Instalação nova (1.4.28): o login digitado vai para um arquivo na pasta
    temporária do próprio setup, restrito a Administradores e SYSTEM, e o
    db-setup recebe só o caminho. O arquivo é apagado logo depois. }
  ArqCredSetup := '';
  if not EhAtualizar then begin
    ArqCredSetup := ExpandConstant('{tmp}\login-instalacao.txt');
    if not GravarProtegido(ArqCredSetup,
             'SQLSERVER_USER=' + Trim(PagLogin.Values[0]) + #13#10 +
             'SQLSERVER_PASSWORD=' + PagLogin.Values[1] + #13#10, False) then begin
      DeleteFile(ArqCredSetup);
      ArqCredSetup := '';
      BancoFalhou := True;
      MsgBox('Não foi possível preparar o arquivo temporário com o login do banco (permissões).' + #13#10 + #13#10 +
             'O banco NÃO foi configurado e o serviço não será iniciado. Execute o instalador ' +
             'de novo, como Administrador.', mbError, MB_OK);
      exit;
    end;
  end;

  { SG_VERSAO nomeia o arquivo de backup; SG_BACKUP_ANTES liga a copia de
    seguranca antes das migrations (so acontece se houver alguma pendente). }
  LogSimple := 'perguntar';
  RodarDbSetup(ArqLog, '1', LogSimple, Code);

  { Codigo 4 (1.4.1) = banco no modo FULL sem backup do log. O db-setup PAROU
    antes de gravar qualquer coisa: com o log cheio, nada grava, nem a
    atualizacao. Foi o que parou a base do cliente em 26/10/2026, e o DBA nao
    tinha como liberar. No modo SIMPLE o log se reaproveita sozinho; sem
    backup do log, o FULL nao dava recuperacao nenhuma a mais, e o backup
    completo diario continua igual. A decisao e de quem instala. Em modo
    silencioso, a resposta e Nao: so avisa, como antes. }
  if Code = 4 then begin
    if SuppressibleMsgBox('O banco de dados está no modo de recuperação FULL, mas ninguém faz o ' +
              'backup do log de transações.' + #13#10 + #13#10 +
              'Nesse modo o log só libera espaço com esse backup. Sem ele, o log cresce até ' +
              'encher, e o banco passa a recusar toda gravação: o SGConexos para (foi o que ' +
              'aconteceu em 26/10/2026).' + #13#10 + #13#10 +
              'Passar o banco para o modo SIMPLE e liberar o log agora? No modo SIMPLE o log ' +
              'se reaproveita sozinho. O backup completo diário continua valendo; só deixa de ' +
              'existir a recuperação ponto a ponto, que depende do backup do log e hoje não ' +
              'acontece.' + #13#10 + #13#10 +
              'Responda Não se o administrador do SQL Server for configurar o backup do log.',
              mbConfirmation, MB_YESNO, IDNO) = IDYES then begin
      Status('Liberando o log de transações do banco...');
      LogSimple := '1';
    end else
      LogSimple := '0';
    RodarDbSetup(ArqLog, '1', LogSimple, Code);
  end;

  { Codigo 3 = o db-setup nao conseguiu o backup e PAROU antes de mexer no
    banco. E o unico caso em que vale perguntar: o banco esta intacto, e a
    decisao de seguir sem copia de seguranca e do cliente, nao do instalador.

    Sem esta distincao, quem nao tem permissao de BACKUP DATABASE (comum
    quando o DBA entrega o banco pronto com db_owner) ficaria travado sem
    conseguir atualizar. }
  if Code = 3 then begin
    if MsgBox('Não foi possível gerar o backup do banco antes de atualizá-lo.' + #13#10 + #13#10 +
              UltimasLinhas(ArqLog, 8) + #13#10 +
              'O banco ainda NÃO foi alterado.' + #13#10 + #13#10 +
              'Continuar a atualização SEM a cópia de segurança? As alterações no banco ' +
              'não têm como ser desfeitas depois.' + #13#10 + #13#10 +
              'O recomendado é responder Não, resolver a permissão ou o espaço em disco, ' +
              'e executar o instalador de novo.',
              mbError, MB_YESNO or MB_DEFBUTTON2) = IDYES then begin
      Status('Atualizando o banco sem backup...');
      RodarDbSetup(ArqLog, '0', LogSimple, Code);
    end;
  end;

  { O login de instalação não fica no disco nem um minuto a mais. }
  if ArqCredSetup <> '' then begin
    DeleteFile(ArqCredSetup);
    ArqCredSetup := '';
  end;

  { Codigo 5 (1.4.28) = banco pronto, mas o login dedicado nao foi criado. Na
    instalacao nova o db-setup gravou no .env o login digitado, para o sistema
    subir; na atualizacao o .env ficou como estava. So avisa. }
  if Code = 5 then begin
    if EhAtualizar then
      SuppressibleMsgBox('A atualização foi feita, mas o login próprio do sistema ("' + LoginApp +
             '") não pôde ser criado:' + #13#10 + #13#10 +
             BlocoDoLog(ArqLog, '=== LOGIN DEDICADO NAO CRIADO ===') +
             'O sistema continua com o login atual, que tem controle total do SQL Server. Peça ao ' +
             'administrador do SQL Server para criar o login dedicado (manual de instalação, ' +
             'Anexo A) e trocá-lo no .env.', mbError, MB_OK, IDOK)
    else if LogDizSysadmin(ArqLog) then
      SuppressibleMsgBox('ATENÇÃO: o banco foi configurado, mas o login próprio do sistema ("' +
             LoginApp + '") não pôde ser criado:' + #13#10 + #13#10 +
             BlocoDoLog(ArqLog, '=== LOGIN DEDICADO NAO CRIADO ===') +
             'O login "' + Trim(PagLogin.Values[0]) + '" ficou gravado no .env e é SYSADMIN: tem ' +
             'controle total do SQL Server. O sistema não deve rodar assim. Peça ao administrador ' +
             'do SQL Server para criar o login dedicado, com db_owner só no banco "' + NomeBanco +
             '" (manual de instalação, Anexo A), e troque-o no .env.', mbCriticalError, MB_OK, IDOK)
    else
      SuppressibleMsgBox('O banco foi configurado, mas o login próprio do sistema ("' + LoginApp +
             '") não pôde ser criado:' + #13#10 + #13#10 +
             BlocoDoLog(ArqLog, '=== LOGIN DEDICADO NAO CRIADO ===') +
             'O sistema vai rodar com o login "' + Trim(PagLogin.Values[0]) + '", digitado na ' +
             'instalação. Ele não deve ser sysadmin: o sistema só precisa de db_owner no banco "' +
             NomeBanco + '".', mbInformation, MB_OK, IDOK);
    Code := 0;
  end;

  BancoFalhou := (Code <> 0);

  { Instalação nova que falhou antes de o db-setup gravar o login no .env: o
    login digitado vai para lá, como até a 1.4.27, para que "Atualizar" (rodar
    o instalador de novo) consiga terminar o serviço — e ela oferece a troca
    para o login dedicado. Sem isto o .env ficaria sem login e nada o
    recuperaria a não ser editá-lo à mão. }
  if BancoFalhou and (not EhAtualizar) and (not EnvDoDiscoTemChave('SQLSERVER_PASSWORD')) then
    SaveStringToFile(ExpandConstant('{app}\.env'), '' + #13#10 +
      '# Login de INSTALACAO, gravado porque a configuracao do banco falhou.' + #13#10 +
      '# Ao rodar o instalador de novo (Atualizar), ele oferece trocar pelo login dedicado.' + #13#10 +
      'SQLSERVER_USER=' + Trim(PagLogin.Values[0]) + #13#10 +
      'SQLSERVER_PASSWORD=' + PagLogin.Values[1] + #13#10, True);

  if BancoFalhou then
    MsgBox('A configuração do banco de dados falhou.' + #13#10 + #13#10 +
           UltimasLinhas(ArqLog, 12) + #13#10 +
           'O sistema foi instalado, mas o serviço NÃO será iniciado enquanto isso não ' +
           'for resolvido. O registro completo está em:' + #13#10 + ArqLog,
           mbError, MB_OK)
  else if BlocoDoLog(ArqLog, '=== AVISO: LOGIN SYSADMIN ===') <> '' then
    SuppressibleMsgBox('Atenção ao login do banco de dados.' + #13#10 + #13#10 +
           BlocoDoLog(ArqLog, '=== AVISO: LOGIN SYSADMIN ==='), mbInformation, MB_OK, IDOK);

  if (not BancoFalhou) and (AvisoDeLogDeTransacoes(ArqLog) <> '') then
    { So avisa: a instalacao seguiu. A escolha do modo de recuperacao e do DBA. }
    SuppressibleMsgBox('Atenção ao log de transações do banco de dados.' + #13#10 + #13#10 +
           AvisoDeLogDeTransacoes(ArqLog) +
           'Veja "Backup do log de transações" no manual de instalação.',
           mbInformation, MB_OK, IDOK);
end;

procedure ConfigurarServico();
var
  Code: Integer;
  Nssm, Node, App: String;
  i: Integer;
begin
  Status('Instalando o serviço do Windows...');
  Nssm := ExpandConstant('{app}\nssm.exe');
  Node := ExpandConstant('{app}\node.exe');
  App := ExpandConstant('{app}');

  { Recriar em vez de instalar por cima: "nssm install" num serviço existente
    falha, e antes essa falha passava despercebida — o serviço continuava
    apontando para a instalação velha. }
  RemoverServico(SERVICO, App);

  Exec(Nssm, 'install ' + SERVICO + ' "' + Node + '" "' + App + '\start-server.mjs"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  if Code <> 0 then begin
    ServicoFalhou := True;
    MsgBox('Não foi possível criar o serviço do Windows "' + SERVICO + '".', mbError, MB_OK);
    exit;
  end;
  Exec(Nssm, 'set ' + SERVICO + ' AppDirectory "' + App + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Nssm, 'set ' + SERVICO + ' DisplayName "{#AppNomeLongo}"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Nssm, 'set ' + SERVICO + ' Description "Servidor do {#AppNomeLongo}"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Nssm, 'set ' + SERVICO + ' Start SERVICE_AUTO_START', '', SW_HIDE, ewWaitUntilTerminated, Code);
  { NODE_OPTIONS eleva o heap direto (sob serviço não usamos o re-exec interno);
    __SG_HEAP_RAISED=1 evita que o start-server relance o processo. }
  Exec(Nssm, 'set ' + SERVICO + ' AppEnvironmentExtra NODE_OPTIONS=--max-old-space-size=8192 __SG_HEAP_RAISED=1', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Nssm, 'set ' + SERVICO + ' AppExit Default Restart', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Nssm, 'set ' + SERVICO + ' AppRestartDelay 5000', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Nssm, 'set ' + SERVICO + ' AppStdout "' + App + '\logs\servico-out.log"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Nssm, 'set ' + SERVICO + ' AppStderr "' + App + '\logs\servico-err.log"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Nssm, 'set ' + SERVICO + ' AppRotateFiles 1', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Nssm, 'set ' + SERVICO + ' AppRotateBytes 10485760', '', SW_HIDE, ewWaitUntilTerminated, Code);

  { Conta do serviço (1.4.28): Serviço Local, e não mais Sistema Local. Sistema
    Local é a conta mais poderosa do Windows; uma falha no sistema viraria
    controle da máquina. O serviço só precisa ler a pasta e o .env e gravar em
    logs\ e tmp\ (ProtegerPastas), escutar numa porta acima de 1024 e falar
    com o SQL Server por login SQL — não usa autenticação do Windows, então não
    precisa de credencial de rede. }
  Exec(Nssm, 'set ' + SERVICO + ' ObjectName "' + CONTA_SERVICO + '" ""', '', SW_HIDE, ewWaitUntilTerminated, Code);
  if Code <> 0 then
    MsgBox('ATENÇÃO: não foi possível configurar o serviço para rodar com a conta Serviço Local ' +
           '(código ' + IntToStr(Code) + '). Ele vai rodar com a conta Sistema Local, que tem ' +
           'controle total desta máquina.' + #13#10 + #13#10 +
           'Para corrigir depois, num PowerShell como Administrador:' + #13#10 +
           '"' + Nssm + '" set ' + SERVICO + ' ObjectName "' + CONTA_SERVICO + '" ""',
           mbCriticalError, MB_OK);

  if BancoFalhou then begin
    Status('Serviço instalado, mas não iniciado (banco pendente).');
    exit;
  end;

  Status('Iniciando o serviço...');
  Exec(Nssm, 'start ' + SERVICO, '', SW_HIDE, ewWaitUntilTerminated, Code);
  for i := 1 to 40 do begin
    if ServicoRodando(SERVICO) then break;
    Sleep(500);
  end;
  if not ServicoRodando(SERVICO) then begin
    ServicoFalhou := True;

    { Numa ATUALIZACAO, servico que nao sobe deixa o cliente sem sistema — e o
      dele estava funcionando ha cinco minutos. Oferece voltar os arquivos.

      ⚠️ O BANCO nao volta junto: as migrations ja aplicadas continuam. Se a
      versao anterior nao souber lidar com o schema novo, o caminho e restaurar
      o .bak, e por isso a mensagem diz onde ele esta. }
    if EhAtualizar and (RollbackPasta <> '') then begin
      if MsgBox('A nova versão foi instalada, mas o serviço "' + SERVICO + '" não entrou em ' +
                'execução.' + #13#10 + #13#10 +
                'O motivo costuma estar em:' + #13#10 + App + '\logs\servico-err.log' + #13#10 + #13#10 +
                'Deseja voltar para a versão anterior (' + AntVersao + ')?' + #13#10 + #13#10 +
                'ATENÇÃO: os arquivos do sistema voltam, mas as alterações já feitas no ' +
                'BANCO DE DADOS não. Se a versão anterior não funcionar com o banco atualizado, ' +
                'será preciso restaurar o backup gerado antes desta atualização.',
                mbError, MB_YESNO) = IDYES then begin
        Exec(Nssm, 'stop ' + SERVICO, '', SW_HIDE, ewWaitUntilTerminated, Code);
        DesfazerTroca;
        Exec(Nssm, 'start ' + SERVICO, '', SW_HIDE, ewWaitUntilTerminated, Code);
        for i := 1 to 40 do begin
          if ServicoRodando(SERVICO) then break;
          Sleep(500);
        end;
        if ServicoRodando(SERVICO) then
          MsgBox('A versão anterior foi restaurada e o serviço está em execução.' + #13#10 + #13#10 +
                 'O sistema voltou ao estado de antes desta atualização.', mbInformation, MB_OK)
        else
          MsgBox('A versão anterior foi restaurada, mas o serviço continua fora do ar.' + #13#10 + #13#10 +
                 'Verifique:' + #13#10 + App + '\logs\servico-err.log', mbError, MB_OK);
      end;
    end else
      MsgBox('O serviço "' + SERVICO + '" foi instalado, mas não entrou em execução.' + #13#10 + #13#10 +
             'O motivo costuma estar registrado em:' + #13#10 +
             App + '\logs\servico-err.log', mbError, MB_OK);
  end else begin
    { Deu certo: a copia de rollback (~50 MB) nao precisa ficar ocupando disco
      na maquina do cliente. O backup do BANCO fica — esse e o que importa. }
    if RollbackPasta <> '' then DelTree(RollbackPasta, True, True, True);
  end;
end;

procedure ConfigurarFirewall();
var
  Code: Integer;
begin
  { Atualização com a regra AUSENTE: a TI fechou a porta, em geral porque o
    acesso passa por um proxy (nginx/IIS) e a porta direta contornaria o
    HTTPS. Recriar a regra reabriria a porta em silêncio (1.4.12). }
  if EhAtualizar and AntServico and (not AntRegraFw) and (not UsaNginx) then begin
    Log('Firewall: a regra "' + REGRA_FW + '" não existia antes da atualização; a porta continua fechada.');
    exit;
  end;
  RemoverFirewall;
  { Atrás do nginx a porta do Node não é aberta de propósito: quem atende a
    rede é o proxy. }
  if UsaNginx then exit;
  Status('Liberando a porta no firewall do Windows...');
  Exec(ExpandConstant('{sys}\netsh.exe'),
       'advfirewall firewall add rule name="' + REGRA_FW + '" dir=in action=allow protocol=TCP localport=' +
       PortaApp, '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

{ --------------------------------------------------------------------------
  `.env` numa ATUALIZAÇÃO: preservar, não reescrever.

  O arquivo é do cliente depois da primeira instalação — ele pode ter mexido em
  SMTP, HEAP_MB, porta, ou acrescentado algo que só o ambiente dele exige.
  Reescrever a partir das telas apagaria tudo isso em silêncio.

  Aqui só ACRESCENTAMOS as chaves que a versão nova passou a exigir e que ainda
  não existem no arquivo. Chave que já está lá nunca é tocada, nem para
  "corrigir" o valor: se está diferente do padrão, é porque alguém quis.

  ⚠️ Ao introduzir uma variável de ambiente nova numa versão futura, a linha
  correspondente entra AQUI. Sem isso o sistema sobe sem ela na máquina de quem
  atualizou, e só quem instalou do zero teria a chave.
  -------------------------------------------------------------------------- }
procedure ComplementarEnv();
var
  Novas, Env: String;
begin
  Env := ExpandConstant('{app}\.env');
  Novas := '';

  { A lista vem GERADA de src/config/variaveis-ambiente.ts. Estava digitada aqui,
    e era o unico lugar que fazia uma variavel nova chegar em quem ATUALIZA —
    depender de alguem lembrar de edita-la era o proprio defeito. Agora sai da
    mesma fonte que o .env.example e o env.modelo, e o `check:env` denuncia se
    ficar para tras. }
  ChavesNovasDoEnv(Novas);

  { Pasta temporária (1.4.28): o valor depende da pasta da instalação, então
    não cabe na lista gerada, que só tem valores fixos. }
  if not EnvTemChave('SG_PASTA_TEMP') then
    Novas := Novas + LinhaPastaTemp;

  { Certificado do SQL Server (1.4.28): sem a chave, o db-setup e as rotinas
    passaram a VALIDAR o certificado. Um .env antigo sem ela sempre aceitou o
    autoassinado; a linha explícita mantém o que funcionava e deixa a escolha
    visível no arquivo. }
  if not EnvTemChave('SQLSERVER_TRUST_CERT') then
    Novas := Novas + '# Aceita o certificado autoassinado do SQL Server (era o padrao implicito).' + #13#10 +
             'SQLSERVER_TRUST_CERT=true' + #13#10;

  if Novas = '' then exit;

  Status('Complementando a configuração...');
  { A linha nao pode COMECAR com #13: o pre-processador do Inno le '#' no inicio
    da linha como diretiva e para com "Unknown preprocessor directive". }
  SaveStringToFile(Env, '' + #13#10 +
    '# --- acrescentado pela atualização para a versão {#AppVersion} ---' + #13#10 +
    Novas, True);
end;

{ Backup diário (1.2, issue #32): tarefa agendada do Windows que roda o
  backup-rotina.mjs às 02:00, como SYSTEM.

  Por que SYSTEM, e não Serviço Local como o serviço (1.4.28): quem grava o
  .bak é o próprio SQL Server, mas a rotina também APAGA os backups vencidos
  (retenção), direto na pasta de backup da instância. Essa pasta (em geral
  ...\MSSQLxx\MSSQL\Backup) só dá acesso a Administradores, SYSTEM e à conta
  do SQL Server; como Serviço Local a listagem falharia e a rotina registraria
  o backup inteiro como erro. A tarefa não escuta rede nem recebe entrada de
  usuário: roda só o backup-rotina.mjs da pasta do sistema, que só
  Administradores e SYSTEM podem alterar (ProtegerPastas).

  Instalação nova: segue a caixa da página Aplicação. Atualização: as páginas
  não aparecem, então a tarefa é RECRIADA se já existia (o caminho do
  node.exe pode ter mudado) — quem desligou o backup continua sem ele.

  A exceção é a PRIMEIRA atualização para a 1.2: quem vem da 1.1.x nunca viu a
  caixa e não tem a tarefa, e sem esta regra ficaria sem backup sem ter
  escolhido isso. O sinal é o .env de ANTES da atualização (EnvAnterior, lido
  no início) não ter SG_BACKUP_DIAS: toda instalação 1.2 grava essa chave,
  com a caixa marcada ou não. }
const
  TAREFA_BACKUP = 'SGConexos\Backup diario';

function TarefaBackupExiste(): Boolean;
var
  Code: Integer;
begin
  Result := Exec(ExpandConstant('{sys}\schtasks.exe'), '/Query /TN "' + TAREFA_BACKUP + '"',
                 '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

procedure ConfigurarBackup();
var
  Code: Integer;
  Criar: Boolean;
  Acao: String;
begin
  if EhAtualizar then
    Criar := TarefaBackupExiste() or not EnvTemChave('SG_BACKUP_DIAS')
  else
    Criar := ChkBackup.Checked;

  if not Criar then begin
    { Reinstalação sem backup: tira a tarefa que tenha ficado de antes. }
    if not EhAtualizar then
      Exec(ExpandConstant('{sys}\schtasks.exe'), '/Delete /TN "' + TAREFA_BACKUP + '" /F',
           '', SW_HIDE, ewWaitUntilTerminated, Code);
    exit;
  end;

  Status('Agendando o backup diário do banco...');
  { /TR com aspas internas escapadas por \" — é a regra do schtasks, não do Inno. }
  Acao := '\"' + ExpandConstant('{app}\node.exe') + '\" \"' +
          ExpandConstant('{app}\backup-rotina.mjs') + '\"';
  Exec(ExpandConstant('{sys}\schtasks.exe'),
       '/Create /F /TN "' + TAREFA_BACKUP + '" /SC DAILY /ST 02:00 /RU SYSTEM /RL HIGHEST ' +
       '/TR "' + Acao + '"',
       '', SW_HIDE, ewWaitUntilTerminated, Code);
  if Code <> 0 then
    SuppressibleMsgBox('Não foi possível agendar o backup diário do banco (código ' +
                       IntToStr(Code) + ').' + #13#10 + #13#10 +
                       'O sistema foi instalado normalmente. O backup pode ser agendado depois ' +
                       'pelo Agendador de Tarefas, rodando "node.exe backup-rotina.mjs" na ' +
                       'pasta da instalação.', mbError, MB_OK, IDOK);
end;

{ ========================================================================== }
{  Proxy (nginx) que publica o sistema - 1.4.12                               }
{ ========================================================================== }

{ Quem confere e ajusta é o proxy\nginx-sgconexos.ps1 (o mesmo que a TI pode
  rodar à mão). Aqui só se chama, lê o resultado (CHAVE=VALOR) e pergunta. }

function ValorDe(const Linhas: TArrayOfString; const Chave: String): String;
var
  i: Integer;
begin
  Result := '';
  for i := 0 to GetArrayLength(Linhas) - 1 do
    if Pos(Chave + '=', Linhas[i]) = 1 then begin
      Result := Trim(Copy(Linhas[i], Length(Chave) + 2, MaxInt));
      exit;
    end;
end;

function RodarScriptNginx(const Modo: String; var Linhas: TArrayOfString): Boolean;
var
  Arq, Script: String;
  Code: Integer;
begin
  Result := False;
  SetArrayLength(Linhas, 0);
  Script := ExpandConstant('{app}\proxy\nginx-sgconexos.ps1');
  if not FileExists(Script) then exit;
  Arq := ExpandConstant('{tmp}\nginx-' + Modo + '.txt');
  DeleteFile(Arq);
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
              '-NoProfile -ExecutionPolicy Bypass -File "' + Script + '" -Modo ' + Modo +
              ' -Saida "' + Arq + '"', '', SW_HIDE, ewWaitUntilTerminated, Code) then exit;
  Result := LoadStringsFromFile(Arq, Linhas);
end;

function DescreverFaltas(const Codigos: String): String;
var
  c: String;
begin
  Result := '';
  c := ',' + Codigos + ',';
  if Pos(',CORPO,', c) > 0 then
    Result := Result + '    • limite de envio (client_max_body_size 1024m): sem ele, a importação de ' +
              'planilha acima de 1 MB é recusada (erro 413);' + #13#10;
  if Pos(',TEMPO,', c) > 0 then
    Result := Result + '    • tempo limite de 1 hora (proxy_read_timeout e proxy_send_timeout): sem ele, ' +
              'importações e exportações longas são cortadas (erro 504);' + #13#10;
  if Pos(',BUFFER,', c) > 0 then
    Result := Result + '    • proxy_buffering off: sem ele, os avisos em tempo real ficam presos no nginx;' + #13#10;
  if Pos(',PROTO,', c) > 0 then
    Result := Result + '    • cabeçalho X-Forwarded-Proto: sem ele, o cookie de sessão sai sem a marca de ' +
              'seguro em HTTPS;' + #13#10;
  if Pos(',REDIR80,', c) > 0 then
    Result := Result + '    • redirecionamento de http para https: hoje quem digita o endereço sem o "s" ' +
              'não chega ao sistema.' + #13#10;
end;

procedure VerificarProxy();
var
  Linhas, Res: TArrayOfString;
  Situacao, Faltas, Comando, Leia, Copias: String;
begin
  Comando := 'powershell -ExecutionPolicy Bypass -File "' +
             ExpandConstant('{app}\proxy\nginx-sgconexos.ps1') + '"';
  Leia := ExpandConstant('{app}\proxy\LEIA-ME-nginx.txt');
  Status('Conferindo o nginx deste servidor...');
  if not RodarScriptNginx('Verificar', Linhas) then begin
    Log('nginx: a conferência não pôde ser feita.');
    exit;
  end;
  Situacao := ValorDe(Linhas, 'STATUS');
  Faltas := ValorDe(Linhas, 'FALTA');
  Log('nginx: STATUS=' + Situacao + ' FALTA=' + Faltas);

  if Situacao = 'FALTA' then begin
    if ModoSilencioso then exit;  { sem ninguém para responder: não altera }
    if MsgBox('O nginx deste servidor publica o sistema, mas a configuração dele não tem ' +
              'ajustes que o sistema precisa:' + #13#10 + #13#10 +
              DescreverFaltas(Faltas) + #13#10 +
              'Arquivo: ' + ValorDe(Linhas, 'ARQUIVO') + #13#10 + #13#10 +
              'Aplicar agora?' + #13#10 + #13#10 +
              'O instalador guarda uma cópia de cada arquivo alterado, valida com "nginx -t" e ' +
              'recarrega o nginx sem derrubar ninguém. Se algo falhar, os arquivos voltam como ' +
              'estavam. Os outros sites do nginx não são alterados.',
              mbConfirmation, MB_YESNO) = IDYES then begin
      Status('Ajustando o nginx...');
      if RodarScriptNginx('Aplicar', Res) and (ValorDe(Res, 'STATUS') = 'APLICADO') then begin
        Copias := ValorDe(Res, 'BACKUP');
        StringChangeEx(Copias, ';', #13#10, True);
        MsgBox('Ajustes aplicados no nginx e recarregados.' + #13#10 + #13#10 +
               'Cópia dos arquivos originais:' + #13#10 + Copias, mbInformation, MB_OK);
      end else
        MsgBox('Não foi possível ajustar o nginx automaticamente. Nada foi alterado.' + #13#10 + #13#10 +
               ValorDe(Res, 'DETALHE') + #13#10 + #13#10 +
               'Os ajustes estão descritos em:' + #13#10 + Leia, mbError, MB_OK);
    end else
      MsgBox('Nada foi alterado no nginx.' + #13#10 + #13#10 +
             'Os ajustes estão descritos em:' + #13#10 + Leia + #13#10 + #13#10 +
             'Para aplicá-los depois, num PowerShell como Administrador:' + #13#10 +
             Comando + ' -Modo Aplicar', mbInformation, MB_OK);
    exit;
  end;

  { Nenhum nginx local publica o sistema, mas a TI fechou a porta direta: o
    acesso passa por um proxy em OUTRO servidor, que daqui não dá para ver. }
  if ((Situacao = 'SEM_NGINX') or (Situacao = 'NAO_PUBLICA')) and EhAtualizar and AntServico and
     (not AntRegraFw) and (not UsaNginx) then
    SuppressibleMsgBox('O acesso a este sistema parece passar por um proxy (nginx ou IIS) em ' +
                       'outro servidor, que o instalador não consegue conferir.' + #13#10 + #13#10 +
                       'Peça à TI que confira os ajustes que o sistema precisa, descritos em:' + #13#10 +
                       Leia + #13#10 + #13#10 +
                       'Para testar pelo endereço, de qualquer computador:' + #13#10 +
                       Comando + ' -Modo Testar -Url https://<endereço do sistema>',
                       mbInformation, MB_OK, IDOK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then begin
    { Permissões primeiro (1.4.28): a pasta, logs\ e tmp\ ficam restritas antes
      de qualquer segredo ser gravado. A falha é avisada em ProtegerPastas. }
    ProtegerPastas;
    if EhAtualizar then begin
      { O `.env` veio junto na pasta e não foi tocado pela cópia (ele não está
        na seção [Files]). Restringe (a 1.4.28 acrescenta a leitura pelo
        Serviço Local) e só completa o que falta. }
      if not ProtegerArquivo(ExpandConstant('{app}\.env'), True) then
        AvisarEnvDesprotegido;
      ComplementarEnv;
    end else begin
      { Criado vazio, restringido e só então escrito. Se a permissão falhar,
        nada é gravado e o banco não é configurado: o db-setup gravaria a
        senha num arquivo que qualquer usuário lê. }
      if not GravarProtegido(ExpandConstant('{app}\.env'), MontarEnv, True) then begin
        MsgBox('Não foi possível restringir o acesso ao arquivo de configuração:' + #13#10 +
               ExpandConstant('{app}\.env') + #13#10 + #13#10 +
               'Por segurança ele NÃO foi preenchido, o banco não foi configurado e o serviço ' +
               'não será iniciado. Execute o instalador de novo, como Administrador.',
               mbCriticalError, MB_OK);
        BancoFalhou := True;
      end;
    end;
    if not BancoFalhou then ConfigurarBanco;
    if AntAchou and ChkSenhaAdmin.Checked and not BancoFalhou then RedefinirSenhaAdmin;
    ConfigurarFirewall;
    ConfigurarServico;
    ConfigurarBackup;
    if InstalacaoOk then VerificarProxy;
  end;
end;

{ ========================================================================== }
{  Desinstalação                                                              }
{ ========================================================================== }

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Env: String;
begin
  if CurUninstallStep = usPostUninstall then begin
    Env := ExpandConstant('{app}\.env');
    if FileExists(Env) then begin
      if MsgBox('Deseja manter o arquivo de configuração (.env) com os dados de conexão ' +
                'do banco?' + #13#10 + #13#10 +
                'Mantendo, uma reinstalação futura já vem preenchida com servidor, banco e ' +
                'usuário. O arquivo contém a senha do banco.' + #13#10 + #13#10 +
                Env, mbConfirmation, MB_YESNO) = IDNO then
        DeleteFile(Env);
    end;
    { O banco de dados nunca é tocado na desinstalação — os dados do cliente
      continuam no SQL Server. }
  end;
end;
