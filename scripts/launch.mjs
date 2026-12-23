// Lanceur Windows : démarre Claude Pilot en arrière-plan (aucune fenêtre à garder ouverte)
// et le relance tout seul s'il s'arrête par accident.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ME = fileURLToPath(import.meta.url), DIR = path.dirname(ME);
const PORT = Number(process.env.PORT || 4747), URL_ = `http://localhost:${PORT}`;
const wait = ms => new Promise(r => setTimeout(r, ms));

if (process.argv.includes('--watch')) {
  // Gardien : invisible, il surveille le serveur. Un arrêt normal (Réglages → Arrêter) sort avec le code 0.
  let fails = [], open = ['--open'];
  for (;;) {
    const code = await new Promise(r => {
      const p = spawn(process.execPath, [path.join(DIR, 'server.mjs'), ...open], { cwd: DIR, stdio: 'ignore', windowsHide: true });
      p.on('exit', r); p.on('error', () => r(1));
    });
    if (code === 0) process.exit(0);
    open = [];
    fails = [...fails.filter(t => Date.now() - t < 60000), Date.now()];
    if (fails.length >= 5) process.exit(1); // il ne démarre vraiment pas : on n'insiste pas
    await wait(1500);
  }
}

const ping = async () => { try { const j = await (await fetch(URL_ + '/ping', { signal: AbortSignal.timeout(1500) })).json(); return j.app === 'claude-pilot' ? j : null; } catch { return null; } };
const { version } = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8'));

// Une ancienne version tourne encore ? On la remplace, sauf si Claude est en plein travail.
const old = await ping();
if (old && old.version !== version) {
  try {
    const token = /PILOT_TOKEN = "([^"]+)"/.exec(await (await fetch(URL_)).text())[1], headers = { 'x-pilot-token': token, 'content-type': 'application/json' };
    const { runs } = await (await fetch(URL_ + '/api/runs', { headers })).json();
    if (!runs.length) { await fetch(URL_ + '/api/quit', { method: 'POST', headers, body: '{}' }); for (let i = 0; i < 20 && await ping(); i++) await wait(250); }
    else console.log('  Claude travaille encore : la nouvelle version sera prise au prochain lancement.');
  } catch {}
}

spawn(process.execPath, [ME, '--watch'], { cwd: DIR, detached: true, stdio: 'ignore', windowsHide: true }).unref();
let ok = false;
for (let i = 0; i < 40 && !ok; i++) { await wait(500); ok = !!(await ping()); }
if (!ok) { console.error('\n  Claude Pilot ne démarre pas. Relance ce fichier ; si le problème continue,\n  le journal est dans %APPDATA%\\Claude Pilot\\pilot.log\n'); process.exit(1); }
process.exit(0);
