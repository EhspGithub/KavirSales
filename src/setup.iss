[Setup]
SetupIconFile=kavir.ico
AppId=KavirSales
AppName=KavirSales
AppVersion={#Version}
DefaultDirName={localappdata}\Programs\KavirSales
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
OutputDir=..\dist
OutputBaseFilename=KavirSales-Windows-Electron-v{#Version}
Compression=lzma2/max
SolidCompression=yes
UninstallDisplayIcon={app}\KavirSales.exe
[Files]
Source: "..\dist\KavirSales-v{#Version}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\KavirSales"; Filename: "{app}\KavirSales.exe"
Name: "{autoprograms}\KavirSales Localhost"; Filename: "{app}\KavirSales.exe"; Parameters: "--web"
[Run]
Filename: "{app}\KavirSales.exe"; Flags: postinstall nowait skipifsilent
