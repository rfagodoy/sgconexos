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
#define AppVersion "1.4.37"
#define AppPublisher "Record"
#define ServiceName "SGConexos"

; Impressao digital (SHA-256) dos binarios do pacote, calculada ao compilar. Na
; atualizacao, a copia de volta (.versao-anterior) so guarda o node.exe, o
; nssm.exe e o node_modules quando os INSTALADOS forem diferentes destes: sao
; ~250 MB que mudam raramente (ver GuardarVersaoAnterior). O node_modules e
; comparado pelo indice que o npm grava nele (.package-lock.json).
#define HashNode GetSHA256OfFile(AddBackslash(SourcePath) + "payload\node.exe")
#define HashNssm GetSHA256OfFile(AddBackslash(SourcePath) + "payload\nssm.exe")
#if FileExists(AddBackslash(SourcePath) + "payload\node_modules\.package-lock.json")
  #define HashModulos GetSHA256OfFile(AddBackslash(SourcePath) + "payload\node_modules\.package-lock.json")
#else
  ; Sem o indice nao ha como comparar: o node_modules e sempre guardado.
  #define HashModulos ""
#endif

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
  { Cópia da versão anterior, para a volta (ver GuardarVersaoAnterior). O
    arquivo-marca é gravado por último: sem ele, a cópia não terminou. }
  PASTA_ROLLBACK = '.versao-anterior';
  MARCA_ROLLBACK = 'copia-completa.txt';
  { Quanto esperar o sistema responder em /health depois de iniciar o serviço. }
  ESPERA_SAUDE_MS = 90000;
  { Códigos de saída do setup quando ele termina, mas o sistema não ficou no ar
    (GetCustomSetupExitCode): é o que um script de atualização consegue checar. }
  SAIDA_BANCO_FALHOU   = 20;
  SAIDA_SERVICO_FALHOU = 21;

{ GetDriveType do Windows: é o que distingue disco local de unidade mapeada.
  Instalar em unidade de rede compila e copia, mas o serviço nunca sobe — ele
  roda como Serviço Local, que não enxerga mapeamento de usuário. }
function GetDriveTypeW(lpRootPathName: String): Cardinal;
  external 'GetDriveTypeW@kernel32.dll stdcall';

function GetTickCount(): Cardinal;
  external 'GetTickCount@kernel32.dll stdcall';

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
  { Caminho do backup .bak feito antes das migrations; '' quando não houve. O
    db-setup informa no log (linha BACKUP_ARQUIVO=) e as mensagens de falha o
    mostram: é o arquivo a restaurar se a versão anterior não servir mais. }
  BackupFeito: String;
  { Pasta com a cópia dos arquivos da versão anterior, para desfazer a troca se
    o banco falhar ou o serviço não subir. '' quando não houve. }
  RollbackPasta: String;
  { Versão dos arquivos guardados em RollbackPasta: a que a volta devolve. }
  RollbackVersao: String;
  { Quem instala aceitou voltar à versão anterior nesta execução. }
  VoltouVersao: Boolean;
  { Por que o sistema não foi dado como "no ar" (SubirServico), para a mensagem. }
  MotivoSaude: String;
  { Cópia restrita do .env anterior, feita ao "instalar do zero". }
  EnvAnteriorCopia: String;
  ModoSilencioso: Boolean;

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
  { O que o teste de conexão concluiu sobre o login do sistema: 0 = não se
    sabe (teste não feito); 1 = o login informado já é o dedicado; 2 = o
    instalador vai criar o dedicado; 3 = não pode criar logins, o sistema vai
    rodar com o próprio login informado (e aí ele FICA no .env). }
  TesteLogin: Integer;

  PagApp: TWizardPage;
  EdPortaApp: TNewEdit;
  RbDireto, RbNginx: TNewRadioButton;
  ChkBackup: TNewCheckBox;

  PagSmtp: TInputQueryWizardPage;

  { Chave de segredos de outra instalação (1.4.36): só na instalação nova. }
  PagChave: TInputQueryWizardPage;

  { --- resultado da instalação --- }
  BancoFalhou, ServicoFalhou: Boolean;

{ ========================================================================== }
{  Utilidades                                                                 }
{ ========================================================================== }

{ Caixa de mensagem que nunca trava o modo silencioso (/SILENT, /VERYSILENT):
  ali nao ha ninguem para responder. O texto vai para o log do setup (/LOG) e
  vale a resposta `Padrao`. Fora do modo silencioso e um MsgBox comum.
  Toda mensagem do instalador passa por aqui. }
function Caixa(const Txt: String; Tipo: TMsgBoxType; Botoes, Padrao: Integer): Integer;
begin
  if ModoSilencioso then begin
    Log('Mensagem (modo silencioso, resposta padrao ' + IntToStr(Padrao) + '): ' + Txt);
    Result := Padrao;
  end else
    Result := MsgBox(Txt, Tipo, Botoes);
end;

{ --------------------------------------------------------------------------
  Texto em UTF-8.

  O Node lê o `.env` como UTF-8 (start-server.mjs, db-setup.mjs), e o
  SaveStringToFile do Inno grava em ANSI: até a 1.4.32, uma pasta de instalação
  com acento saía errada em SG_PASTA_TEMP e uma senha com acento não chegava
  inteira ao db-setup. Agora tudo o que o instalador grava para o Node ler sai
  em UTF-8 sem BOM, e a leitura aceita os dois: a linha que é UTF-8 válido é
  lida como UTF-8; a que não é (arquivo antigo, em ANSI), como ANSI.
  -------------------------------------------------------------------------- }
function GravarTextoUtf8(const Arq, Texto: String): Boolean;
begin
  Result := SaveStringToFile(Arq, Utf8Encode(Texto), False);
end;

{ Os bytes Ini..Fim de `Bruto` como texto. `Fora` passa a True quando a linha
  não era UTF-8 válido (foi lida como ANSI). }
function LinhaDeBytes(const Bruto: AnsiString; Ini, Fim: Integer; var Fora: Boolean): String;
var
  Parte: AnsiString;
  U: String;
begin
  if (Fim >= Ini) and (Ord(Bruto[Fim]) = 13) then Fim := Fim - 1;
  Parte := Copy(Bruto, Ini, Fim - Ini + 1);
  U := UTF8Decode(Parte);
  if Utf8Encode(U) = Parte then
    Result := U
  else begin
    Result := Parte;
    Fora := True;
  end;
end;

{ Lê um arquivo de texto linha a linha (CRLF ou LF). `ForaDoPadrao` volta True
  quando o arquivo tinha BOM ou alguma linha que não era UTF-8: regravá-lo com
  GravarTextoUtf8 o deixa como o Node espera. }
function LerLinhasTextoEx(const Arq: String; var Linhas: TArrayOfString;
  var ForaDoPadrao: Boolean): Boolean;
var
  Bruto: AnsiString;
  Total, Comeco, Ini, i, n, Quantas: Integer;
begin
  SetArrayLength(Linhas, 0);
  ForaDoPadrao := False;
  Result := LoadStringFromFile(Arq, Bruto);
  if not Result then exit;
  Total := Length(Bruto);
  Comeco := 1;
  if Total >= 3 then
    if (Ord(Bruto[1]) = $EF) and (Ord(Bruto[2]) = $BB) and (Ord(Bruto[3]) = $BF) then begin
      Comeco := 4;
      ForaDoPadrao := True;
    end;
  { Uma linha por LF, mais o resto sem LF no fim, se houver. }
  Quantas := 0;
  for i := Comeco to Total do
    if Ord(Bruto[i]) = 10 then Quantas := Quantas + 1;
  if Total >= Comeco then
    if Ord(Bruto[Total]) <> 10 then Quantas := Quantas + 1;
  SetArrayLength(Linhas, Quantas);
  n := 0;
  Ini := Comeco;
  for i := Comeco to Total do
    if Ord(Bruto[i]) = 10 then begin
      Linhas[n] := LinhaDeBytes(Bruto, Ini, i - 1, ForaDoPadrao);
      n := n + 1;
      Ini := i + 1;
    end;
  if Ini <= Total then
    Linhas[n] := LinhaDeBytes(Bruto, Ini, Total, ForaDoPadrao);
end;

function LerLinhasTexto(const Arq: String; var Linhas: TArrayOfString): Boolean;
var
  Fora: Boolean;
begin
  Result := LerLinhasTextoEx(Arq, Linhas, Fora);
end;

{ Valor de uma chave em linhas CHAVE=VALOR (o formato do `.env`); '' se não
  existir. Vale a PRIMEIRA ocorrência, como nos .mjs. `Achou` diz se a chave
  está lá, mesmo vazia. }
function ValorEmLinhas(const Linhas: TArrayOfString; const Chave: String; var Achou: Boolean): String;
var
  i, p: Integer;
  L: String;
begin
  Result := '';
  Achou := False;
  for i := 0 to GetArrayLength(Linhas) - 1 do begin
    L := Trim(Linhas[i]);
    if (L = '') or (Copy(L, 1, 1) = '#') then continue;
    p := Pos('=', L);
    if p = 0 then continue;
    if CompareText(Trim(Copy(L, 1, p - 1)), Chave) = 0 then begin
      Achou := True;
      Result := Trim(Copy(L, p + 1, MaxInt));
      { Mesma leitura dos .mjs: aspas em volta do valor não fazem parte dele. }
      if (Length(Result) >= 2) and (Copy(Result, 1, 1) = '"') and
         (Copy(Result, Length(Result), 1) = '"') then
        Result := Copy(Result, 2, Length(Result) - 2);
      exit;
    end;
  end;
end;

{ --------------------------------------------------------------------------
  Validação do que é digitado no assistente.

  Os valores vão para comandos T-SQL (nome do banco, do login), para a linha
  de comando do cmd e do PowerShell e para o `.env`. Uma aspa, um "%" ou um
  ";" no meio quebra o comando longe daqui, com uma mensagem que não aponta a
  causa. Quem digita é administrador: é quebra, não invasão — mas recusar na
  tela, dizendo o que não pode, poupa a instalação pela metade.
  -------------------------------------------------------------------------- }

{ Só letras sem acento, números e os caracteres de `Extras`? }
function SoTem(const S, Extras: String): Boolean;
var
  i: Integer;
  c: Char;
begin
  Result := (S <> '');
  for i := 1 to Length(S) do begin
    c := S[i];
    if not (((c >= 'A') and (c <= 'Z')) or ((c >= 'a') and (c <= 'z')) or
            ((c >= '0') and (c <= '9')) or (Pos(c, Extras) > 0)) then begin
      Result := False;
      exit;
    end;
  end;
end;

{ Tem caractere de controle ou algum dos `Proibidos`? }
function TemProibido(const S, Proibidos: String): Boolean;
var
  i: Integer;
begin
  Result := False;
  for i := 1 to Length(S) do
    if (Ord(S[i]) < 32) or (Pos(S[i], Proibidos) > 0) then begin
      Result := True;
      exit;
    end;
end;

{ Porta TCP: só dígitos, de 1 a 65535. (StrToIntDef sozinho aceitaria "$1F"
  e "+80", que depois iriam assim para o .env e para o netsh.) }
function PortaValida(const S: String): Boolean;
var
  n: Integer;
