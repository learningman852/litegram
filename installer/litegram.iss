#define AppName "LiteGram"
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{6F1C2B7E-4E3A-4C58-9C1D-7A2B8E5F3D10}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=LiteGram
DefaultDirName={localappdata}\Programs\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=..\dist
OutputBaseFilename=LiteGram-Setup
SetupIconFile=..\app\icon.ico
UninstallDisplayIcon={app}\LiteGram.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "zh"; MessagesFile: "ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加选项:"
Name: "autostart"; Description: "开机自动启动（最小化到托盘）"; GroupDescription: "附加选项:"; Flags: unchecked

[Files]
Source: "..\dist\LiteGram\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\LiteGram.exe"; AppUserModelID: "LiteGram.Desktop"
Name: "{group}\卸载 {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\LiteGram.exe"; AppUserModelID: "LiteGram.Desktop"; Tasks: desktopicon
Name: "{userstartup}\{#AppName}"; Filename: "{app}\LiteGram.exe"; Parameters: "--tray"; Tasks: autostart

[Run]
Filename: "{app}\LiteGram.exe"; Description: "启动 LiteGram"; Flags: nowait postinstall; Check: ShouldRun

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
function ShouldRun: Boolean;
var i: Integer;
begin
  Result := True;
  for i := 1 to ParamCount do
    if CompareText(ParamStr(i), '/NORUN') = 0 then Result := False;
end;
