; ============================================================================
;  Instalador do Sistema de Gestão de Conexos (SGConexos)
;  Inno Setup 6 — compile com ISCC.exe sgconexos.iss (ver LEIA-ME.md)
;
;  Antes de compilar, rode  montar-payload.ps1  para gerar a pasta payload\
;  (app buildado + node_modules de produção + node.exe + nssm.exe + db/).
;
;  Assume que o SQL Server 2016+ JÁ EXISTE no servidor (o assistente só coleta a
;  conexão). Instalar o SQL Express fica para uma versão futura.
; ============================================================================

#define AppName "SGConexos"
#define AppNomeLongo "Sistema de Gestao de Conexos"
#define AppVersion "1.0.1"
#define AppPublisher "Record"
#define ServiceName "SGConexos"

[Setup]
AppId={{7C2E9A10-9C3B-4E2A-8B1D-5A2F0C4E9B10}
AppName={#AppNomeLongo}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
OutputBaseFilename=sgconexos-setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
; Precisa de admin: instala serviço do Windows e abre o firewall.
PrivilegesRequired=admin
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
DisableWelcomePage=no
UninstallDisplayName={#AppNomeLongo}

; --- Assinatura de codigo (opcional) ---------------------------------------
; Sem assinar, o Windows SmartScreen mostra "editor desconhecido". Com um
; certificado de assinatura de codigo (.pfx), compile assim para assinar o
; setup.exe E o desinstalador de uma vez:
;
;   ISCC /DSIGN ^
;     /Ssgconexos="signtool.exe sign /fd sha256 /f $qC:\cert.pfx$q /p SENHA /tr http://timestamp.digicert.com /td sha256 $f" ^
;     installer\sgconexos.iss
;
; (signtool.exe vem do Windows SDK.) Sem /DSIGN, compila normal, sem assinar.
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
; Pasta de logs gravável pelo serviço.
Name: "{app}\logs"

[Icons]
Name: "{group}\Abrir o {#AppName} no navegador"; Filename: "http://localhost:{code:GetPorta}/"
Name: "{group}\Pasta de logs"; Filename: "{app}\logs"
Name: "{group}\Desinstalar o {#AppName}"; Filename: "{uninstallexe}"

[Run]
; 1. Configura o banco (cria schema + migrations). O .env já foi escrito no ssPostInstall.
Filename: "{app}\node.exe"; Parameters: """{app}\db-setup.mjs"""; WorkingDir: "{app}"; \
  StatusMsg: "Configurando o banco de dados..."; Flags: runhidden waituntilterminated

; 2. Instala o serviço do Windows apontando para o start-server.mjs.
;    NODE_OPTIONS eleva o heap direto (sob serviço não usamos o re-exec interno);
;    __SG_HEAP_RAISED=1 evita que o start-server relance o processo.
Filename: "{app}\nssm.exe"; Parameters: "install {#ServiceName} ""{app}\node.exe"" ""{app}\start-server.mjs"""; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} AppDirectory ""{app}"""; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} DisplayName ""{#AppNomeLongo}"""; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} Description ""Servidor do {#AppNomeLongo}"""; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} Start SERVICE_AUTO_START"; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} AppEnvironmentExtra NODE_OPTIONS=--max-old-space-size=8192 __SG_HEAP_RAISED=1"; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} AppExit Default Restart"; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} AppRestartDelay 5000"; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} AppStdout ""{app}\logs\servico-out.log"""; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} AppStderr ""{app}\logs\servico-err.log"""; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} AppRotateFiles 1"; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "set {#ServiceName} AppRotateBytes 10485760"; Flags: runhidden waituntilterminated
Filename: "{app}\nssm.exe"; Parameters: "start {#ServiceName}"; Flags: runhidden waituntilterminated

; 3. Libera a porta HTTP no firewall do Windows.
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""{#AppNomeLongo}"" dir=in action=allow protocol=TCP localport={code:GetPorta}"; Flags: runhidden waituntilterminated

; 4. Abre o sistema no navegador ao final (opcional).
Filename: "http://localhost:{code:GetPorta}/"; Description: "Abrir o {#AppName} no navegador"; Flags: postinstall shellexec skipifsilent

[UninstallRun]
Filename: "{app}\nssm.exe"; Parameters: "stop {#ServiceName}"; Flags: runhidden waituntilterminated; RunOnceId: "StopSvc"
Filename: "{app}\nssm.exe"; Parameters: "remove {#ServiceName} confirm"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveSvc"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#AppNomeLongo}"""; Flags: runhidden waituntilterminated; RunOnceId: "DelFw"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\logs"
Type: files; Name: "{app}\.env"

[Code]
var
  PaginaSql: TInputQueryWizardPage;
  PaginaApp: TInputQueryWizardPage;
  PaginaSmtp: TInputQueryWizardPage;

procedure InitializeWizard;
begin
  { --- Banco de dados --- }
  PaginaSql := CreateInputQueryPage(wpSelectDir,
    'Banco de Dados', 'Conexao com o Microsoft SQL Server',
    'Informe os dados de conexao. O SQL Server 2016+ deve estar instalado e acessivel.');
  PaginaSql.Add('Servidor (host):', False);
  PaginaSql.Add('Porta:', False);
  PaginaSql.Add('Nome do banco:', False);
  PaginaSql.Add('Usuario:', False);
  PaginaSql.Add('Senha:', True);
  PaginaSql.Values[0] := 'localhost';
  PaginaSql.Values[1] := '1433';
  PaginaSql.Values[2] := 'sgconexos';
  PaginaSql.Values[3] := 'sa';

  { --- Aplicacao --- }
  PaginaApp := CreateInputQueryPage(PaginaSql.ID,
    'Aplicacao', 'Porta de acesso',
    'Porta HTTP em que o sistema sera acessado pelo navegador.');
  PaginaApp.Add('Porta HTTP:', False);
  PaginaApp.Values[0] := '3000';

  { --- SMTP (opcional) --- }
  PaginaSmtp := CreateInputQueryPage(PaginaApp.ID,
    'E-mail (SMTP)', 'Envio de e-mails - opcional',
    'Deixe em branco se o cliente nao for usar envio de e-mail. Pode ser configurado depois na tela de Administracao.');
  PaginaSmtp.Add('Servidor SMTP:', False);
  PaginaSmtp.Add('Porta:', False);
  PaginaSmtp.Add('Usuario:', False);
  PaginaSmtp.Add('Senha:', True);
  PaginaSmtp.Add('E-mail remetente:', False);
end;

function GetPorta(Param: String): String;
begin
  Result := PaginaApp.Values[0];
end;

{ Valida as entradas obrigatorias do banco antes de avancar. }
function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = PaginaSql.ID then begin
    if (PaginaSql.Values[0] = '') or (PaginaSql.Values[2] = '') or
       (PaginaSql.Values[3] = '') or (PaginaSql.Values[4] = '') then begin
      MsgBox('Preencha servidor, banco, usuario e senha do SQL Server.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

{ Escreve o .env com o que foi coletado, ANTES de rodar o db-setup e o servico. }
procedure CurStepChanged(CurStep: TSetupStep);
var
  Env: String;
begin
  if CurStep = ssPostInstall then begin
    Env :=
      '# Gerado pelo instalador do SGConexos' + #13#10 +
      'SQLSERVER_HOST=' + PaginaSql.Values[0] + #13#10 +
      'SQLSERVER_PORT=' + PaginaSql.Values[1] + #13#10 +
      'SQLSERVER_DATABASE=' + PaginaSql.Values[2] + #13#10 +
      'SQLSERVER_USER=' + PaginaSql.Values[3] + #13#10 +
      'SQLSERVER_PASSWORD=' + PaginaSql.Values[4] + #13#10 +
      'SQLSERVER_ENCRYPT=true' + #13#10 +
      'SQLSERVER_TRUST_CERT=true' + #13#10 +
      'PORT=' + PaginaApp.Values[0] + #13#10;
    if PaginaSmtp.Values[0] <> '' then
      Env := Env +
        'SMTP_HOST=' + PaginaSmtp.Values[0] + #13#10 +
        'SMTP_PORT=' + PaginaSmtp.Values[1] + #13#10 +
        'SMTP_USER=' + PaginaSmtp.Values[2] + #13#10 +
        'SMTP_PASS=' + PaginaSmtp.Values[3] + #13#10 +
        'SMTP_FROM=' + PaginaSmtp.Values[4] + #13#10;
    SaveStringToFile(ExpandConstant('{app}\.env'), Env, False);
  end;
end;