begin
  Result := False;
  if (Length(S) < 1) or (Length(S) > 5) or (not SoTem(S, '')) then exit;
  if TemProibido(S, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz') then exit;
  n := StrToIntDef(S, 0);
  Result := (n >= 1) and (n <= 65535);
end;

{ Chave de segredos (1.4.36): exatamente 64 caracteres hexadecimais, a mesma
  regra de src/lib/segredos.ts. Uma chave fora disso o sistema ignora, e os
  segredos gravados pela outra máquina não abririam. }
function ChaveSegredosValida(const S: String): Boolean;
begin
  Result := (Length(S) = 64) and SoTem(S, '') and
            (not TemProibido(S, 'GHIJKLMNOPQRSTUVWXYZghijklmnopqrstuvwxyz'));
end;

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
  EnvLido := LerLinhasTexto(AddBackslash(AntPasta) + '.env', EnvAnterior);
end;

{ Valor de uma chave do `.env` lido, ou '' se não existir. }
function EnvValor(const Chave: String): String;
var
  Achou: Boolean;
begin
  Result := ValorEmLinhas(EnvAnterior, Chave, Achou);
end;

function EnvTemChave(const Chave: String): Boolean;
begin
  ValorEmLinhas(EnvAnterior, Chave, Result);
end;

{ O `.env` encontrado não tem o login do banco: é a instalação que parou na
  configuração do banco (o login de instalação nunca é gravado antes de o
  banco ficar pronto). "Atualizar" termina essa instalação: o assistente pede
  o login de instalação de novo, só essa tela. }
function FaltaLoginNoEnv(): Boolean;
begin
  Result := EhAtualizar and EnvLido and
            ((EnvValor('SQLSERVER_USER') = '') or (EnvValor('SQLSERVER_PASSWORD') = ''));
end;

{ "Instalar do zero" sobre uma instalação que já tem a chave dos segredos: ela
  é mantida (ver MontarEnv), e a tela da chave de outra instalação não aparece. }
function MantemChaveAnterior(): Boolean;
begin
  Result := AntAchou and EnvLido and (EnvValor('SG_CHAVE_SEGREDOS') <> '');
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
  Achou: Boolean;
begin
  Result := '';
  if not FileExists(Arquivo) then exit;
  if not LerLinhasTexto(Arquivo, Linhas) then exit;
  Result := ValorEmLinhas(Linhas, Chave, Achou);
end;

function ServicoExiste(const Nome: String): Boolean;
begin
  Result := RegKeyExists(HKEY_LOCAL_MACHINE, 'SYSTEM\CurrentControlSet\Services\' + Nome);
end;

{ O serviço está neste estado? `Estado` é a palavra que o `sc query` mostra, e
  que não é traduzida: RUNNING, STOPPED, STOP_PENDING... }
function ServicoNoEstado(const Nome, Estado: String): Boolean;
var
  Code: Integer;
begin
  Result := False;
  if not ServicoExiste(Nome) then exit;
  { findstr devolve 0 quando acha a palavra na saída do sc query. }
  if Exec(ExpandConstant('{cmd}'), '/c sc query "' + Nome + '" | findstr /i "' + Estado + '" >nul',
          '', SW_HIDE, ewWaitUntilTerminated, Code) then
    Result := (Code = 0);
end;

function ServicoRodando(const Nome: String): Boolean;
begin
  Result := ServicoNoEstado(Nome, 'RUNNING');
end;

{ A chave do serviço ainda está no registro, mas o Windows já não o conhece
  (1060): foi removido e a chave só espera alguém fechar o console de Serviços. }
function ServicoSumiu(const Nome: String): Boolean;
var
  Code: Integer;
begin
  Result := Exec(ExpandConstant('{sys}\sc.exe'), 'query "' + Nome + '"', '', SW_HIDE,
                 ewWaitUntilTerminated, Code) and (Code = 1060);
end;

{ Para o serviço e ESPERA ele parar POR COMPLETO: o estado tem de chegar a
  STOPPED. Até a 1.4.32 bastava deixar de estar RUNNING, e isso inclui o
  STOP_PENDING — o node.exe ainda em uso, com a troca de arquivos já começando
  por cima dele. Espera até 60 s; passou disso, devolve False e quem chamou
  interrompe a instalação antes de trocar qualquer arquivo. }
function PararServico(const Nome: String): Boolean;
var
  Code, i: Integer;
begin
  Result := True;
  if not ServicoExiste(Nome) then exit;
  if ServicoNoEstado(Nome, 'STOPPED') or ServicoSumiu(Nome) then exit;
  Exec(ExpandConstant('{sys}\sc.exe'), 'stop "' + Nome + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  for i := 1 to 120 do begin
    if ServicoNoEstado(Nome, 'STOPPED') then exit;
    Sleep(500);
  end;
  Result := ServicoNoEstado(Nome, 'STOPPED');
end;

{ Inicia de novo um serviço que o instalador mandou parar e não vai mais
  atualizar. Ele pode ainda estar terminando de parar (STOP_PENDING), e aí o
  Windows recusa o início: insiste por até 40 s. True quando voltou a RUNNING. }
function IniciarDeNovo(const Nome: String): Boolean;
var
  Code, i: Integer;
begin
  Result := False;
  for i := 1 to 20 do begin
    if ServicoNoEstado(Nome, 'RUNNING') then begin
      Result := True;
      exit;
    end;
    if not ServicoNoEstado(Nome, 'START_PENDING') then
      Exec(ExpandConstant('{sys}\sc.exe'), 'start "' + Nome + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Sleep(2000);
  end;
  Result := ServicoNoEstado(Nome, 'RUNNING');
  if not Result then Log('Servico: nao voltou a iniciar (ultimo codigo do sc start: ' + IntToStr(Code) + ').');
end;

{ --------------------------------------------------------------------------
  "No ar" é o sistema RESPONDER, não o estado do serviço no Windows.

  O NSSM reinicia o Node quando ele cai, então o serviço consta como "em
  execução" mesmo com o Node morrendo em laço (porta ocupada, .env incompleto,
  arquivo faltando). Até a 1.4.32 o instalador olhava só o estado, declarava
  sucesso e apagava a cópia de volta. Agora pergunta ao próprio sistema, no
  endereço de verificação (/health), como faz o configurar-iis.ps1.
  -------------------------------------------------------------------------- }

{ Endereço de verificação, pelo `.env` de uma pasta: porta em PORT (3000 se
  faltar) e, se o sistema escuta num endereço só (HOST), é nele. }
function UrlSaudeDe(const Pasta: String): String;
var
  Env, H, P: String;
begin
  Env := AddBackslash(Pasta) + '.env';
  H := LerEnv(Env, 'HOST');
  P := LerEnv(Env, 'PORT');
  if not PortaValida(P) then P := '3000';
  { Vazio = todas as interfaces. "localhost" fica como está: o Node pode ter
    resolvido para ::1, e o WinHTTP tenta os dois endereços. }
  if (H = '') or (H = '0.0.0.0') or (H = '::') or (not SoTem(H, '.-_:')) then
    H := '127.0.0.1';
  if Pos(':', H) > 0 then H := '[' + H + ']';
  Result := 'http://' + H + ':' + P + '/health';
end;

{ O valor de "version" no JSON que o /health devolve; '' se não vier. }
function VersaoDoJson(const Corpo: String): String;
var
  p: Integer;
  S: String;
begin
  Result := '';
  p := Pos('"version"', Corpo);
  if p = 0 then exit;
  S := Copy(Corpo, p + Length('"version"'), MaxInt);
  p := Pos(':', S);
  if p = 0 then exit;
  S := Trim(Copy(S, p + 1, MaxInt));
  if Copy(S, 1, 1) <> '"' then exit;
  S := Copy(S, 2, MaxInt);
  p := Pos('"', S);
  if p = 0 then exit;
  Result := Copy(S, 1, p - 1);
end;

{ Uma consulta ao endereço de verificação: respondeu 200? Sem proxy (é a
  própria máquina) e com tempo-limite curto. `Versao` volta com a versão que o
  sistema informou — ele só a informa a quem chama da própria máquina. }
function ConsultarSaude(const Url: String; var Versao: String): Boolean;
var
  Req: Variant;
begin
  Result := False;
  Versao := '';
  try
    Req := CreateOleObject('WinHttp.WinHttpRequest.5.1');
    Req.SetProxy(1);
    Req.SetTimeouts(2000, 2000, 2000, 4000);
    Req.Open('GET', Url, False);
    Req.Send('');
    Result := (Req.Status = 200);
    if Result then Versao := VersaoDoJson(Req.ResponseText);
  except
    Result := False;
  end;
end;

function SistemaResponde(const Url: String): Boolean;
var
  Versao: String;
begin
  Result := ConsultarSaude(Url, Versao);
end;

{ Quem respondeu é a versão ESPERADA (a do package.json que está na pasta)?
  Só o "200" não basta: um node.exe órfão da versão ANTERIOR, que tenha
  sobrevivido à parada do serviço e continue ouvindo na porta, também responde
  — e a atualização seria dada por boa, com a cópia de volta apagada, enquanto
  o processo novo morre em laço sem conseguir a porta.

  O sistema informa a versão a quem chama por 127.0.0.1/::1. Chamado por outro
  endereço (HOST do .env com um IP da rede) ele a omite: aí, sem ter como
  conferir, vale o 200. `Motivo` explica a recusa. }
function SaudeServe(const Url, Esperada: String; var Motivo: String): Boolean;
var
  Versao: String;
  Local: Boolean;
begin
  Result := False;
  if not ConsultarSaude(Url, Versao) then begin
    Motivo := 'o sistema não respondeu em ' + Url;
    exit;
  end;
  Local := (Pos('//127.0.0.1:', Url) > 0) or (Pos('//localhost:', Lowercase(Url)) > 0) or
           (Pos('//[::1]:', Url) > 0);
  if Esperada = '' then
    Result := True
  else if Versao <> '' then begin
    Result := (CompareText(Versao, Esperada) = 0);
    if not Result then
      Motivo := 'quem respondeu em ' + Url + ' foi a versão ' + Versao + ', e não a ' + Esperada +
                ': um processo antigo do sistema (node.exe) continua ouvindo na porta'
  end else begin
    Result := not Local;
    if not Result then
      Motivo := 'a resposta em ' + Url + ' não informou a versão do sistema';
  end;
end;

function VersaoDaPasta(const Pasta: String): String; forward;

{ Inicia o serviço e espera o sistema responder. Devolve True só quando o
  endereço de verificação respondeu DUAS vezes, com 3 s entre elas e com a
  versão que está na pasta: um Node que sobe, atende e cai em seguida não
  conta, e um processo antigo que ficou ouvindo também não. O motivo da falha
  fica em MotivoSaude, para a mensagem. }
function SubirServico(): Boolean;
var
  Code, i: Integer;
  Url, Esperada: String;
  Inicio: Cardinal;
begin
  Result := False;
  MotivoSaude := '';
  Exec(ExpandConstant('{app}\nssm.exe'), 'start ' + SERVICO, '', SW_HIDE, ewWaitUntilTerminated, Code);
  for i := 1 to 40 do begin
    if ServicoRodando(SERVICO) then break;
    Sleep(500);
  end;
  if not ServicoRodando(SERVICO) then begin
    MotivoSaude := 'o serviço "' + SERVICO + '" não entrou em execução';
    Log('Servico: nao entrou em execucao (nssm start devolveu ' + IntToStr(Code) + ').');
    exit;
  end;
  Url := UrlSaudeDe(ExpandConstant('{app}'));
  Esperada := VersaoDaPasta(ExpandConstant('{app}'));
  WizardForm.StatusLabel.Caption := 'Aguardando o sistema responder em ' + Url + '...';
  WizardForm.StatusLabel.Update;
  Inicio := GetTickCount;
  for i := 1 to 180 do begin
    if SaudeServe(Url, Esperada, MotivoSaude) then begin
      Sleep(3000);
      if SaudeServe(Url, Esperada, MotivoSaude) then begin
        Log('Servico: o sistema respondeu em ' + Url + ' (versao ' + Esperada + ')');
        MotivoSaude := '';
        Result := True;
        exit;
      end;
    end;
    if ServicoNoEstado(SERVICO, 'STOPPED') then break;
    if GetTickCount - Inicio > ESPERA_SAUDE_MS then break;
    Sleep(1000);
  end;
  Log('Servico: em execucao no Windows, mas ' + MotivoSaude);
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
  TesteLogin := 0;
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
  if CompareText(Trim(PagLogin.Values[0]), LoginApp) = 0 then begin
    TesteLogin := 1;
    Aviso := Aviso + '    • O login informado já é o login próprio do sistema ("' + LoginApp +
             '"): é com ele que o sistema vai rodar.' + #13#10;
  end
  else if Escalar(Conn,
    'select cast(isnull(HAS_PERMS_BY_NAME(null, null, ''ALTER ANY LOGIN''), 0) as varchar(2))', v) and (v = '1') then begin
    TesteLogin := 2;
    Aviso := Aviso + '    • O instalador vai criar o login "' + LoginApp + '", com acesso só ao banco "' +
             Banco + '", e o sistema vai rodar com ele. O login "' + Trim(PagLogin.Values[0]) +
             '" é usado apenas durante a instalação e não fica gravado nesta máquina.' + #13#10;
    { O login já existe: a instalação troca a senha dele. Avisa já aqui; a
      confirmação, com Sim e Não, vem na hora, antes de a senha ser trocada.
      (O nome do banco já foi validado na tela anterior: não tem aspas.) }
    if Escalar(Conn, 'select cast(case when suser_id(N''' + LoginApp +
                     ''') is null then 0 else 1 end as varchar(2))', v) and (v = '1') then
      Aviso := Aviso + '    • ATENÇÃO: o login "' + LoginApp + '" JÁ EXISTE neste SQL Server. Para usá-lo, ' +
               'o instalador troca a senha dele — e outro servidor de aplicação que use este ' +
               'mesmo login perde a conexão com o banco. O instalador vai pedir a sua confirmação ' +
               'antes de trocar. Para manter a senha atual, volte duas telas e informe o próprio "' +
               LoginApp + '" e a senha dele como login de instalação.' + #13#10;
  end
  else begin
    TesteLogin := 3;
    Aviso := Aviso + '    • ATENÇÃO: o login "' + Trim(PagLogin.Values[0]) + '" não pode criar logins ' +
             'no SQL Server, então o sistema vai rodar com ELE MESMO, e ele fica gravado no arquivo ' +
             'de configuração (.env). Ele não deve ser sysadmin: ' +
             'o sistema só precisa de db_owner no banco "' + Banco + '". O ideal é o administrador do ' +
             'SQL Server criar o login "' + LoginApp + '" (manual de instalação, Anexo A) e você ' +
             'informá-lo aqui.' + #13#10;
  end;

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
  consegue checar. A excecao e a MESMA versao com uma atualizacao que nao
  terminou (a copia de volta ainda esta la): rodar de novo e o jeito de
  termina-la.

  Nenhuma caixa de mensagem trava o modo silencioso (ver `Caixa`): o texto vai
  para o log (/LOG) e vale a resposta padrao. Quando o setup chega ao fim mas o
  sistema nao ficou no ar, o codigo de saida diz (GetCustomSetupExitCode).
  -------------------------------------------------------------------------- }

{ Ha uma atualizacao que nao terminou nesta pasta? A copia de volta so e
  apagada quando a atualizacao da certo. }
function AtualizacaoPendente(const Pasta: String): Boolean;
begin
  Result := (Pasta <> '') and
            FileExists(AddBackslash(Pasta) + PASTA_ROLLBACK + '\' + MARCA_ROLLBACK);
end;

{ O `.env` encontrado serve para atualizar? '' quando serve; senao, o motivo.
  Vale para o modo silencioso e para o assistente. }
function MotivoEnvNaoServe(): String;
begin
  Result := '';
  if not EnvLido then
    Result := 'o arquivo de configuração (.env) não foi encontrado ou não pôde ser lido'
  else if EnvValor('SQLSERVER_DATABASE') = '' then
    Result := 'o arquivo de configuração (.env) não tem o nome do banco (SQLSERVER_DATABASE)';
end;

function InitializeSetup(): Boolean;
var
  Cmp: Integer;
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
  if MotivoEnvNaoServe <> '' then begin
    Log('Modo silencioso: ' + MotivoEnvNaoServe + ' em ' + AntPasta + ' — abortando.');
    Result := False;
    exit;
  end;
  if (EnvValor('SQLSERVER_USER') = '') or (EnvValor('SQLSERVER_PASSWORD') = '') then begin
    Log('Modo silencioso: o .env de ' + AntPasta + ' nao tem o login do banco (a instalacao ' +
        'anterior nao terminou de configurar o banco). Execute o instalador pelo assistente: ' +
        'ele pede o login de instalacao. Abortando.');
    Result := False;
    exit;
  end;
  if AntVersao <> '' then begin
    Cmp := CompararVersao('{#AppVersion}', AntVersao);
    if (Cmp < 0) or ((Cmp = 0) and not AtualizacaoPendente(AntPasta)) then begin
      Log('Modo silencioso: versao instalada (' + AntVersao + ') e igual ou mais nova que ' +
          'a deste pacote ({#AppVersion}) — abortando.');
      Result := False;
      exit;
    end;
    if Cmp = 0 then
      Log('Modo silencioso: a versao {#AppVersion} ja esta na pasta, mas a atualizacao nao ' +
          'terminou (copia de volta presente) — continuando para termina-la.');
  end;
  Log('Modo silencioso: atualizando de ' + AntVersao + ' para {#AppVersion} em ' + AntPasta);
end;

{ Codigo de saida quando o setup chegou ao fim, mas o sistema nao ficou no ar.
  O Inno so chama esta funcao quando sairia com 0. }
function GetCustomSetupExitCode(): Integer;
begin
  Result := 0;
  if BancoFalhou then
    Result := SAIDA_BANCO_FALHOU
  else if ServicoFalhou then
    Result := SAIDA_SERVICO_FALHOU;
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
    'do sistema, com acesso apenas ao banco dele, e é com esse que o sistema roda. (Se este ' +
    'login não puder criar logins, o teste de conexão avisa: aí o sistema roda com ele.)');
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

  { --- Chave de segredos de outra instalação (1.4.36) --------------------
    Duas máquinas atrás de um balanceador usam o MESMO banco. O segredo do SSO
    e a senha do e-mail ficam no banco cifrados com SG_CHAVE_SEGREDOS, que
    está no .env de cada máquina: com uma chave gerada em cada uma, o que uma
    grava a outra não abre (PRD, 03/12/2026). Na segunda máquina, cola-se aqui
    a chave da primeira. Em branco, o db-setup gera uma, como sempre. }
  PagChave := CreateInputQueryPage(PagSmtp.ID,
    'Chave de segredos', 'Segundo servidor com o mesmo banco — opcional',
    'Só para um SEGUNDO servidor do sistema que vai usar o mesmo banco de uma instalação ' +
    'que já existe (dois servidores atrás de um balanceador): copie a linha SG_CHAVE_SEGREDOS ' +
    'do arquivo .env do primeiro servidor e cole aqui só o valor, os 64 caracteres depois do "=". ' +
    'Numa instalação única, deixe em branco: a chave é gerada.');
  PagChave.Add('Chave de segredos de outra instalação (deixe em branco para gerar):', True);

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
  { Chave de outra instalação (1.4.36): só na instalação nova, e não quando a
    chave da instalação anterior é mantida. }
  if PageID = PagChave.ID then begin
    Result := EhAtualizar or MantemChaveAnterior;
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
    máquina e o serviço apontando para a antiga.

    A exceção é o `.env` SEM o login do banco: a instalação anterior parou na
    configuração do banco, e o login de instalação nunca é gravado antes de o
    banco ficar pronto. Aí a tela do login de instalação aparece — só ela — e
    esta execução termina a instalação. }
  if EhAtualizar then begin
    if (PageID = wpSelectDir) or
       (PageID = PagLocal.ID) or
       (PageID = PagServidor.ID) or
       ((PageID = PagLogin.ID) and not FaltaLoginNoEnv) or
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
  else if CurPageID = PagLogin.ID then begin
    if FaltaLoginNoEnv then
      PagLogin.Description := 'A instalação anterior não terminou de configurar o banco: ' +
                              'informe de novo o login de instalação'
    else
      PagLogin.Description := 'Login para a instalação';
  end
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
      TesteLogin := 0;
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
  { O caminho vai para linhas de comando do cmd (db-setup, backup agendado):
    ali um "%" pode ser lido como variável de ambiente e mudar o caminho. }
  if TemProibido(Dir, '%') then begin
    Result := 'O caminho da pasta não pode conter o caractere "%".';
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
  Cmp: Integer;
begin
  Result := True;

  if CurPageID = PagAnterior.ID then begin
    { Atualizar = mesma pasta da instalação encontrada. }
    if EhAtualizar then begin
      if AntPasta = '' then begin
        Caixa('O serviço "SGConexos" existe, mas a pasta da instalação não foi ' +
              'localizada, então não há o que atualizar.' + #13#10 + #13#10 +
              'Escolha "Remover a instalação anterior e instalar do zero".', mbError, MB_OK, IDOK);
        Result := False;
        exit;
      end;

      { Sem o `.env` não há o que atualizar: é dele que saem o servidor, o banco
        e a porta. O modo silencioso já recusava; pelo assistente a atualização
        seguia e só falhava no banco, com os arquivos já trocados. }
      if MotivoEnvNaoServe <> '' then begin
        Caixa('Não é possível atualizar esta instalação: ' + MotivoEnvNaoServe + '.' + #13#10 + #13#10 +
              'Pasta: ' + AntPasta + #13#10 + #13#10 +
              'A atualização tira dele o servidor, o banco e a porta do sistema. Restaure o ' +
              'arquivo (ou confira, como Administrador, se ele pode ser lido) e execute o ' +
              'instalador de novo. Se o arquivo se perdeu, escolha "Remover a instalação ' +
              'anterior e instalar do zero" e informe os dados do banco de novo: os dados ' +
              'continuam no SQL Server.', mbError, MB_OK, IDOK);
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
          if Caixa('Este instalador é da versão {#AppVersion}, e a versão instalada é a ' +
                    AntVersao + ' — mais NOVA.' + #13#10 + #13#10 +
                    'Os arquivos do sistema voltariam para a versão {#AppVersion}, mas as ' +
                    'atualizações já aplicadas no banco de dados NÃO têm volta. O sistema ' +
                    'ficaria com o programa antigo sobre um banco novo, e passaria a falhar ' +
                    'de formas difíceis de diagnosticar.' + #13#10 + #13#10 +
                    'O recomendado é cancelar e usar o instalador da versão ' + AntVersao +
                    ' ou mais nova.' + #13#10 + #13#10 +
                    'Continuar mesmo assim?', mbError, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDNO then begin
            Result := False;
            exit;
          end;
        end

        else if Cmp = 0 then begin
          if Caixa('A versão {#AppVersion} já está instalada.' + #13#10 + #13#10 +
                    'Prosseguir vai reinstalar os arquivos do sistema por cima dos atuais — ' +
                    'útil para reparar uma instalação com arquivo corrompido, ou para terminar ' +
                    'uma atualização que parou no banco de dados. A configuração e os dados ' +
                    'são mantidos.' + #13#10 + #13#10 +
                    'Deseja continuar?', mbConfirmation, MB_YESNO, IDYES) = IDNO then begin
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
      Caixa(Erro, mbError, MB_OK, IDOK);
      Result := False;
    end;
  end

  { --- O que é digitado é conferido aqui, tela a tela (SoTem, TemProibido,
        PortaValida): o que passar vai para comandos T-SQL, para linhas de
        comando e para o .env. --- }
  else if CurPageID = PagServidor.ID then begin
    Erro := '';
    if Trim(EdHost.Text) = '' then
      Erro := 'Informe o nome ou o endereço IP do servidor do banco.'
    else if Pos('\', Trim(EdHost.Text)) > 0 then
      Erro := 'Informe só o servidor neste campo. A instância nomeada (o que vem depois da ' +
              'barra em SERVIDOR\INSTÂNCIA) vai em "Instância nomeada", logo abaixo.'
    else if not SoTem(Trim(EdHost.Text), '.-_:') then
      Erro := 'O servidor deve ser um nome de rede ou um endereço IP: só letras sem acento, ' +
              'números, ponto, hífen e sublinhado. Não use aspas, espaços, ";" nem "%".'
    else if RbInstPadrao.Checked then begin
      if not PortaValida(Trim(EdPorta.Text)) then
        Erro := 'Informe a porta do SQL Server só com números, de 1 a 65535 (o padrão é 1433).';
    end else if Trim(EdInstancia.Text) = '' then
      Erro := 'Informe o nome da instância (por exemplo, SQLEXPRESS).'
    else if (not SoTem(Trim(EdInstancia.Text), '_$#')) or (Length(Trim(EdInstancia.Text)) > 16) then
      Erro := 'O nome da instância só pode ter letras sem acento, números, "_", "$" e "#", ' +
              'com até 16 caracteres (por exemplo, SQLEXPRESS). Não repita o nome do servidor aqui.';
    if Erro <> '' then begin
      Caixa(Erro, mbError, MB_OK, IDOK);
      Result := False;
    end;
  end

  else if CurPageID = PagLogin.ID then begin
    Erro := '';
    if (Trim(PagLogin.Values[0]) = '') or (PagLogin.Values[1] = '') then
      Erro := 'Informe o usuário e a senha do SQL Server.'
    else if Pos('\', PagLogin.Values[0]) > 0 then
      Erro := 'Informe um login SQL Server (por exemplo, sa), e não uma conta do Windows ' +
              '(DOMÍNIO\usuário): autenticação do Windows não é usada por esta versão.'
    else if TemProibido(Trim(PagLogin.Values[0]), '''"`;%[]=&|<>^') or
            (Length(Trim(PagLogin.Values[0])) > 128) then
      Erro := 'O nome do usuário não pode conter aspas, "%", ";" nem os caracteres ' +
              '[ ] = & | < > ^ (e tem no máximo 128 caracteres).' + #13#10 + #13#10 +
              'A senha pode ter qualquer caractere.';
    if Erro <> '' then begin
      Caixa(Erro, mbError, MB_OK, IDOK);
      Result := False;
    end;
  end

  else if CurPageID = PagBanco.ID then begin
    Erro := '';
    if Trim(EdBanco.Text) = '' then
      Erro := 'Informe o nome do banco de dados.'
    else if TemProibido(Trim(EdBanco.Text), '''"`;%[]=&|<>^\/:*?,!()') then
      Erro := 'O nome do banco não pode conter aspas, "%", ";" nem os caracteres ' +
              '[ ] = & | < > ^ \ / : * ? , ! ( ).' + #13#10 + #13#10 +
              'Ele entra nos comandos do SQL Server, na linha de comando da instalação e no nome ' +
              'do arquivo de backup. Use letras, números, "_" e "-" — por exemplo, sgconexos.'
    else if Length(Trim(EdBanco.Text)) > 100 then
      Erro := 'O nome do banco pode ter no máximo 100 caracteres.';
    if Erro <> '' then begin
      Caixa(Erro, mbError, MB_OK, IDOK);
      Result := False;
    end;
  end

  else if CurPageID = PagTeste.ID then begin
    if not (TesteOk or ChkIgnorarTeste.Checked) then begin
      Caixa('Clique em "Testar conexão" antes de continuar.', mbInformation, MB_OK, IDOK);
      Result := False;
    end;
  end

  else if CurPageID = PagApp.ID then begin
    if not PortaValida(Trim(EdPortaApp.Text)) then begin
      Caixa('Informe a porta HTTP do sistema só com números, de 1 a 65535 (o padrão é 3000).',
            mbError, MB_OK, IDOK);
      Result := False;
    end;
  end

  else if CurPageID = PagSmtp.ID then begin
    { Vão para o .env, uma chave por linha. A porta, quando informada, tem de
      ser número. }
    if (Trim(PagSmtp.Values[0]) <> '') and (Trim(PagSmtp.Values[1]) <> '') and
       (not PortaValida(Trim(PagSmtp.Values[1]))) then begin
      Caixa('Informe a porta do servidor de e-mail só com números (por exemplo, 587).',
            mbError, MB_OK, IDOK);
      Result := False;
    end;
  end

  else if CurPageID = PagChave.ID then begin
    { (1.4.36) Em branco, a chave é gerada; preenchida, tem de ser a chave
      inteira: uma chave errada só apareceria depois, nos segredos que não
      abrem. }
    if (Trim(PagChave.Values[0]) <> '') and
       (not ChaveSegredosValida(Trim(PagChave.Values[0]))) then begin
      Caixa('A chave de segredos tem exatamente 64 caracteres, só números e letras de A a F. ' +
            'Copie o valor de SG_CHAVE_SEGREDOS do .env do outro servidor (o que vem depois ' +
            'do "="), ou deixe o campo em branco para gerar uma chave nova.',
            mbError, MB_OK, IDOK);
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
      if EnvLido then begin
        S := S + Space + 'o .env anterior fica guardado na pasta do sistema (.env.anterior-<data>), ' +
             'só para Administradores' + NewLine;
        if EnvValor('SG_CHAVE_SEGREDOS') <> '' then
          S := S + Space + 'a chave dos segredos (SSO e e-mail gravados no banco) é mantida' + NewLine;
      end;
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
    if FaltaLoginNoEnv then begin
      S := S + Space + 'termina a instalação que parou no banco de dados' + NewLine;
      S := S + Space + 'login de instalação: ' + Trim(PagLogin.Values[0]) +
           ' (usado só agora; o sistema roda com o login próprio "' + LoginApp + '")' + NewLine;
    end;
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
  { O que acontece com o login digitado depende do que o teste de conexão
    encontrou (TesteLogin): a linha só promete "não fica gravado" quando é
    verdade. }
  if TesteLogin = 1 then
    S := S + Space + 'login do sistema: ' + LoginApp + ' (o próprio login informado; fica no .env)' + NewLine
  else if TesteLogin = 3 then begin
    S := S + Space + 'login de instalação: ' + Trim(PagLogin.Values[0]) + NewLine;
    S := S + Space + 'ATENÇÃO: ele não pode criar logins, então o sistema vai rodar com ele' + NewLine;
    S := S + Space + 'e ele FICA gravado no arquivo de configuração (.env)' + NewLine;
  end else begin
    if TesteLogin = 2 then
      S := S + Space + 'login de instalação: ' + Trim(PagLogin.Values[0]) + ' (não fica gravado)' + NewLine
    else
      S := S + Space + 'login de instalação: ' + Trim(PagLogin.Values[0]) +
           ' (não fica gravado se o login do sistema puder ser criado)' + NewLine;
    S := S + Space + 'login do sistema: ' + LoginApp + ' (criado pelo instalador, acesso só a este banco)' + NewLine;
  end;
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

  { (1.4.36) A chave mantida da instalação anterior já aparece no bloco de cima. }
  if not MantemChaveAnterior then begin
    S := S + NewLine + 'Chave de segredos (SSO e e-mail):' + NewLine;
    if Trim(PagChave.Values[0]) <> '' then
      S := S + Space + 'copiada de outra instalação com o mesmo banco' + NewLine
    else
      S := S + Space + 'gerada nesta instalação' + NewLine;
  end;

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

{ Restringe um arquivo de segredos. `ComServico` dá leitura ao Serviço Local
  (o .env); sem ele, só Administradores e SYSTEM (o arquivo temporário com o
  login de instalação, a cópia do .env anterior). }
function ProtegerArquivo(const Arq: String; ComServico: Boolean): Boolean;
var
  P: String;
begin
  P := '/inheritance:r /grant:r ' + SID_ADMINS + ':F /grant:r ' + SID_SYSTEM + ':F';
  if ComServico then P := P + ' /grant:r ' + SID_SERVICO + ':R';
  Result := Icacls(Arq, P);
  if not TirarAmplas(Arq) then Result := False;
end;

{ --------------------------------------------------------------------------
  Pasta que já existia antes da instalação (1.4.33).

  Até a 1.4.32 o instalador só trocava as permissões da RAIZ, de logs\, de
  tmp\ e do .env. Numa pasta criada antes por uma conta comum (D:\SGConexos,
  por exemplo) isso deixava três portas abertas:
    - o DONO continuava sendo essa conta, e o dono pode sempre reescrever as
      permissões;
    - uma permissão dada a essa conta, pelo nome, na raiz, não era "ampla" e
      ficava — e descia por herança para tudo;
    - uma subpasta com herança desligada e permissão própria não mudava.
  A tarefa de backup das 02:00 roda desta pasta como SYSTEM: quem escreve
  aqui executa código como SYSTEM.

  Agora, a cada instalação e atualização: o dono de TUDO passa a ser
  Administradores; da raiz, de logs\, de tmp\ e dos .env sai toda permissão
  que não seja das contas previstas; e tudo o mais volta a só herdar da raiz.
  Nenhum arquivo é apagado: o que já estava na pasta fica, sob as permissões
  novas (os arquivos do sistema são sempre regravados pelo pacote).
  -------------------------------------------------------------------------- }

{ SID de um apelido do texto de permissões do Windows (SDDL); '' se não é um
  dos conhecidos. Contas de usuário e de grupo já vêm como S-1-... }
function SidDoApelido(const A: String): String;
begin
  Result := '';
  if A = 'WD' then Result := 'S-1-1-0'
  else if A = 'AU' then Result := 'S-1-5-11'
  else if A = 'BU' then Result := 'S-1-5-32-545'
  else if A = 'BA' then Result := 'S-1-5-32-544'
  else if A = 'SY' then Result := 'S-1-5-18'
  else if A = 'LS' then Result := 'S-1-5-19'
  else if A = 'NS' then Result := 'S-1-5-20'
  else if A = 'CO' then Result := 'S-1-3-0'
  else if A = 'CG' then Result := 'S-1-3-1'
  else if A = 'OW' then Result := 'S-1-3-4'
  else if A = 'IU' then Result := 'S-1-5-4'
  else if A = 'NU' then Result := 'S-1-5-2'
  else if A = 'SU' then Result := 'S-1-5-6'
  else if A = 'AN' then Result := 'S-1-5-7'
  else if A = 'BG' then Result := 'S-1-5-32-546'
  else if A = 'PU' then Result := 'S-1-5-32-547'
  else if A = 'RD' then Result := 'S-1-5-32-555'
  else if A = 'AC' then Result := 'S-1-15-2-1';
end;

{ As contas com permissão EXPLÍCITA em `Alvo` que não estão em `Permitidos`
  (SIDs separados e cercados por ";"), como argumentos para o icacls
  ("*S-1-... *S-1-..."). `Falhou` volta True quando não deu para ler as
  permissões ou apareceu uma conta que não se sabe nomear.

  Lê o que o "icacls /save" grava: o nome e, na linha seguinte, as permissões
  em SDDL — D:(tipo;marcas;direitos;;;conta)(...) — em UTF-16, do qual aqui só
  interessam os caracteres ASCII. }
function ContasForaDoPrevisto(const Alvo, Permitidos: String; var Falhou: Boolean): String;
var
  Arq, Txt, Ace, Conta, Marcas, Sid: String;
  Bruto: AnsiString;
  i, p, f, NumNumCampo: Integer;
begin
  Result := '';
  Falhou := True;
  Arq := ExpandConstant('{tmp}\permissoes.txt');
  DeleteFile(Arq);
  if not Icacls(Alvo, '/save "' + Arq + '" /L /Q') then exit;
  if not LoadStringFromFile(Arq, Bruto) then exit;
  DeleteFile(Arq);
  Txt := '';
  for i := 1 to Length(Bruto) do
    if (Ord(Bruto[i]) >= 32) and (Ord(Bruto[i]) < 127) then
      Txt := Txt + Chr(Ord(Bruto[i]))
    else if Ord(Bruto[i]) = 10 then
      Txt := Txt + #10;
  { A linha das permissões é a última com conteúdo. }
  Txt := Trim(Txt);
  while Pos(#10, Txt) > 0 do
    Txt := Copy(Txt, Pos(#10, Txt) + 1, MaxInt);
  if Pos('D:', Txt) <> 1 then exit;
  { Só a lista de acesso (D:); a de auditoria (S:), se vier, fica de fora. }
  p := Pos(')S:', Txt);
  if p > 0 then Txt := Copy(Txt, 1, p);
  Falhou := False;
  while True do begin
    p := Pos('(', Txt);
    if p = 0 then break;
    f := Pos(')', Txt);
    if f < p then break;
    Ace := Copy(Txt, p + 1, f - p - 1);
    Txt := Copy(Txt, f + 1, MaxInt);
    { campos: 1 tipo; 2 marcas; 3 direitos; 4 e 5 vazios; 6 conta }
    Marcas := '';
    Conta := '';
    NumNumCampo := 1;
    for i := 1 to Length(Ace) do
      if Ace[i] = ';' then
        NumNumCampo := NumNumCampo + 1
      else if NumNumCampo = 2 then
        Marcas := Marcas + Ace[i]
      else if NumNumCampo = 6 then
        Conta := Conta + Ace[i];
    { "ID" nas marcas = herdada: não é desta pasta, some com a herança. }
    if (Conta <> '') and (Pos('ID', Marcas) = 0) then begin
      if Pos('S-1-', Conta) = 1 then
        Sid := Conta
      else
        Sid := SidDoApelido(Conta);
      if Sid = '' then begin
        Log('Permissoes: conta "' + Conta + '" em "' + Alvo + '" nao reconhecida; nao foi retirada.');
        Falhou := True;
      end else if (Pos(';' + Sid + ';', Permitidos) = 0) and (Pos('*' + Sid + ' ', Result + ' ') = 0) then
        Result := Result + '*' + Sid + ' ';
    end;
  end;
  Result := Trim(Result);
end;

{ Tira de `Alvo` toda permissão explícita de conta que não esteja em
  `Permitidos`, e confere que saiu. }
function TirarContasDeFora(const Alvo, Permitidos: String): Boolean;
var
  Fora: String;
  Falhou: Boolean;
begin
  Fora := ContasForaDoPrevisto(Alvo, Permitidos, Falhou);
  Result := not Falhou;
  if Fora = '' then exit;
  Log('Permissoes: retirando de "' + Alvo + '" as contas ' + Fora);
  if not Icacls(Alvo, '/remove ' + Fora + ' /L /Q') then Result := False;
  if (ContasForaDoPrevisto(Alvo, Permitidos, Falhou) <> '') or Falhou then Result := False;
end;

{ icacls sobre VÁRIOS itens (curinga, /T). Com /C o icacls segue adiante nos
  erros, mas devolve 0 mesmo tendo falhado em algum arquivo — a falha passaria
  em silêncio. Por isso a primeira passada vai SEM /C: parou no primeiro erro,
  o código de saída diz, e o instalador avisa. Só então repete com /C, para o
  que puder ser tratado não ficar para trás. }
function IcaclsVarios(const Alvo, Params: String): Boolean;
begin
  Result := Icacls(Alvo, Params + ' /L /Q');
  if not Result then Icacls(Alvo, Params + ' /C /L /Q');
end;

{ Há atalho de pasta ou de arquivo (junção, link simbólico) dentro de `Dir`?
  O "icacls /T" ENTRA nos atalhos de pasta, mesmo com /L, e trocaria o dono e
  as permissões do que está do outro lado — fora da instalação. `Qual` devolve
  o primeiro encontrado. }
function TemAtalho(const Dir: String; var Qual: String): Boolean;
var
  F: TFindRec;
begin
  Result := False;
  if not FindFirst(AddBackslash(Dir) + '*', F) then exit;
  try
    repeat
      if (F.Name <> '.') and (F.Name <> '..') then begin
        if F.Attributes and FILE_ATTRIBUTE_REPARSE_POINT <> 0 then begin
          Qual := AddBackslash(Dir) + F.Name;
          Result := True;
        end else if F.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0 then
          Result := TemAtalho(AddBackslash(Dir) + F.Name, Qual);
      end;
    until Result or (not FindNext(F));
  finally
    FindClose(F);
  end;
end;

function PastaTemItens(const Dir: String): Boolean;
var
  F: TFindRec;
begin
  Result := False;
  if not FindFirst(AddBackslash(Dir) + '*', F) then exit;
  try
    repeat
      if (F.Name <> '.') and (F.Name <> '..') then Result := True;
    until Result or (not FindNext(F));
  finally
    FindClose(F);
  end;
end;

{ Dono = Administradores e permissões só herdadas para o CONTEÚDO de `Dir`,
  uma pasta por vez e sem entrar em atalho (o atalho em si é tratado, o
  destino dele não). É o caminho lento, para a árvore que tem atalho. }
procedure ReporPastaAPasta(const Dir: String; var Ok: Boolean);
var
  F: TFindRec;
begin
  if not PastaTemItens(Dir) then exit;
  if not IcaclsVarios(AddBackslash(Dir) + '*', '/setowner ' + SID_ADMINS) then Ok := False;
  if not IcaclsVarios(AddBackslash(Dir) + '*', '/reset') then Ok := False;
  if not FindFirst(AddBackslash(Dir) + '*', F) then exit;
  try
    repeat
      if (F.Name <> '.') and (F.Name <> '..') then
        if (F.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0) and
           (F.Attributes and FILE_ATTRIBUTE_REPARSE_POINT = 0) then
          ReporPastaAPasta(AddBackslash(Dir) + F.Name, Ok);
    until not FindNext(F);
  finally
    FindClose(F);
  end;
end;

{ O mesmo para o conteúdo inteiro de `Dir`: de uma vez (icacls /T) quando não
  há atalho na árvore, que é o caso de sempre; pasta a pasta quando há. }
procedure ReporConteudo(const Dir: String; var Ok: Boolean);
var
  Qual: String;
begin
  if not PastaTemItens(Dir) then exit;
  if TemAtalho(Dir, Qual) then begin
    Log('Permissoes: atalho de pasta dentro da instalacao (' + Qual + '); "' + Dir +
        '" sera tratada pasta a pasta, sem entrar nele.');
    ReporPastaAPasta(Dir, Ok);
  end else begin
    if not IcaclsVarios(AddBackslash(Dir) + '*', '/setowner ' + SID_ADMINS + ' /T') then Ok := False;
    if not IcaclsVarios(AddBackslash(Dir) + '*', '/reset /T') then Ok := False;
  end;
end;

function ProtegerPastas(): Boolean;
var
  App, Item, PermServico, PermAdmin, PermRaiz: String;
  F: TFindRec;
  Ok, EhPasta, EhAtalho: Boolean;
begin
  App := ExpandConstant('{app}');
  Ok := True;
  PermAdmin := ';S-1-5-32-544;S-1-5-18;';
  PermServico := PermAdmin + 'S-1-5-19;';
  PermRaiz := PermServico + 'S-1-5-32-545;';
  Status('Restringindo as permissões da pasta do sistema...');
  ForceDirectories(App + '\logs');
  ForceDirectories(App + '\tmp');

  { 1. A raiz: dono, herança do disco fora, as quatro contas previstas e mais
       nenhuma. Sem "and" entre os passos: o que vem depois roda mesmo que um
       falhe, para a pasta nunca ficar pela metade. }
  if not Icacls(App, '/setowner ' + SID_ADMINS + ' /L /Q') then Ok := False;
  if not Icacls(App, '/inheritance:r' +
                ' /grant:r ' + SID_ADMINS + ':(OI)(CI)F' +
                ' /grant:r ' + SID_SYSTEM + ':(OI)(CI)F' +
                ' /grant:r ' + SID_SERVICO + ':(OI)(CI)RX' +
                ' /grant:r ' + SID_USUARIOS + ':(OI)(CI)RX') then Ok := False;
  if not TirarContasDeFora(App, PermRaiz) then Ok := False;

  { 2. Cada item da raiz. logs\, tmp\ e os .env têm permissão própria, mais
       fechada que a da raiz, e por isso NÃO passam pelo "voltar a herdar":
       ficariam, por um instante, com a leitura dos Usuários. }
  Status('Restringindo as permissões dos arquivos do sistema...');
  if FindFirst(App + '\*', F) then
    try
      repeat
        if (F.Name <> '.') and (F.Name <> '..') then begin
          Item := App + '\' + F.Name;
          EhPasta := (F.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0);
          EhAtalho := (F.Attributes and FILE_ATTRIBUTE_REPARSE_POINT <> 0);
          if not Icacls(Item, '/setowner ' + SID_ADMINS + ' /L /Q') then Ok := False;
          if EhAtalho then begin
            { Só o atalho; o destino dele não é desta instalação. }
            Log('Permissoes: "' + Item + '" e um atalho; o destino dele nao foi alterado.');
            if not Icacls(Item, '/reset /L /Q') then Ok := False;
          end
          else if EhPasta and ((CompareText(F.Name, 'logs') = 0) or (CompareText(F.Name, 'tmp') = 0)) then begin
            if not Icacls(Item, '/inheritance:r' +
                          ' /grant:r ' + SID_ADMINS + ':(OI)(CI)F' +
                          ' /grant:r ' + SID_SYSTEM + ':(OI)(CI)F' +
                          ' /grant:r ' + SID_SERVICO + ':(OI)(CI)M') then Ok := False;
            if not TirarContasDeFora(Item, PermServico) then Ok := False;
            ReporConteudo(Item, Ok);
          end
          else if (not EhPasta) and (CompareText(F.Name, '.env') = 0) then begin
            if not ProtegerArquivo(Item, True) then Ok := False;
            if not TirarContasDeFora(Item, PermServico) then Ok := False;
          end
          else if (not EhPasta) and (CompareText(Copy(F.Name, 1, 5), '.env.') = 0) then begin
            { Cópias do .env (a do "instalar do zero"): só Administradores. }
            if not ProtegerArquivo(Item, False) then Ok := False;
            if not TirarContasDeFora(Item, PermAdmin) then Ok := False;
          end
          else begin
            if not Icacls(Item, '/reset /L /Q') then Ok := False;
            if EhPasta then ReporConteudo(Item, Ok);
          end;
        end;
      until not FindNext(F);
    finally
      FindClose(F);
    end;

  Result := Ok;
  if not Result then
    Caixa('ATENÇÃO: não foi possível restringir por completo as permissões da pasta do sistema:' + #13#10 +
          App + #13#10 + #13#10 +
          'Sem isso, outros usuários deste servidor podem conseguir alterar os arquivos do ' +
          'sistema ou ler os registros dele. O sistema foi instalado; peça ao administrador do ' +
          'Windows para conferir o dono e as permissões da pasta. O comando que falhou está no ' +
          'log do instalador (execute o setup com /LOG="arquivo" para gravá-lo).', mbCriticalError, MB_OK, IDOK);
end;

{ Grava um arquivo com segredo SÓ DEPOIS de restringi-lo: cria vazio, aplica a
  permissão e então escreve os bytes como vieram. Reescrever um arquivo que já
  existe mantém a permissão dele. Devolve False, sem escrever nada, se a
  permissão falhar. }
function GravarProtegidoBruto(const Arq: String; const Bytes: AnsiString; ComServico: Boolean): Boolean;
begin
  Result := False;
  if not SaveStringToFile(Arq, '', False) then exit;
  if not ProtegerArquivo(Arq, ComServico) then exit;
  Result := SaveStringToFile(Arq, Bytes, False);
end;

{ O mesmo, para texto: sai em UTF-8 sem BOM, que é como o Node lê. }
function GravarProtegido(const Arq, Conteudo: String; ComServico: Boolean): Boolean;
begin
  Result := GravarProtegidoBruto(Arq, Utf8Encode(Conteudo), ComServico);
end;

procedure AvisarEnvDesprotegido();
begin
  Caixa('ATENÇÃO: não foi possível restringir o acesso ao arquivo de configuração:' + #13#10 +
        ExpandConstant('{app}\.env') + #13#10 + #13#10 +
        'Ele guarda a senha do banco de dados. Até que seja corrigido, outros usuários deste ' +
        'servidor podem conseguir lê-lo. Num PowerShell como Administrador:' + #13#10 + #13#10 +
        'icacls "' + ExpandConstant('{app}\.env') + '" /inheritance:r /grant:r *S-1-5-32-544:F ' +
        '/grant:r *S-1-5-18:F /grant:r *S-1-5-19:R', mbCriticalError, MB_OK, IDOK);
end;

{ --------------------------------------------------------------------------
  Cópia da versão anterior, para a volta.

  Antes de trocar os arquivos numa ATUALIZAÇÃO, o que a troca sobrescreve vai
  para `.versao-anterior\`. Se o banco falhar ou o sistema não responder
  depois, `VoltarVersaoAnterior` devolve esses arquivos. Não desfaz o BANCO:
  para isso existe o backup .bak, que é restaurado à mão — reverter migration
  automaticamente exigiria um "down" por migration que este projeto não tem.

  O que entra na cópia:
    - sempre: dist\, db\, iis\, proxy\, os .mjs, o package.json e o
      verificar-instalacao.ps1 (uns 50 MB);
    - só quando o INSTALADO é diferente do que vem neste pacote: node.exe,
      nssm.exe e node_modules\ (uns 250 MB). A comparação é por SHA-256,
      contra as impressões gravadas no setup ao compilar; o node_modules, pelo
      índice que o npm grava nele. Até a 1.4.32 eles nunca eram guardados, e a
      volta de uma versão que trocava o Node ou uma biblioteca devolvia um
      programa antigo sobre binários novos.

  A cópia só é apagada quando uma atualização TERMINA BEM (banco pronto e
  sistema respondendo). Rodar o instalador de novo depois de uma falha não a
  refaz por cima — a pasta, nessa hora, já tem os arquivos novos, e copiá-los
  apagaria a única cópia da versão que funcionava (ver ManterCopiaAnterior).
  -------------------------------------------------------------------------- }

{ Copia uma pasta inteira com o robocopy (aguenta caminho longo e nao entra em
  juncao). `Espelhar` deixa o destino IGUAL a origem, apagando o que sobrar:
  e o que a volta precisa, para nao ficar arquivo da versao nova no meio da
  antiga. O robocopy devolve menos de 8 quando copiou sem erro. }
function CopiarPasta(const Origem, Destino: String; Espelhar: Boolean): Boolean;
var
  Code: Integer;
  Modo: String;
begin
  if Espelhar then Modo := '/MIR' else Modo := '/E';
  Result := Exec(ExpandConstant('{sys}\robocopy.exe'),
                 '"' + Origem + '" "' + Destino + '" ' + Modo +
                 ' /R:2 /W:2 /XJ /NFL /NDL /NJH /NJS /NP',
                 '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code >= 0) and (Code < 8);
  if not Result then
    Log('Copia falhou (robocopy, codigo ' + IntToStr(Code) + '): "' + Origem + '" -> "' + Destino + '"');
end;

{ Copia um item da instalacao atual para a pasta de volta. Aceita arquivo ou
  pasta; ausencia nao e erro (versao antiga pode nao ter o item). }
function GuardarItem(const Nome: String): Boolean;
var
  Origem, Destino: String;
begin
  Result := True;
  Origem := AddBackslash(ExpandConstant('{app}')) + Nome;
  Destino := AddBackslash(RollbackPasta) + Nome;
  if DirExists(Origem) then
    Result := CopiarPasta(Origem, Destino, False)
  else if FileExists(Origem) then begin
    Result := FileCopy(Origem, Destino, False);
    if not Result then Log('Copia falhou: "' + Origem + '" -> "' + Destino + '"');
  end;
end;

procedure Guardar(const Nome: String; var Ok: Boolean);
begin
  if Ok then Ok := GuardarItem(Nome);
end;

{ O arquivo instalado e diferente do que vem neste pacote? Sem impressao do
  pacote, ou sem conseguir ler o instalado, a resposta e sim: guarda. }
function MudouNoPacote(const Nome, HashDoPacote: String): Boolean;
var
  Arq: String;
begin
  Result := True;
  Arq := AddBackslash(ExpandConstant('{app}')) + Nome;
  if (HashDoPacote = '') or (not FileExists(Arq)) then exit;
  try
    Result := (CompareText(GetSHA256OfFile(Arq), HashDoPacote) <> 0);
  except
    Result := True;
  end;
end;

{ Faz a copia da versao instalada. So devolve True com a copia COMPLETA: o
  arquivo-marca e o ultimo a ser gravado. }
function GuardarVersaoAnterior(): Boolean;
var
  Ok: Boolean;
begin
  Result := False;
  DelTree(RollbackPasta, True, True, True);
  if not ForceDirectories(RollbackPasta) then exit;
  Ok := True;
  Guardar('dist', Ok);
  Guardar('db', Ok);
  Guardar('iis', Ok);
  Guardar('proxy', Ok);
  Guardar('package.json', Ok);
  Guardar('start-server.mjs', Ok);
  Guardar('db-setup.mjs', Ok);
  Guardar('conferir-cadastros.mjs', Ok);
  Guardar('backup-rotina.mjs', Ok);
  Guardar('redefinir-senha-admin.mjs', Ok);
  Guardar('verificar-instalacao.ps1', Ok);
  if MudouNoPacote('node.exe', '{#HashNode}') then Guardar('node.exe', Ok);
  if MudouNoPacote('nssm.exe', '{#HashNssm}') then Guardar('nssm.exe', Ok);
  if MudouNoPacote('node_modules\.package-lock.json', '{#HashModulos}') then begin
    Log('Copia de volta: as bibliotecas (node_modules) mudam nesta versao; guardando tambem.');
    WizardForm.StatusLabel.Caption := 'Guardando a versão anterior (bibliotecas, pode levar um minuto)...';
    WizardForm.StatusLabel.Update;
    Guardar('node_modules', Ok);
  end;
  if not Ok then exit;
  { A marca diz de que versao e a copia e contra qual pacote ela foi feita. }
  Result := SaveStringToFile(AddBackslash(RollbackPasta) + MARCA_ROLLBACK,
                             AntVersao + #13#10 + 'copia feita pelo instalador da versao {#AppVersion}' + #13#10,
                             False);
end;

{ A copia que ficou de outra execucao serve para ESTE pacote?

  O node.exe, o nssm.exe e o node_modules so entram na copia quando sao
  diferentes dos do pacote que a FEZ. Uma copia mantida pode ter sido feita
  por outro pacote (a 1.4.33 falhou e voltou; agora roda a 1.4.34, que troca
  as bibliotecas): sem o node_modules na copia, a volta devolveria o programa
  antigo sobre as bibliotecas novas.

  Por isso, antes de trocar qualquer arquivo, o que falta na copia e e
  diferente NESTE pacote e guardado agora. O item que nao esta na copia era
  igual ao do pacote que a fez, e por isso aquele pacote nao o alterou: o que
  esta na pasta ainda e o da versao guardada. Devolve False se nao conseguiu
  completar (e tira da copia o pedaco que ficou pela metade). }
function CompletarCopiaAnterior(): Boolean;
var
  Ok: Boolean;
begin
  Ok := True;
  if (not FileExists(AddBackslash(RollbackPasta) + 'node.exe')) and
     MudouNoPacote('node.exe', '{#HashNode}') then begin
    Log('Copia de volta: completando com o node.exe, que muda neste pacote.');
    Guardar('node.exe', Ok);
    if not Ok then DeleteFile(AddBackslash(RollbackPasta) + 'node.exe');
  end;
  if Ok and (not FileExists(AddBackslash(RollbackPasta) + 'nssm.exe')) and
     MudouNoPacote('nssm.exe', '{#HashNssm}') then begin
    Log('Copia de volta: completando com o nssm.exe, que muda neste pacote.');
    Guardar('nssm.exe', Ok);
    if not Ok then DeleteFile(AddBackslash(RollbackPasta) + 'nssm.exe');
  end;
  if Ok and (not DirExists(AddBackslash(RollbackPasta) + 'node_modules')) and
     MudouNoPacote('node_modules\.package-lock.json', '{#HashModulos}') then begin
    Log('Copia de volta: completando com as bibliotecas (node_modules), que mudam neste pacote.');
    WizardForm.StatusLabel.Caption := 'Guardando a versão anterior (bibliotecas, pode levar um minuto)...';
    WizardForm.StatusLabel.Update;
    Guardar('node_modules', Ok);
    if not Ok then DelTree(AddBackslash(RollbackPasta) + 'node_modules', True, True, True);
  end;
  Result := Ok;
end;

{ Ja existe uma copia completa, de uma atualizacao que nao terminou: fica ela,
  ou faz-se outra por cima?

  Fica, quando a pasta ja tem ESTA versao (e o instalador rodando de novo
  depois da falha), quando tem a mesma versao da copia (ja voltou), ou quando
  o sistema nao estava respondendo ao comecar (a versao na pasta nunca
  funcionou). Com o sistema NO AR numa outra versao, a copia e sobra de uma
  falha antiga, resolvida por fora do instalador: voltar para ela pularia
  versoes para tras, entao faz-se a copia nova. }
function ManterCopiaAnterior(NoArAoComecar: Boolean): Boolean;
var
  VersaoCopia: String;
begin
  Result := False;
  if not FileExists(AddBackslash(RollbackPasta) + MARCA_ROLLBACK) then exit;
  VersaoCopia := VersaoDaPasta(RollbackPasta);
  if VersaoCopia = '' then exit;
  Result := (AntVersao = '{#AppVersion}') or (AntVersao = VersaoCopia) or (not NoArAoComecar);
  if Result then
    Log('Copia de volta: mantida a que ja existia (versao ' + VersaoCopia + '), de uma ' +
        'atualizacao que nao terminou.')
  else
    Log('Copia de volta: a que existia (versao ' + VersaoCopia + ') e de uma falha antiga; o ' +
        'sistema estava no ar na versao ' + AntVersao + '. Refazendo.');
end;

{ Devolve os arquivos guardados: cada pasta volta IGUAL a como estava (o que a
  versao nova acrescentou nela sai), cada arquivo e regravado. Devolve False se
  algum item nao voltou. O servico tem de estar parado. }
function DesfazerTroca(): Boolean;
var
  F: TFindRec;
  App, Origem: String;
begin
  Result := False;
  if (RollbackPasta = '') or (not DirExists(RollbackPasta)) then exit;
  App := ExpandConstant('{app}');
  WizardForm.StatusLabel.Caption := 'Devolvendo os arquivos da versão anterior...';
  WizardForm.StatusLabel.Update;
  if not FindFirst(AddBackslash(RollbackPasta) + '*', F) then exit;
  Result := True;
  try
    repeat
      if (F.Name <> '.') and (F.Name <> '..') and (CompareText(F.Name, MARCA_ROLLBACK) <> 0) then begin
        Origem := AddBackslash(RollbackPasta) + F.Name;
        if F.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0 then begin
          if not CopiarPasta(Origem, App + '\' + F.Name, True) then Result := False;
        end else if not FileCopy(Origem, App + '\' + F.Name, False) then begin
          Log('Volta: nao foi possivel devolver "' + F.Name + '"');
          Result := False;
        end;
      end;
    until not FindNext(F);
  finally
    FindClose(F);
  end;
end;

{ "Instalar do zero": guarda o `.env` da instalação anterior, byte a byte, em
  `.env.anterior-<data>` na pasta nova, legível só por Administradores e
  SYSTEM. Falhar aqui não impede a instalação: a chave dos segredos, que é o
  que não se recupera de outro jeito, já está na memória (MontarEnv). }
procedure GuardarEnvAnterior();
var
  Bruto: AnsiString;
  Origem, Destino: String;
begin
  EnvAnteriorCopia := '';
  if AntPasta = '' then exit;
  Origem := AddBackslash(AntPasta) + '.env';
  if not FileExists(Origem) then exit;
  if not LoadStringFromFile(Origem, Bruto) then begin
    Log('.env anterior: nao foi possivel ler ' + Origem + '; a copia nao foi feita.');
    exit;
  end;
  ForceDirectories(ExpandConstant('{app}'));
  Destino := ExpandConstant('{app}\.env.anterior-') + GetDateTimeString('yyyymmdd-hhnnss', #0, #0);
  if GravarProtegidoBruto(Destino, Bruto, False) then begin
    EnvAnteriorCopia := Destino;
    Log('.env anterior guardado em ' + Destino);
  end else begin
    DeleteFile(Destino);
    Log('.env anterior: nao foi possivel guardar a copia em ' + Destino);
  end;
end;

{ Roda ANTES de copiar arquivo nenhum: é aqui que dá para parar o serviço (que
  mantém o node.exe em uso) e desmontar a instalação anterior. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
  App: String;
  Rodava, NoAr, CopiaMantida, CopiaOk: Boolean;
begin
  Result := '';
  App := ExpandConstant('{app}');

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

  { Antes de parar o serviço: o sistema está respondendo? Só interessa quando
    ficou uma cópia de volta de outra execução (ver ManterCopiaAnterior). }
  Rodava := ServicoRodando(SERVICO);
  NoAr := False;
  if EhAtualizar and Rodava then
    if AtualizacaoPendente(App) then
      NoAr := SistemaResponde(UrlSaudeDe(App));

  if ServicoExiste(SERVICO) then begin
    Status('Parando o serviço do sistema...');
    if not PararServico(SERVICO) then begin
      { O pedido de parada já foi feito: sem iniciar de novo, o servidor ficaria
        fora do ar com a instalação abortada — e, no modo silencioso, sem
        ninguém ver. }
      Result := 'O serviço "' + SERVICO + '" não parou por completo em 60 segundos.' + #13#10 + #13#10 +
                'Nenhum arquivo foi alterado.';
      if Rodava then begin
        if IniciarDeNovo(SERVICO) then
          Result := Result + ' O serviço foi iniciado de novo e o sistema continua na versão que estava.'
        else
          Result := Result + ' ATENÇÃO: o serviço NÃO voltou a iniciar e o sistema está FORA DO AR: ' +
                    'no console de Serviços do Windows, espere ele constar como parado (ou encerre o ' +
                    'node.exe da pasta do sistema pelo Gerenciador de Tarefas) e inicie-o.';
      end;
      Result := Result + #13#10 + #13#10 +
                'Para atualizar, pare o serviço pelo console de Serviços do Windows, espere ele ' +
                'constar como parado e execute o instalador novamente.';
      exit;
    end;
  end;

  { --- ATUALIZACAO: guarda a versao anterior antes de trocar os arquivos ---
    Ver "Copia da versao anterior, para a volta", acima. Sem a copia nao ha
    volta; por isso, se ela falhar (disco cheio, em geral), a decisao de seguir
    sem ela e de quem instala — e, sem ninguem para responder, a atualizacao
    para aqui, antes de trocar qualquer arquivo. }
  if EhAtualizar then begin
    RollbackPasta := App + '\' + PASTA_ROLLBACK;
    CopiaMantida := ManterCopiaAnterior(NoAr);
    if CopiaMantida then begin
      RollbackVersao := VersaoDaPasta(RollbackPasta);
      { Mantida, mas talvez feita por OUTRO pacote: completa o que este troca. }
      CopiaOk := CompletarCopiaAnterior;
    end else begin
      Status('Guardando a versão anterior...');
      CopiaOk := GuardarVersaoAnterior;
      if CopiaOk then RollbackVersao := AntVersao;
    end;
    if not CopiaOk then begin
      if Caixa('Não foi possível guardar a cópia da versão atual do sistema em:' + #13#10 +
               App + '\' + PASTA_ROLLBACK + #13#10 + #13#10 +
               'A causa mais comum é falta de espaço em disco. Sem essa cópia, se a atualização ' +
               'falhar o instalador NÃO terá como voltar à versão que está funcionando.' + #13#10 + #13#10 +
               'Continuar a atualização sem a cópia?' + #13#10 + #13#10 +
               'O recomendado é responder Não, liberar espaço e executar o instalador de novo. ' +
               'Nenhum arquivo foi alterado até aqui.',
               mbError, MB_YESNO or MB_DEFBUTTON2, IDNO) <> IDYES then begin
        { A cópia mantida de outra execução fica como está: continua sendo a
          da versão que funcionava. A tentativa de agora, pela metade, sai. }
        if not CopiaMantida then DelTree(RollbackPasta, True, True, True);
        Result := 'A atualização foi interrompida antes de alterar qualquer arquivo: não foi ' +
                  'possível guardar a cópia da versão atual (confira o espaço livre no disco ' +
                  'da instalação).';
        if Rodava then begin
          if IniciarDeNovo(SERVICO) then
            Result := Result + ' O serviço foi iniciado de novo.'
          else
            Result := Result + ' ATENÇÃO: o serviço "' + SERVICO + '" NÃO voltou a iniciar: ' +
                      'inicie-o pelo console de Serviços do Windows.';
        end;
        exit;
      end;
      { Seguir sem cópia: a que há não serve para este pacote e não pode ser
        usada numa volta. Sai do disco, e nesta execução não há oferta de volta. }
      DelTree(RollbackPasta, True, True, True);
      RollbackPasta := '';
    end;
  end;

  if AntAchou and not EhAtualizar then begin
    { "Instalar do zero" regrava o .env. O anterior fica guardado, restrito a
      Administradores, ANTES de qualquer remoção: ele tem a chave dos segredos e
      ajustes feitos à mão que nenhuma tela pergunta. }
    GuardarEnvAnterior;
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
  { "Instalar do zero" sobre uma instalação existente: a chave que cifra os
    segredos gravados no BANCO (segredo do SSO, senha do SMTP) vem do .env
    anterior. O banco não é apagado nessa opção; com uma chave nova, o que
    está cifrado nele ficaria ilegível e teria de ser informado de novo. O
    db-setup só gera uma chave quando o .env não tem nenhuma. }
  if MantemChaveAnterior then
    S := S + #13#10 +
         '# Chave que cifra os segredos de SSO e de e-mail gravados no banco.' + #13#10 +
         '# Mantida da instalação anterior. NÃO altere nem apague: sem ela os segredos' + #13#10 +
         '# precisam ser informados de novo em Administração > Configurações.' + #13#10 +
         'SG_CHAVE_SEGREDOS=' + EnvValor('SG_CHAVE_SEGREDOS') + #13#10
  { Segundo servidor com o mesmo banco (1.4.36): a chave do primeiro, colada
    na tela "Chave de segredos" e já conferida (64 hexadecimais). Com ela no
    .env, o db-setup não gera outra. }
  else if Trim(PagChave.Values[0]) <> '' then
    S := S + #13#10 +
         '# Chave que cifra os segredos de SSO e de e-mail gravados no banco.' + #13#10 +
         '# Copiada de outra instalação com o mesmo banco: tem de ser IGUAL nos dois' + #13#10 +
         '# servidores. NÃO altere nem apague: sem ela os segredos precisam ser' + #13#10 +
         '# informados de novo em Administração > Configurações.' + #13#10 +
         'SG_CHAVE_SEGREDOS=' + Trim(PagChave.Values[0]) + #13#10;
  Result := S;
end;

function UltimasLinhas(const Arquivo: String; Quantas: Integer): String;
var
  Linhas: TArrayOfString;
  i, n: Integer;
begin
  Result := '';
  if LerLinhasTexto(Arquivo, Linhas) then begin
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
  if not LerLinhasTexto(Arquivo, Linhas) then Exit;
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

{ O banco tem atualizacoes que este pacote nao conhece (1.4.22)? Ate a 1.4.32
  o aviso do db-setup so ia para o registro; agora aparece na tela. }
function AvisoDeBancoMaisNovo(const Arquivo: String): String;
begin
  Result := BlocoDoLog(Arquivo, '=== AVISO: O BANCO ESTA NUMA VERSAO MAIS NOVA QUE ESTE INSTALADOR ===');
end;

{ O login de instalação que ficou no .env é sysadmin? O db-setup informa. }
function LogDizSysadmin(const Arquivo: String): Boolean;
var
  Linhas: TArrayOfString;
  i: Integer;
begin
  Result := False;
  if not LerLinhasTexto(Arquivo, Linhas) then Exit;
  for i := 0 to GetArrayLength(Linhas) - 1 do
    if Trim(Linhas[i]) = 'SYSADMIN=1' then Result := True;
end;

{ Guarda em BackupFeito o caminho do backup que o db-setup acabou de gerar (a
  linha BACKUP_ARQUIVO= do registro). O db-setup pode rodar mais de uma vez na
  mesma instalacao, e so a que tinha atualizacao pendente gera backup: vale o
  ultimo caminho informado. }
procedure AnotarBackup(const Arquivo: String);
var
  Linhas: TArrayOfString;
  i: Integer;
begin
  if not LerLinhasTexto(Arquivo, Linhas) then Exit;
  for i := 0 to GetArrayLength(Linhas) - 1 do
    if Pos('BACKUP_ARQUIVO=', Linhas[i]) = 1 then
      BackupFeito := Trim(Copy(Linhas[i], Length('BACKUP_ARQUIVO=') + 1, MaxInt));
end;

{ O paragrafo sobre o backup do banco das mensagens de falha. }
function TextoBackup(): String;
begin
  if BackupFeito <> '' then
    Result := 'Backup do banco feito antes desta atualização (fica no servidor do SQL Server):' + #13#10 +
              BackupFeito
  else
    Result := 'Nesta execução nenhum backup do banco foi gerado (não havia atualização do banco ' +
              'a aplicar, ou o backup não pôde ser feito). Os de atualizações anteriores ficam na ' +
              'pasta de backup do SQL Server, com o nome "' + NomeBanco + '_antes_de_<versão>_<data>.bak".';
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
procedure RodarDbSetup(const ArqLog, Backup, LogSimple, LoginExistente: String; var Code: Integer);
var
  Extra: String;
begin
  DeleteFile(ArqLog);
  { Login dedicado (1.4.28). Na linha de comando vão só o NOME do login e o
    CAMINHO do arquivo com o login de instalação — nunca uma senha. `set "X=Y"`
    protege o caminho de caracteres especiais do cmd. }
  Extra := '';
  if (not EhAtualizar) or TrocarLoginNaAtualizacao or FaltaLoginNoEnv then
    Extra := Extra + 'set "SG_LOGIN_APP=' + LoginApp + '"&& ';
  if ArqCredSetup <> '' then
    Extra := Extra + 'set "SG_CREDENCIAIS_SETUP=' + ArqCredSetup + '"&& ';
  { O login dedicado ja existe no SQL Server: perguntar, trocar a senha ou
    manter (ver SG_LOGIN_EXISTENTE no db-setup.mjs). }
  Extra := Extra + 'set SG_LOGIN_EXISTENTE=' + LoginExistente + '&& ';
  Exec(ExpandConstant('{cmd}'),
       '/c "set SG_VERSAO={#AppVersion}&& set SG_BACKUP_ANTES=' + Backup +
       '&& set SG_LOG_SIMPLE=' + LogSimple + '&& ' + Extra + '"' +
       ExpandConstant('{app}\node.exe') + '" "' + ExpandConstant('{app}\db-setup.mjs') +
       '" > "' + ArqLog + '" 2>&1"',
       ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code);
  AnotarBackup(ArqLog);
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
    Caixa('Não foi possível redefinir a senha do admin (código ' + IntToStr(Code) + ').' + #13#10 + #13#10 +
          'O sistema foi atualizado normalmente; só a senha não mudou. O motivo está em:' + #13#10 +
          ArqLog, mbError, MB_OK, IDOK);
end;

{ ========================================================================== }
{  Serviço do Windows e volta à versão anterior                               }
{ ========================================================================== }

{ O serviço que já existe é o DESTA pasta — o NSSM daqui, rodando o node.exe e
  o start-server.mjs daqui? É o caso de toda atualização de uma instalação
  feita pelo setup.exe: aí o serviço não precisa ser removido. }
function ServicoDestaPasta(): Boolean;
var
  App, v: String;
begin
  Result := False;
  App := ExpandConstant('{app}');
  if not RegQueryStringValue(HKEY_LOCAL_MACHINE, CHAVE_SERVICO, 'ImagePath', v) then exit;
  if CompareText(RemoveQuotes(Trim(v)), App + '\nssm.exe') <> 0 then exit;
  if not RegQueryStringValue(HKEY_LOCAL_MACHINE, CHAVE_SERVICO + '\Parameters', 'Application', v) then exit;
  if CompareText(RemoveQuotes(Trim(v)), App + '\node.exe') <> 0 then exit;
  if not RegQueryStringValue(HKEY_LOCAL_MACHINE, CHAVE_SERVICO + '\Parameters', 'AppParameters', v) then exit;
  if CompareText(RemoveQuotes(Trim(v)), App + '\start-server.mjs') <> 0 then exit;
  Result := True;
end;

{ Cria o serviço (nssm install). False se o Windows recusar — o caso clássico
  é o serviço anterior "marcado para exclusão" porque o console de Serviços
  (services.msc) está aberto. }
function CriarServico(): Boolean;
var
  Code: Integer;
  App: String;
begin
  App := ExpandConstant('{app}');
  Result := Exec(App + '\nssm.exe',
                 'install ' + SERVICO + ' "' + App + '\node.exe" "' + App + '\start-server.mjs"',
                 '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
  if not Result then
    Log('Servico: "nssm install" falhou (codigo ' + IntToStr(Code) + ').');
end;

{ A configuração do serviço: vale para o recém-criado e para o que já existia
  (o "nssm set" regrava o valor). Reaplicada a cada instalação e atualização. }
procedure AjustarServico();
var
  Code: Integer;
  Nssm, App: String;
begin
  Nssm := ExpandConstant('{app}\nssm.exe');
  App := ExpandConstant('{app}');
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
    Caixa('ATENÇÃO: não foi possível configurar o serviço para rodar com a conta Serviço Local ' +
          '(código ' + IntToStr(Code) + '). Ele vai rodar com a conta Sistema Local, que tem ' +
          'controle total desta máquina.' + #13#10 + #13#10 +
          'Para corrigir depois, num PowerShell como Administrador:' + #13#10 +
          '"' + Nssm + '" set ' + SERVICO + ' ObjectName "' + CONTA_SERVICO + '" ""',
          mbCriticalError, MB_OK, IDOK);
end;

{ Há uma versão anterior para onde voltar? Só numa atualização de verdade: a
  execução que TERMINA uma instalação parada no banco (FaltaLoginNoEnv) não
  tem versão anterior que funcionasse. }
function PodeVoltar(): Boolean;
begin
  Result := EhAtualizar and (RollbackPasta <> '') and (not FaltaLoginNoEnv);
end;

function NomeVersaoAnterior(): String;
begin
  if RollbackVersao <> '' then
    Result := 'a versão anterior (' + RollbackVersao + ')'
  else
    Result := 'a versão anterior';
end;

{ Devolve os arquivos da versão anterior, sobe o serviço e diz como ficou. A
  cópia NÃO é apagada: ela só sai quando uma atualização termina bem. }
procedure VoltarVersaoAnterior();
var
  Arquivos, Subiu: Boolean;
  App: String;
begin
  App := ExpandConstant('{app}');
  VoltouVersao := True;
  Status('Voltando para a versão anterior...');
  { Com o serviço ainda em pé, devolver arquivos por cima dos que estão em uso
    deixaria a pasta misturada (metade de cada versão). Não parou: não copia. }
  if not PararServico(SERVICO) then begin
    Caixa('NÃO foi possível voltar para ' + NomeVersaoAnterior + ' agora: o serviço "' + SERVICO +
          '" não parou por completo em 60 segundos. Nenhum arquivo foi devolvido.' + #13#10 + #13#10 +
          'O que fazer:' + #13#10 +
          '    1. no console de Serviços do Windows, espere o serviço constar como parado; se não ' +
          'parar, encerre pelo Gerenciador de Tarefas o node.exe da pasta ' + App + ';' + #13#10 +
          '    2. execute este instalador de novo: a cópia da versão anterior continua guardada, e ' +
          'a volta é oferecida outra vez se a atualização falhar;' + #13#10 +
          '    ou, para voltar à mão: com o serviço parado, copie o conteúdo de ' + RollbackPasta +
          ' por cima da pasta do sistema e inicie o serviço.' + #13#10 + #13#10 +
          TextoBackup, mbError, MB_OK, IDOK);
    exit;
  end;
  Arquivos := DesfazerTroca;
  { A volta pode ter sido oferecida justamente porque o serviço não pôde ser
    recriado: tenta de novo, agora com o nssm.exe da versão anterior. }
  if not ServicoExiste(SERVICO) then
    if CriarServico then AjustarServico;
  Subiu := False;
  if ServicoExiste(SERVICO) then begin
    Status('Iniciando o serviço...');
    Subiu := SubirServico;
  end;

  if Arquivos and Subiu then
    Caixa('Os arquivos d' + NomeVersaoAnterior + ' foram restaurados e o sistema está respondendo.' + #13#10 + #13#10 +
          'O BANCO DE DADOS não voltou: as alterações que esta atualização chegou a fazer nele ' +
          'continuam. Confira o sistema; se ele falhar por causa do banco, restaure o backup.' + #13#10 + #13#10 +
          TextoBackup, mbInformation, MB_OK, IDOK)
  else if not Arquivos then
    Caixa('Não foi possível devolver todos os arquivos d' + NomeVersaoAnterior + '.' + #13#10 + #13#10 +
          'A cópia continua em:' + #13#10 + RollbackPasta + #13#10 + #13#10 +
          'Com o serviço "' + SERVICO + '" parado, copie o conteúdo dela por cima da pasta do ' +
          'sistema (' + App + ') e inicie o serviço. O que falhou está no log do instalador.' + #13#10 + #13#10 +
          TextoBackup, mbError, MB_OK, IDOK)
  else if not ServicoExiste(SERVICO) then
    Caixa('Os arquivos d' + NomeVersaoAnterior + ' foram restaurados, mas o serviço "' + SERVICO +
          '" não existe e não pôde ser criado.' + #13#10 + #13#10 +
          'Feche o console de Serviços do Windows (services.msc), se estiver aberto, e execute ' +
          'este instalador de novo.' + #13#10 + #13#10 + TextoBackup, mbError, MB_OK, IDOK)
  else
    Caixa('Os arquivos d' + NomeVersaoAnterior + ' foram restaurados, mas o sistema não ficou no ar: ' +
          MotivoSaude + '.' + #13#10 + #13#10 +
          'Verifique:' + #13#10 + App + '\logs\servico-err.log' + #13#10 + #13#10 +
          'Se o motivo for o banco de dados (alterado por esta atualização), restaure o backup.' + #13#10 + #13#10 +
          TextoBackup, mbError, MB_OK, IDOK);
end;

{ Numa ATUALIZAÇÃO que falhou — no banco, ao recriar o serviço ou porque o
  sistema não respondeu — o cliente fica sem sistema, e o dele estava
  funcionando há cinco minutos. Oferece voltar os arquivos.

  ⚠️ O BANCO não volta junto: as migrations já aplicadas continuam. Se a
  versão anterior não souber lidar com o banco como ficou, o caminho é
  restaurar o .bak — por isso a mensagem diz onde ele está.

  Sem ninguém para responder (modo silencioso) a resposta é Sim: o que um
  script de atualização espera encontrar depois de uma falha é o sistema de
  volta, e o código de saída diz que a atualização não aconteceu. }
procedure OferecerVolta(const OQueHouve: String);
begin
  if Caixa(OQueHouve + #13#10 + #13#10 +
           'Deseja voltar para ' + NomeVersaoAnterior + '?' + #13#10 + #13#10 +
           'ATENÇÃO: os arquivos do sistema voltam, mas as alterações já feitas no BANCO DE ' +
           'DADOS não. Se a versão anterior não funcionar com o banco como ficou, será preciso ' +
           'restaurar o backup.' + #13#10 + #13#10 +
           TextoBackup + #13#10 + #13#10 +
           'Respondendo Não, os arquivos da versão nova ficam: corrija a causa e execute este ' +
           'instalador de novo. A cópia da versão anterior continua guardada em ' + RollbackPasta +
           ' até uma atualização terminar bem.',
           mbError, MB_YESNO, IDYES) = IDYES then
    VoltarVersaoAnterior
  else
    Log('Volta a versao anterior: recusada por quem instala. Copia mantida em ' + RollbackPasta);
end;

procedure ConfigurarBanco();
var
  Code: Integer;
  ArqLog, LogSimple, Backup, LoginExistente: String;
  ComLoginDeInstalacao, Avisado: Boolean;
begin
  Status('Configurando o banco de dados...');
  ArqLog := ExpandConstant('{app}\logs\instalacao-banco.log');
  Avisado := False;

  { O login digitado (1.4.28) vai para um arquivo na pasta temporária do
    próprio setup, restrito a Administradores e SYSTEM, e o db-setup recebe só
    o caminho. O arquivo é apagado logo depois. Vale para a instalação nova e
    para a execução que termina uma instalação parada no banco. }
  ArqCredSetup := '';
  ComLoginDeInstalacao := (not EhAtualizar) or FaltaLoginNoEnv;
  if ComLoginDeInstalacao then begin
    ArqCredSetup := ExpandConstant('{tmp}\login-instalacao.txt');
    if not GravarProtegido(ArqCredSetup,
             'SQLSERVER_USER=' + Trim(PagLogin.Values[0]) + #13#10 +
             'SQLSERVER_PASSWORD=' + PagLogin.Values[1] + #13#10, False) then begin
      DeleteFile(ArqCredSetup);
      ArqCredSetup := '';
      BancoFalhou := True;
      Caixa('Não foi possível preparar o arquivo temporário com o login do banco (permissões).' + #13#10 + #13#10 +
            'O banco NÃO foi configurado e o serviço não será iniciado. Execute o instalador ' +
            'de novo, como Administrador.', mbError, MB_OK, IDOK);
      exit;
    end;
  end;

  { SG_VERSAO nomeia o arquivo de backup; SG_BACKUP_ANTES liga a copia de
    seguranca antes das migrations (so acontece se houver alguma pendente).

    O db-setup PARA e devolve um codigo quando a decisao e de quem instala;
    cada pergunta e feita uma vez, e ele roda de novo com a resposta:

    Codigo 6 (1.4.33) = o login proprio do sistema ("<banco>_app") JA EXISTE
    no SQL Server. Usa-lo exige trocar a senha dele, e outro servidor de
    aplicacao que use o mesmo login perde a conexao. Parou antes de mexer em
    qualquer coisa. Em modo silencioso NAO troca (ninguem confirmou): o login
    que ja existe fica como esta, o sistema continua com o login do .env, e o
    registro diz o que ficou e como trocar depois.

    Codigo 4 (1.4.1) = banco no modo FULL sem backup do log. O db-setup PAROU
    antes de gravar qualquer coisa: com o log cheio, nada grava, nem a
    atualizacao. Foi o que parou a base do cliente em 26/10/2026, e o DBA nao
    tinha como liberar. No modo SIMPLE o log se reaproveita sozinho; sem
    backup do log, o FULL nao dava recuperacao nenhuma a mais, e o backup
    completo diario continua igual. A decisao e de quem instala. Em modo
    silencioso, a resposta e Nao: so avisa, como antes.

    Codigo 3 = o db-setup nao conseguiu o backup e PAROU antes de mexer no
    banco. O banco esta intacto, e a decisao de seguir sem copia de seguranca
    e do cliente, nao do instalador. Sem esta distincao, quem nao tem
    permissao de BACKUP DATABASE (comum quando o DBA entrega o banco pronto
    com db_owner) ficaria travado sem conseguir atualizar. Em modo silencioso,
    a resposta e Nao: a atualizacao do banco falha e os arquivos voltam. }
  LogSimple := 'perguntar';
  Backup := '1';
  { Sem ninguém para confirmar, a senha de um login que já existe não é
    trocada: outro servidor de aplicação pode estar usando esse login. }
  if ModoSilencioso then LoginExistente := 'manter' else LoginExistente := 'perguntar';
  try
    while True do begin
      RodarDbSetup(ArqLog, Backup, LogSimple, LoginExistente, Code);

      if (Code = 6) and (LoginExistente = 'perguntar') then begin
        if Caixa('O login "' + LoginApp + '" JÁ EXISTE neste SQL Server.' + #13#10 + #13#10 +
                 'Para o sistema usá-lo, o instalador precisa TROCAR A SENHA dele por uma nova, ' +
                 'gerada ao acaso e gravada só no arquivo de configuração deste servidor.' + #13#10 + #13#10 +
                 'Se OUTRO servidor de aplicação (outra instalação do sistema, um ambiente de ' +
                 'homologação) usa este mesmo login, ele PERDE A CONEXÃO com o banco no momento ' +
                 'da troca.' + #13#10 + #13#10 +
                 'Trocar a senha do login "' + LoginApp + '" agora?' + #13#10 + #13#10 +
                 'Nada foi alterado até aqui.',
                 mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDYES) = IDYES then begin
          LoginExistente := 'trocar';
          continue;
        end;
        { Não trocar. Na atualização o sistema segue com o login que já usa;
          na instalação não há login nenhum para ele usar: trata abaixo. }
        if not ComLoginDeInstalacao then begin
          LoginExistente := 'manter';
          continue;
        end;
      end

      else if (Code = 4) and (LogSimple = 'perguntar') then begin
        if Caixa('O banco de dados está no modo de recuperação FULL, mas ninguém faz o ' +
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
        continue;
      end

      else if (Code = 3) and (Backup = '1') then begin
        if Caixa('Não foi possível gerar o backup do banco antes de atualizá-lo.' + #13#10 + #13#10 +
                 UltimasLinhas(ArqLog, 8) + #13#10 +
                 'O banco ainda NÃO foi alterado.' + #13#10 + #13#10 +
                 'Continuar a atualização SEM a cópia de segurança? As alterações no banco ' +
                 'não têm como ser desfeitas depois.' + #13#10 + #13#10 +
                 'O recomendado é responder Não, resolver a permissão ou o espaço em disco, ' +
                 'e executar o instalador de novo.',
                 mbError, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then begin
          Status('Atualizando o banco sem backup...');
          Backup := '0';
          continue;
        end;
      end;

      break;
    end;
  finally
    { O login de instalação não fica no disco nem um minuto a mais. }
    if ArqCredSetup <> '' then begin
      DeleteFile(ArqCredSetup);
      ArqCredSetup := '';
    end;
  end;

  { Modo silencioso: o que ficou decidido sem ninguem vai para o log do setup. }
  if ModoSilencioso and (BlocoDoLog(ArqLog, '=== AVISO: LOGIN EXISTENTE MANTIDO ===') <> '') then
    Log('Login do banco: ' + BlocoDoLog(ArqLog, '=== AVISO: LOGIN EXISTENTE MANTIDO ==='));

  { Codigo 6 que sobrou = instalacao em que quem instala NAO quis trocar a
    senha do login que ja existe. O banco nao foi tocado, e o .env fica sem
    login: o servico nao sobe, e rodar o instalador de novo pede o login. }
  if Code = 6 then begin
    Avisado := True;
    Caixa('A senha do login "' + LoginApp + '" NÃO foi trocada, e o banco de dados não foi ' +
          'configurado.' + #13#10 + #13#10 +
          'O sistema foi instalado, mas ficou sem login para acessar o banco: o serviço NÃO ' +
          'será iniciado.' + #13#10 + #13#10 +
          'Para concluir, execute o instalador de novo, escolha "Atualizar a instalação ' +
          'existente" e, na tela do login de instalação:' + #13#10 +
          '    • informe o próprio "' + LoginApp + '" e a senha atual dele (nada é trocado; ele ' +
          'precisa ser db_owner do banco "' + NomeBanco + '"); ou' + #13#10 +
          '    • informe outro login de instalação e aceite a troca da senha.',
          mbError, MB_OK, IDOK);
  end;

  { Codigo 5 (1.4.28) = banco pronto, mas o login dedicado nao foi criado. Com
    login de instalacao o db-setup gravou no .env o login digitado, para o
    sistema subir, e a mensagem diz isso com todas as letras; na atualizacao
    comum o .env ficou como estava. So avisa. }
  if Code = 5 then begin
    if not ComLoginDeInstalacao then
      Caixa('A atualização foi feita, mas o login próprio do sistema ("' + LoginApp +
            '") não pôde ser criado:' + #13#10 + #13#10 +
            BlocoDoLog(ArqLog, '=== LOGIN DEDICADO NAO CRIADO ===') +
            'O sistema continua com o login atual, que tem controle total do SQL Server. Peça ao ' +
            'administrador do SQL Server para criar o login dedicado (manual de instalação, ' +
            'Anexo A) e trocá-lo no .env.', mbError, MB_OK, IDOK)
    else if LogDizSysadmin(ArqLog) then
      Caixa('ATENÇÃO: o banco foi configurado, mas o login próprio do sistema ("' +
            LoginApp + '") não pôde ser criado:' + #13#10 + #13#10 +
            BlocoDoLog(ArqLog, '=== LOGIN DEDICADO NAO CRIADO ===') +
            'O login "' + Trim(PagLogin.Values[0]) + '" ficou gravado no .env e é SYSADMIN: tem ' +
            'controle total do SQL Server. O sistema não deve rodar assim. Peça ao administrador ' +
            'do SQL Server para criar o login dedicado, com db_owner só no banco "' + NomeBanco +
            '" (manual de instalação, Anexo A), e troque-o no .env.', mbCriticalError, MB_OK, IDOK)
    else
      Caixa('O banco foi configurado, mas o login próprio do sistema ("' + LoginApp +
            '") não pôde ser criado:' + #13#10 + #13#10 +
            BlocoDoLog(ArqLog, '=== LOGIN DEDICADO NAO CRIADO ===') +
            'O sistema vai rodar com o login "' + Trim(PagLogin.Values[0]) + '", digitado na ' +
            'instalação, que ficou gravado no .env. Ele não deve ser sysadmin: o sistema só ' +
            'precisa de db_owner no banco "' + NomeBanco + '".', mbInformation, MB_OK, IDOK);
    Code := 0;
  end;

  BancoFalhou := (Code <> 0);

  { Banco MAIS NOVO que este pacote (1.4.22): aparece na tela, e nao so no
    registro. Vale com o banco pronto ou em falha — numa falha, costuma ser a
    causa. }
  if AvisoDeBancoMaisNovo(ArqLog) <> '' then
    Caixa('ATENÇÃO: o banco de dados está numa versão MAIS NOVA que a deste instalador ' +
          '({#AppVersion}).' + #13#10 + #13#10 +
          AvisoDeBancoMaisNovo(ArqLog) +
          'O sistema desta versão pode pedir ao banco algo que mudou de forma, e falhar longe ' +
          'daqui. O certo é instalar a versão do sistema que corresponde ao banco (a mais nova ' +
          'que já esteve instalada), ou restaurar o backup do banco feito antes da atualização ' +
          'para ela.', mbError, MB_OK, IDOK);

  if BancoFalhou and (not Avisado) then begin
    if PodeVoltar then
      { Atualizacao: ate a 1.4.32 o instalador so avisava e saia, com os
        arquivos novos no lugar e o servico parado — e rodar de novo regravava
        a copia da versao anterior com os arquivos novos. }
      OferecerVolta('A atualização do banco de dados falhou.' + #13#10 + #13#10 +
                    UltimasLinhas(ArqLog, 12) + #13#10 +
                    'Os arquivos do sistema já são os da versão {#AppVersion}, e o serviço está ' +
                    'parado. O registro completo está em:' + #13#10 + ArqLog)
    else if ComLoginDeInstalacao then
      { O login digitado NAO vai para o .env (ate a 1.4.32 ia, em texto puro e
        em geral sysadmin, legivel pela conta do servico). Terminar depois e
        rodar o instalador de novo: ele ve o .env sem login e pede o login. }
      Caixa('A configuração do banco de dados falhou.' + #13#10 + #13#10 +
            UltimasLinhas(ArqLog, 12) + #13#10 +
            'O sistema foi instalado, mas o serviço NÃO será iniciado enquanto isso não for ' +
            'resolvido. O login de instalação não foi gravado nesta máquina.' + #13#10 + #13#10 +
            'Depois de resolver, execute o instalador de novo e escolha "Atualizar a instalação ' +
            'existente": ele pede o login de instalação outra vez e termina a instalação.' + #13#10 + #13#10 +
            'O registro completo está em:' + #13#10 + ArqLog, mbError, MB_OK, IDOK)
    else
      Caixa('A atualização do banco de dados falhou.' + #13#10 + #13#10 +
            UltimasLinhas(ArqLog, 12) + #13#10 +
            'Os arquivos do sistema foram atualizados, mas o serviço NÃO será iniciado enquanto ' +
            'isso não for resolvido. Corrija a causa e execute o instalador de novo. O registro ' +
            'completo está em:' + #13#10 + ArqLog + #13#10 + #13#10 + TextoBackup, mbError, MB_OK, IDOK);
  end
  else if (not BancoFalhou) and (BlocoDoLog(ArqLog, '=== AVISO: LOGIN SYSADMIN ===') <> '') then
    Caixa('Atenção ao login do banco de dados.' + #13#10 + #13#10 +
          BlocoDoLog(ArqLog, '=== AVISO: LOGIN SYSADMIN ==='), mbInformation, MB_OK, IDOK);

  if (not BancoFalhou) and (AvisoDeLogDeTransacoes(ArqLog) <> '') then
    { So avisa: a instalacao seguiu. A escolha do modo de recuperacao e do DBA. }
    Caixa('Atenção ao log de transações do banco de dados.' + #13#10 + #13#10 +
          AvisoDeLogDeTransacoes(ArqLog) +
          'Veja "Backup do log de transações" no manual de instalação.',
          mbInformation, MB_OK, IDOK);
end;

procedure ConfigurarServico();
var
  App: String;
  i: Integer;
begin
  App := ExpandConstant('{app}');

  { --- O serviço só é removido e recriado quando NÃO é o desta pasta ---------
    Até a 1.4.32 era removido e recriado em toda atualização. Com o console de
    Serviços (services.msc) aberto, o Windows só MARCA o serviço para exclusão
    e a recriação falha — e o cliente ficava sem serviço nenhum, sem oferta de
    volta. Agora o serviço que já aponta para esta pasta (toda atualização de
    uma instalação feita pelo setup.exe) é só reconfigurado com "nssm set".

    Recriar continua sendo o caminho quando o serviço é de outro lugar — o da
    instalação manual com o NSSM em outra pasta, por exemplo: "nssm install"
    por cima falha, e o serviço continuaria apontando para a instalação velha. }
  if ServicoExiste(SERVICO) and (not ServicoDestaPasta) then begin
    Status('Recriando o serviço do Windows...');
    Log('Servico: o existente nao e o desta pasta; removendo para recriar.');
    RemoverServico(SERVICO, App);
    for i := 1 to 10 do begin
      if not ServicoExiste(SERVICO) then break;
      Sleep(500);
    end;
  end;

  if not ServicoExiste(SERVICO) then begin
    Status('Instalando o serviço do Windows...');
    if not CriarServico then begin
      ServicoFalhou := True;
      if PodeVoltar then
        OferecerVolta('A nova versão foi instalada, mas o serviço do Windows "' + SERVICO +
                      '" não pôde ser criado.' + #13#10 + #13#10 +
                      'A causa mais comum é o console de Serviços (services.msc) aberto: feche-o ' +
                      'antes de responder.')
      else
        Caixa('Não foi possível criar o serviço do Windows "' + SERVICO + '".' + #13#10 + #13#10 +
              'Se o console de Serviços do Windows (services.msc) estiver aberto, feche-o e ' +
              'execute o instalador de novo.', mbError, MB_OK, IDOK);
      exit;
    end;
  end else
    Status('Atualizando a configuração do serviço do Windows...');

  AjustarServico;

  if BancoFalhou then begin
    Status('Serviço instalado, mas não iniciado (banco pendente).');
    exit;
  end;

  Status('Iniciando o serviço...');
  if SubirServico then begin
    { Deu certo — banco pronto e o sistema RESPONDENDO: a copia de volta nao
      precisa ficar ocupando disco na maquina do cliente. O backup do BANCO
      fica — esse e o que importa. }
    DelTree(App + '\' + PASTA_ROLLBACK, True, True, True);
  end else begin
    ServicoFalhou := True;
    if PodeVoltar then
      OferecerVolta('A nova versão foi instalada, mas o sistema não ficou no ar depois de o serviço "' +
                    SERVICO + '" ser iniciado: ' + MotivoSaude + '.' + #13#10 + #13#10 +
                    'O motivo costuma estar em:' + #13#10 + App + '\logs\servico-err.log')
    else
      Caixa('O serviço "' + SERVICO + '" foi instalado e iniciado, mas o sistema não ficou no ar: ' +
            MotivoSaude + '.' + #13#10 + #13#10 +
            'O motivo costuma estar registrado em:' + #13#10 +
            App + '\logs\servico-err.log', mbError, MB_OK, IDOK);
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
  Novas, Env, Texto, Quebra: String;
  Linhas: TArrayOfString;
  Bruto: AnsiString;
  ForaDoPadrao, Mudou: Boolean;
  i, p: Integer;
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

  { Codificação (1.4.33). Até a 1.4.32 o instalador gravava o .env em ANSI e o
    Node o lia como UTF-8: toda linha com acento chegava errada ao sistema — os
    comentários, o que não faz diferença, e o SG_PASTA_TEMP de uma pasta de
    instalação com acento, o que faz. O arquivo é lido linha a linha (a que
    não é UTF-8 válido é ANSI) e, havendo o que mudar, regravado INTEIRO em
    UTF-8 sem BOM, no mesmo arquivo, que mantém as permissões. Chaves e
    valores continuam os mesmos; só muda a forma de gravar os acentos. }
  if not LoadStringFromFile(Env, Bruto) then begin
    Log('.env: nao foi possivel ler ' + Env + '; nada foi complementado.');
    exit;
  end;
  if not LerLinhasTextoEx(Env, Linhas, ForaDoPadrao) then exit;
  Mudou := ForaDoPadrao;

  { SG_PASTA_TEMP que já foi estragado (o db-setup regravava o arquivo lendo o
    ANSI como UTF-8, e o acento virava o caractere de substituição): o valor
    certo é conhecido, é a pasta tmp\ desta instalação. É a única chave
    existente que a atualização corrige, e só nesse caso. }
  for i := 0 to GetArrayLength(Linhas) - 1 do begin
    p := Pos('=', Linhas[i]);
    if p > 0 then
      if CompareText(Trim(Copy(Linhas[i], 1, p - 1)), 'SG_PASTA_TEMP') = 0 then
        if Pos(#$FFFD, Linhas[i]) > 0 then begin
          Linhas[i] := 'SG_PASTA_TEMP=' + ExpandConstant('{app}\tmp');
          Mudou := True;
          Log('.env: SG_PASTA_TEMP estava com o acento corrompido; corrigido para ' +
              ExpandConstant('{app}\tmp'));
        end;
  end;

  if (Novas = '') and (not Mudou) then exit;

  Status('Complementando a configuração...');
  { Mantém o tipo de quebra de linha que o arquivo já usa. }
  Quebra := #13#10;
  if (Length(Bruto) > 0) and (Pos(#13#10, Bruto) = 0) then Quebra := #10;
  Texto := '';
  for i := 0 to GetArrayLength(Linhas) - 1 do
    Texto := Texto + Linhas[i] + Quebra;
  if Novas <> '' then begin
    if Quebra <> #13#10 then StringChangeEx(Novas, #13#10, Quebra, True);
    Texto := Texto + Quebra +
             '# --- acrescentado pela atualização para a versão {#AppVersion} ---' + Quebra +
             Novas;
  end;
  if ForaDoPadrao then
    Log('.env: tinha linhas em ANSI (ou BOM); regravado em UTF-8.');
  if not GravarTextoUtf8(Env, Texto) then begin
    { Devolve o que estava: o .env tem a senha do banco e a chave dos segredos. }
    SaveStringToFile(Env, Bruto, False);
    Caixa('ATENÇÃO: não foi possível regravar o arquivo de configuração:' + #13#10 + Env + #13#10 + #13#10 +
          'O conteúdo anterior foi devolvido. Confira o arquivo (ele deve ter as linhas ' +
          'SQLSERVER_... e SG_CHAVE_SEGREDOS) e o espaço em disco antes de usar o sistema.',
          mbCriticalError, MB_OK, IDOK);
  end;
end;

{ Backup diário (1.2, issue #32): tarefa agendada do Windows que roda o
  backup-rotina.mjs às 02:00, como SYSTEM.

  Dois servidores com o mesmo banco (1.4.36): a tarefa é criada nas duas
  máquinas, e as duas disparam às 02:00. A rotina se acerta pelo banco (trava
  do SQL Server e o dia marcado em tarefas_avulsas): só uma faz o backup, e a
  outra sai com 0, sem erro. Assim, se uma das máquinas estiver fora, a outra
  faz. Isso só vale com o argumento --agendado, que a tarefa leva: rodado à
  mão, sem ele, o script sempre faz o backup.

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
          ExpandConstant('{app}\backup-rotina.mjs') + '\" --agendado';
  { --agendado (1.4.36): só a tarefa confere e marca no banco o "backup do
    dia", para duas máquinas não fazerem o mesmo backup; rodado à mão, sem o
    argumento, o backup-rotina.mjs sempre faz um backup. A atualização recria
    a tarefa (/F), e assim a de versões anteriores ganha o argumento. }
  Exec(ExpandConstant('{sys}\schtasks.exe'),
       '/Create /F /TN "' + TAREFA_BACKUP + '" /SC DAILY /ST 02:00 /RU SYSTEM /RL HIGHEST ' +
       '/TR "' + Acao + '"',
       '', SW_HIDE, ewWaitUntilTerminated, Code);
  if Code <> 0 then
    Caixa('Não foi possível agendar o backup diário do banco (código ' +
          IntToStr(Code) + ').' + #13#10 + #13#10 +
          'O sistema foi instalado normalmente. O backup pode ser agendado depois ' +
          'pelo Agendador de Tarefas, rodando "node.exe backup-rotina.mjs --agendado" na ' +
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
    if Caixa('O nginx deste servidor publica o sistema, mas a configuração dele não tem ' +
              'ajustes que o sistema precisa:' + #13#10 + #13#10 +
              DescreverFaltas(Faltas) + #13#10 +
              'Arquivo: ' + ValorDe(Linhas, 'ARQUIVO') + #13#10 + #13#10 +
              'Aplicar agora?' + #13#10 + #13#10 +
              'O instalador guarda uma cópia de cada arquivo alterado, valida com "nginx -t" e ' +
              'recarrega o nginx sem derrubar ninguém. Se algo falhar, os arquivos voltam como ' +
              'estavam. Os outros sites do nginx não são alterados.',
              mbConfirmation, MB_YESNO, IDNO) = IDYES then begin
      Status('Ajustando o nginx...');
      if RodarScriptNginx('Aplicar', Res) and (ValorDe(Res, 'STATUS') = 'APLICADO') then begin
        Copias := ValorDe(Res, 'BACKUP');
        StringChangeEx(Copias, ';', #13#10, True);
        Caixa('Ajustes aplicados no nginx e recarregados.' + #13#10 + #13#10 +
              'Cópia dos arquivos originais:' + #13#10 + Copias, mbInformation, MB_OK, IDOK);
      end else
        Caixa('Não foi possível ajustar o nginx automaticamente. Nada foi alterado.' + #13#10 + #13#10 +
              ValorDe(Res, 'DETALHE') + #13#10 + #13#10 +
              'Os ajustes estão descritos em:' + #13#10 + Leia, mbError, MB_OK, IDOK);
    end else
      Caixa('Nada foi alterado no nginx.' + #13#10 + #13#10 +
            'Os ajustes estão descritos em:' + #13#10 + Leia + #13#10 + #13#10 +
            'Para aplicá-los depois, num PowerShell como Administrador:' + #13#10 +
            Comando + ' -Modo Aplicar', mbInformation, MB_OK, IDOK);
    exit;
  end;

  { Nenhum nginx local publica o sistema, mas a TI fechou a porta direta: o
    acesso passa por um proxy em OUTRO servidor, que daqui não dá para ver. }
  if ((Situacao = 'SEM_NGINX') or (Situacao = 'NAO_PUBLICA')) and EhAtualizar and AntServico and
     (not AntRegraFw) and (not UsaNginx) then
    Caixa('O acesso a este sistema parece passar por um proxy (nginx ou IIS) em ' +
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
        Caixa('Não foi possível restringir o acesso ao arquivo de configuração:' + #13#10 +
              ExpandConstant('{app}\.env') + #13#10 + #13#10 +
              'Por segurança ele NÃO foi preenchido, o banco não foi configurado e o serviço ' +
              'não será iniciado. Execute o instalador de novo, como Administrador.',
              mbCriticalError, MB_OK, IDOK);
        BancoFalhou := True;
      end;
    end;
    { Numa atualização, a falha do banco já oferece a volta à versão anterior
      (ConfigurarBanco). Quem aceitou tem o serviço de volta como estava: não
      há o que reconfigurar. }
    if not BancoFalhou then ConfigurarBanco;
    if AntAchou and ChkSenhaAdmin.Checked and not BancoFalhou then RedefinirSenhaAdmin;
    ConfigurarFirewall;
    if not VoltouVersao then ConfigurarServico;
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
    { Desinstalação silenciosa (é como o "instalar do zero" de um setup mais
      novo chama este desinstalador): sem ninguém para responder, o arquivo
      fica. Apagar é que não teria volta. }
    if FileExists(Env) and (not UninstallSilent) then begin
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
