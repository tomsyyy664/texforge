const fs = require('fs');
const path = require('path');
const os = require('os');

// Find the installed exe path
const appName = 'TeXForge';
const possiblePaths = [
  path.join(os.homedir(), 'AppData', 'Local', 'Programs', appName, `${appName}.exe`),
  path.join('C:\\Program Files', appName, `${appName}.exe`),
  path.join('C:\\Program Files (x86)', appName, `${appName}.exe`),
];

// Create VBS in dist folder and Desktop
const vbsContent = (exePath) => `Set objShell = CreateObject("WScript.Shell")
objShell.Run """${exePath}""", 0, False
`;

const desktopPath = path.join(os.homedir(), 'Desktop', 'TeXForge.vbs');
const distPath = path.join(__dirname, '..', 'dist', 'TeXForge.vbs');

// Write a generic one that tries common paths
const genericVbs = `Set objShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
userProfile = objShell.ExpandEnvironmentStrings("%USERPROFILE%")

paths = Array( _
  userProfile & "\\AppData\\Local\\Programs\\TeXForge\\TeXForge.exe", _
  "C:\\Program Files\\TeXForge\\TeXForge.exe", _
  "C:\\Program Files (x86)\\TeXForge\\TeXForge.exe" _
)

For Each p In paths
  If fso.FileExists(p) Then
    objShell.Run """" & p & """", 0, False
    WScript.Quit
  End If
Next

MsgBox "No se encontró TeXForge instalado. Por favor instala primero el .exe", 16, "TeXForge"
`;

try {
  fs.mkdirSync(path.dirname(distPath), { recursive: true });
  fs.writeFileSync(distPath, genericVbs);
  fs.writeFileSync(desktopPath, genericVbs);
  console.log('✓ TeXForge.vbs creado en dist/ y Escritorio');
} catch(e) {
  // Try just dist
  try {
    fs.writeFileSync(distPath, genericVbs);
    console.log('✓ TeXForge.vbs creado en dist/');
  } catch(e2) {
    console.log('No se pudo crear el launcher VBS:', e2.message);
  }
}
