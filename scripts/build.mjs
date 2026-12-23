// Fabrique les paquets à partager :
//   dist/Claude-Pilot-Mac.zip      → l'app « Claude Pilot.app » (à glisser dans Applications)
//   dist/Claude-Pilot-Windows.zip  → un dossier avec « Lancer Claude Pilot.cmd »
// Usage (sur un Mac) : node scripts/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const APP_FILES = ['server.mjs', 'package.json', 'public'];

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
const copyApp = dest => { for (const f of APP_FILES) fs.cpSync(path.join(ROOT, f), path.join(dest, f), { recursive: true }); };

// ---------- Mac : Claude Pilot.app ----------
const app = path.join(DIST, 'mac', 'Claude Pilot.app', 'Contents');
fs.mkdirSync(path.join(app, 'MacOS'), { recursive: true });
fs.mkdirSync(path.join(app, 'Resources'), { recursive: true });
copyApp(path.join(app, 'Resources', 'app'));
fs.copyFileSync(path.join(ROOT, 'assets', 'AppIcon.icns'), path.join(app, 'Resources', 'AppIcon.icns'));
fs.writeFileSync(path.join(app, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Claude Pilot</string>
  <key>CFBundleDisplayName</key><string>Claude Pilot</string>
  <key>CFBundleIdentifier</key><string>io.github.claude-pilot</string>
  <key>CFBundleVersion</key><string>${pkg.version}</string>
  <key>CFBundleShortVersionString</key><string>${pkg.version}</string>
  <key>CFBundleExecutable</key><string>claude-pilot</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
`);
const launcher = path.join(app, 'MacOS', 'claude-pilot');
fs.writeFileSync(launcher, `#!/bin/bash
# Lance le serveur Claude Pilot en arrière-plan et ouvre la page dans le navigateur.
DIR="$(cd "$(dirname "$0")/../Resources/app" && pwd)"
URL="http://localhost:\${PORT:-4747}"

# Déjà lancé : on ouvre juste la page
if curl -s -m 1 "$URL/ping" | grep -q claude-pilot; then open "$URL"; exit 0; fi

# Trouver Node.js (installeur officiel, Homebrew, nvm, Volta, fnm…)
NODE=""
for n in "$(command -v node 2>/dev/null)" /usr/local/bin/node /opt/homebrew/bin/node "$HOME/.volta/bin/node" \\
         "$HOME/.local/share/fnm/aliases/default/bin/node" $(ls -1d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | sort -rV); do
  if [ -n "$n" ] && [ -x "$n" ]; then NODE="$n"; break; fi
done
if [ -z "$NODE" ]; then
  osascript -e 'display dialog "Claude Pilot a besoin de Node.js (gratuit) pour fonctionner.\\n\\nInstalle la version LTS depuis nodejs.org, puis relance Claude Pilot." buttons {"Plus tard", "Ouvrir nodejs.org"} default button 2 with title "Claude Pilot" with icon caution' \\
            -e 'if button returned of result is "Ouvrir nodejs.org" then open location "https://nodejs.org/fr/download"' >/dev/null 2>&1
  exit 1
fi
MAJOR=$("$NODE" -p 'process.versions.node.split(".")[0]' 2>/dev/null)
if [ "\${MAJOR:-0}" -lt 18 ]; then
  osascript -e "display dialog \\"Claude Pilot a besoin de Node.js 18 ou plus récent (tu as la version $MAJOR).\\" buttons {\\"OK\\"} with title \\"Claude Pilot\\" with icon caution" >/dev/null 2>&1
  exit 1
fi

mkdir -p "$HOME/Library/Logs"
nohup "$NODE" "$DIR/server.mjs" --open >"$HOME/Library/Logs/Claude Pilot.log" 2>&1 &
`);
fs.chmodSync(launcher, 0o755);
if (process.platform === 'darwin') {
  // signature « ad hoc » : pas de certificat Apple, mais un paquet cohérent
  try { execFileSync('codesign', ['--force', '--deep', '-s', '-', path.join(DIST, 'mac', 'Claude Pilot.app')], { stdio: 'ignore' }); } catch {}
  execFileSync('ditto', ['-c', '-k', '--keepParent', path.join(DIST, 'mac', 'Claude Pilot.app'), path.join(DIST, 'Claude-Pilot-Mac.zip')]);
}

// ---------- Windows : dossier + lanceur .cmd ----------
const win = path.join(DIST, 'win', 'Claude Pilot');
copyApp(path.join(win, 'app'));
fs.copyFileSync(path.join(ROOT, 'assets', 'icon.ico'), path.join(win, 'app', 'icon.ico'));
fs.copyFileSync(path.join(ROOT, 'scripts', 'launch.mjs'), path.join(win, 'app', 'launch.mjs'));
const crlf = s => s.replace(/\r?\n/g, '\r\n');
fs.writeFileSync(path.join(win, 'Lancer Claude Pilot.cmd'), crlf(`@echo off
chcp 65001 >nul
title Claude Pilot
cd /d "%~dp0app"
where node >nul 2>nul
if errorlevel 1 goto nonode
echo   Demarrage de Claude Pilot...
node launch.mjs
if errorlevel 1 pause
exit /b

:nonode
echo.
echo   Claude Pilot a besoin de Node.js, gratuit, pour fonctionner.
echo   Installe la version LTS depuis https://nodejs.org puis relance ce fichier.
echo.
start "" "https://nodejs.org/fr/download"
pause
`));
fs.writeFileSync(path.join(win, 'Creer un raccourci sur le Bureau.cmd'), crlf(`@echo off
chcp 65001 >nul
set "TARGET=%~dp0Lancer Claude Pilot.cmd"
set "ICON=%~dp0app\\icon.ico"
powershell -NoProfile -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop') + '\\Claude Pilot.lnk'); $s.TargetPath = $env:TARGET; $s.IconLocation = $env:ICON; $s.WorkingDirectory = Split-Path $env:TARGET; $s.WindowStyle = 7; $s.Save()"
echo Raccourci Claude Pilot cree sur le Bureau.
pause
`));
fs.writeFileSync(path.join(win, 'LISEZMOI.txt'), crlf(`Claude Pilot pour Windows
=========================

Il faut avoir installé :
  - Claude Code (https://claude.com/claude-code), connecté à ton compte ;
  - Node.js 18 ou plus récent (https://nodejs.org, version LTS).

Pour l'utiliser :
  1. Décompresse ce dossier où tu veux (par exemple dans Documents).
  2. Double-clique « Creer un raccourci sur le Bureau.cmd » (une seule fois).
  3. Ensuite, ouvre « Claude Pilot » depuis le Bureau : le tableau de bord s'ouvre dans ton navigateur.
     Claude Pilot tourne ensuite en arrière-plan : aucune fenêtre à garder ouverte.
     Pour l'arrêter : Réglages > Arrêter.

En cas de souci, le journal est ici : %APPDATA%\\Claude Pilot\\pilot.log

Si Windows affiche « Windows a protégé votre ordinateur » :
  clique « Informations complémentaires » puis « Exécuter quand même ».

Tout reste sur ton ordinateur : Claude Pilot n'est accessible que depuis cet ordinateur.
`));
// zip compatible Windows (la commande zip existe sur Mac et Linux)
execFileSync('zip', ['-r', '-q', '-X', path.join(DIST, 'Claude-Pilot-Windows.zip'), 'Claude Pilot'], { cwd: path.join(DIST, 'win') });

for (const f of fs.readdirSync(DIST).filter(f => f.endsWith('.zip'))) {
  console.log(`  ${f}  (${(fs.statSync(path.join(DIST, f)).size / 1024).toFixed(0)} Ko)`);
}
