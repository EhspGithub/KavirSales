[Setup]
AppId=KavirSales
AppName=KavirSales
AppVersion=0.4
DefaultDirName={localappdata}\Programs\KavirSales
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
OutputDir=..\dist
OutputBaseFilename=KavirSales-Setup
Compression=lzma2/fast
SolidCompression=yes
UninstallDisplayIcon={app}\KavirSales.exe
[Files]
Source: "..\dist\KavirSales-v4\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\KavirSales"; Filename: "{app}\KavirSales.exe"
Name: "{autoprograms}\KavirSales Localhost"; Filename: "{app}\KavirSales.exe"; Parameters: "--web"
[Run]
Filename: "{app}\KavirSales.exe"; Flags: postinstall nowait skipifsilent
