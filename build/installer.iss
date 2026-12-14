; Установщик Cutfox (Inno Setup 6). Версия передаётся: iscc /DAppVer=0.1.0 build\installer.iss
#ifndef AppVer
  #define AppVer "0.0.0"
#endif
[Setup]
AppId={{6F0B7C2E-3A1D-4C59-9E7B-C07F0C5A11F7}
AppName=Cutfox
AppVersion={#AppVer}
AppPublisher=oxxcchannel-spec
AppPublisherURL=https://github.com/oxxcchannel-spec/cutfox
DefaultDirName={localappdata}\Programs\Cutfox
DefaultGroupName=Cutfox
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=Cutfox-Setup-{#AppVer}
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\Cutfox.exe
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
; старые файлы программы убираются, данные пользователя (%LOCALAPPDATA%\Cutfox) не трогаются
Type: filesandordirs; Name: "{app}\_internal"

[Files]
Source: "..\dist\Cutfox\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Cutfox"; Filename: "{app}\Cutfox.exe"
Name: "{userdesktop}\Cutfox"; Filename: "{app}\Cutfox.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Cutfox.exe"; Description: "{cm:LaunchProgram,Cutfox}"; Flags: nowait postinstall skipifsilent
Filename: "{app}\Cutfox.exe"; Flags: nowait; Check: WizardSilent
