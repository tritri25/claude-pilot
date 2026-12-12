// Publie une mise à jour : commit + push, fabrique les paquets et crée la release GitHub.
// Usage : npm run release -- "Message du commit"
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', ...opts });
const out = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const tag = 'v' + version;
const message = process.argv.slice(2).join(' ') || `Claude Pilot ${version}`;

if (out('git', ['status', '--porcelain'])) {
  run('git', ['add', '-A']);
  run('git', ['commit', '-q', '-m', message]);
}
run('git', ['push', '-q']);
run('node', ['scripts/build.mjs']);
const zips = ['dist/Claude-Pilot-Mac.zip', 'dist/Claude-Pilot-Windows.zip'];
let exists = true;
try { out('gh', ['release', 'view', tag]); } catch { exists = false; }
if (exists) run('gh', ['release', 'upload', tag, ...zips, '--clobber']);
else run('gh', ['release', 'create', tag, ...zips, '--title', `Claude Pilot ${version}`, '--notes', message.split('\n\nCo-Authored-By')[0] + '\n\nInstallation : voir le README.']);
console.log(`\n  Publié : ${tag}`);
