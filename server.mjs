// Claude Pilot — serveur local du dashboard Claude Code.
// Lit tes sessions Claude Code (~/.claude/projects + app desktop), ta conso réelle,
// et lance Claude Code en arrière-plan pour discuter depuis le dashboard.
// Aucune dépendance : `node server.mjs` puis http://localhost:4747

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const PROJECTS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude'), 'projects');
// Dossier de l'app Claude (desktop) : sessions de l'app et relevés de limites
const APP = process.env.CLAUDE_APP_DIR || (IS_WIN ? path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'Claude')
  : IS_MAC ? path.join(HOME, 'Library', 'Application Support', 'Claude') : path.join(HOME, '.config', 'Claude'));
// Données du dashboard (épingles, titres, cache) : dossier « data » à côté du code en développement,
// sinon dans le dossier utilisateur pour que l'app installée n'écrive jamais dans son propre paquet.
const USER_DATA = IS_WIN ? path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'Claude Pilot')
  : IS_MAC ? path.join(HOME, 'Library', 'Application Support', 'Claude Pilot') : path.join(HOME, '.config', 'claude-pilot');
const DATA = process.env.PILOT_DATA || (fs.existsSync(path.join(ROOT, 'data')) ? path.join(ROOT, 'data') : USER_DATA);
const OPEN_BROWSER = process.argv.includes('--open');
const PORT = Number(process.env.PORT || 4747);
const VERSION = readJSON(path.join(ROOT, 'package.json'), {}).version || '';
const TOKEN = crypto.randomBytes(18).toString('hex');
let USER_FIRST = '';
if (IS_MAC) try { USER_FIRST = (await new Promise(r => execFile('id', ['-F'], (e, out) => r(e ? '' : out)))).trim().split(/\s+/)[0]; } catch {}
if (!USER_FIRST) { const u = os.userInfo().username; USER_FIRST = u.charAt(0).toUpperCase() + u.slice(1); }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

fs.mkdirSync(DATA, { recursive: true });
const STATE_FILE = path.join(DATA, 'state.json');
const CACHE_FILE = path.join(DATA, 'cache.json');

// ---------- état (épingles, profil, préférences) ----------
const defaultState = { pins: [], profile: 'equilibre', lastCwd: '', permissionMode: 'auto', showArchived: false, titles: {}, unpins: [], docDirs: {}, customRoutes: {}, autoCompact: 250000, userTasks: [], sync: {} };
let state = { ...defaultState, ...readJSON(STATE_FILE, {}) };
function saveState() { writeSafe(STATE_FILE, JSON.stringify(state, null, 2)); }
// Écrit à côté puis remplace : le fichier n'est jamais à moitié écrit. Sous Windows un antivirus peut
// verrouiller le fichier un instant : on écrit alors directement, et un échec n'arrête jamais le serveur.
function writeSafe(file, text) {
  const tmp = file + '.tmp';
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }
  catch { try { fs.writeFileSync(file, text); } catch (e) { log('écriture impossible', file, e.message); } }
}
// Journal (pilot.log dans le dossier de données) : pour comprendre une coupure après coup. Jamais le contenu des messages.
function log(...a) {
  const f = path.join(DATA, 'pilot.log');
  try { if (fs.statSync(f).size > 1e6) fs.renameSync(f, f + '.old'); } catch {}
  try { fs.appendFileSync(f, new Date().toISOString() + ' ' + a.join(' ') + '\n'); } catch {}
}
// Une erreur isolée (fichier verrouillé, programme fermé trop tôt…) ne doit pas couper les conversations en cours
process.on('uncaughtException', e => log('erreur', e?.stack || e));
process.on('unhandledRejection', e => log('erreur', e?.stack || e));

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

// ---------- binaire Claude Code ----------
// Prend la version la plus récente entre celle du PATH et celle livrée avec l'app desktop.
function findClaudeBin() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const candidates = [];
  const bundled = path.join(APP, 'claude-code');
  try {
    const exe = IS_WIN ? 'claude.exe' : 'claude';
    for (const v of fs.readdirSync(bundled)) {
      if (!/^\d+\.\d+/.test(v)) continue;
      // selon les versions : <v>/claude, <v>/<id>/claude ou <v>/<id>/claude.app/Contents/MacOS/claude
      const dirs = [path.join(bundled, v), ...safeReaddir(path.join(bundled, v)).map(d => path.join(bundled, v, d))];
      for (const d of dirs) for (const p of [path.join(d, exe), path.join(d, 'claude.app', 'Contents', 'MacOS', 'claude')]) {
        try { if (fs.statSync(p).isFile()) { candidates.push({ p, v }); break; } } catch {}
      }
    }
  } catch {}
  const known = IS_WIN
    ? [path.join(HOME, '.local', 'bin', 'claude.exe'), path.join(process.env.APPDATA || '', 'npm', 'claude.cmd'), path.join(HOME, '.claude', 'local', 'claude.exe')]
    : ['/usr/local/bin/claude', '/opt/homebrew/bin/claude', path.join(HOME, '.local/bin/claude'), path.join(HOME, '.claude/local/claude')];
  // et ce que le PATH connaît
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const n of IS_WIN ? ['claude.exe', 'claude.cmd'] : ['claude']) known.push(path.join(dir, n));
  }
  for (const p of known) {
    if (fs.existsSync(p)) candidates.push({ p, v: '0' });
  }
  const cmp = (a, b) => {
    const x = a.split('.').map(Number), y = b.split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    return 0;
  };
  candidates.sort((a, b) => cmp(b.v, a.v));
  return candidates[0]?.p || (IS_WIN ? 'claude.exe' : 'claude');
}
// Sous Windows, une installation npm donne un « claude.cmd » : on lance directement son script Node
// (lancer un .cmd demanderait un shell, et donc de protéger chaque argument).
function claudeCommand(args) {
  // L'app Claude met Claude Code à jour et efface l'ancienne version : on recherche le bon programme à chaque lancement
  CLAUDE_BIN = findClaudeBin();
  if (IS_WIN && /\.(cmd|bat)$/i.test(CLAUDE_BIN)) {
    // le .cmd indique le vrai programme : « %dp0%\\node_modules\\…\\cli.js » ou « …\\claude.exe » selon les versions
    let shim = ''; try { shim = fs.readFileSync(CLAUDE_BIN, 'utf8'); } catch {}
    for (const m of shim.matchAll(/%(?:~dp0|dp0%)\\?([^"%\r\n]+\.(?:exe|[cm]?js))/gi)) {
      const target = path.join(path.dirname(CLAUDE_BIN), m[1]);
      if (/(^|[\\/])node\.exe$/i.test(target) || !fs.existsSync(target)) continue;
      return /\.exe$/i.test(target) ? [target, args] : [process.execPath, [target, ...args]];
    }
  }
  return [CLAUDE_BIN, args];
}
let CLAUDE_BIN = findClaudeBin();

// Environnement propre : on retire ce qui viendrait d'une session Claude parente.
function cleanEnv() {
  const env = { ...process.env };
  const nested = 'CLAUDECODE' in env;
  for (const k of Object.keys(env)) {
    // réglages de l'utilisateur, pas d'une session parente : Git Bash (obligatoire sous Windows) et connexion longue durée
    if (k === 'CLAUDE_CODE_GIT_BASH_PATH' || (k === 'CLAUDE_CODE_OAUTH_TOKEN' && !nested)) continue;
    if (k.startsWith('CLAUDE_CODE_') || k.startsWith('CLAUDE_AGENT_') || k === 'CLAUDECODE' || k === 'ANTHROPIC_BASE_URL' || k === 'CLAUDE_PID' || k === 'CLAUDE_EFFORT' || k === 'AI_AGENT') delete env[k];
  }
  const extra = IS_WIN ? [path.join(HOME, '.local', 'bin')] : ['/usr/local/bin', '/opt/homebrew/bin', path.join(HOME, '.local/bin')];
  const key = Object.keys(env).find(k => k.toUpperCase() === 'PATH') || 'PATH';
  env[key] = [env[key], ...extra].filter(Boolean).join(path.delimiter);
  return env;
}

// ---------- index des sessions ----------
const SCAN_VERSION = 5; // à incrémenter si la lecture des transcripts change
let cache = readJSON(CACHE_FILE, {}); // filePath -> { mtimeMs, size, stats }
let scan = { running: false, done: 0, total: 0 };
let desktopById = new Map();
let recentFolders = [];

function readDesktopRecords() {
  const map = new Map();
  const root = path.join(APP, 'claude-code-sessions');
  let recents = [];
  try {
    for (const acc of fs.readdirSync(root)) {
      for (const org of safeReaddir(path.join(root, acc))) {
        const dir = path.join(root, acc, org);
        for (const f of safeReaddir(dir)) {
          if (!f.startsWith('local_') || !f.endsWith('.json')) continue;
          const r = readJSON(path.join(dir, f), null);
          if (!r || !r.cliSessionId) continue;
          const prev = map.get(r.cliSessionId);
          if (prev && (prev.lastActivityAt || 0) > (r.lastActivityAt || 0)) continue;
          map.set(r.cliSessionId, {
            desktopId: r.sessionId, title: r.title, cwd: r.cwd, createdAt: r.createdAt,
            lastActivityAt: r.lastActivityAt, model: r.model, effort: r.effort,
            archived: !!r.isArchived, starred: !!r.isStarred, permissionMode: r.permissionMode,
          });
          if (Array.isArray(r.scratchPromptRecents) && (r.lastActivityAt || 0) > (recents.t || 0)) {
            recents = r.scratchPromptRecents.slice(); recents.t = r.lastActivityAt;
          }
        }
      }
    }
  } catch {}
  desktopById = map;
  recentFolders = Array.from(recents);
}
function safeReaddir(d) { try { return fs.readdirSync(d); } catch { return []; } }

function listTranscriptFiles() {
  const out = [];
  for (const proj of safeReaddir(PROJECTS)) {
    const dir = path.join(PROJECTS, proj);
    for (const f of safeReaddir(dir)) {
      if (!f.endsWith('.jsonl')) continue;
      const id = f.slice(0, -6);
      if (!UUID.test(id)) continue;
      const file = path.join(dir, f);
      try { const st = fs.statSync(file); out.push({ id, file, proj, mtimeMs: st.mtimeMs, size: st.size }); } catch {}
    }
  }
  return out;
}

// Type de la ligne : en tête pour les métadonnées, plus loin pour user/assistant/system.
function lineType(line) {
  if (line.startsWith('{"type":"')) { const e = line.indexOf('"', 9); return line.slice(9, e); }
  if (line.includes('"type":"assistant","uuid"')) return 'assistant';
  if (line.includes('"type":"system","subtype"')) return 'system';
  if (line.includes('"type":"user",')) return 'user';
  return null;
}

const RX = {
  model: /"model":"(claude-[^"]+)"/,
  usage: /"usage":\{"input_tokens":(\d+),"cache_creation_input_tokens":(\d+),"cache_read_input_tokens":(\d+),"output_tokens":(\d+)/,
  cwd: /"cwd":"((?:[^"\\]|\\.)*)"/,
  ts: /"timestamp":"([^"]+)"/,
  effort: /"effort":"([a-z]+)"/,
};

// Un message avec une image pèse des centaines de ko : on retire l'image avant de lire le texte
const noImages = line => line.length > 100000 ? line.replace(/"data":"[A-Za-z0-9+/=]{1000,}"/g, '"data":""') : line;

// Lit un transcript ligne par ligne sans tout parser (certains font près d'1 Go).
async function scanTranscript(file) {
  const s = {
    cwd: '', firstTs: null, lastTs: null, title: '', aiTitle: '', firstPrompt: '', lastPrompt: '',
    prompts: 0, cost: null, modelUsage: null, linesAdded: 0, linesRemoved: 0, durationMs: 0,
    ctx: 0, lastModel: '', tokens: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }, models: {}, compactions: 0,
  };
  // Le dossier de la conversation est celui où elle a été lancée (il donne son nom au dossier du transcript), pas ceux où Claude est passé en travaillant (cd /tmp/…)
  const dir = path.basename(path.dirname(file)).slice(0, 200);
  const setCwd = c => { s.lastCwd = c; if (!s.cwd || c.replace(/[^a-zA-Z0-9]/g, '-').slice(0, 200) === dir) s.cwd = c; };
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    const t = lineType(line);
    if (!t) continue;
    if (t === 'assistant') {
      if (line.includes('"isSidechain":true')) continue;
      const u = RX.usage.exec(line);
      const m = RX.model.exec(line);
      const model = m ? m[1] : '';
      if (u && model && model !== '<synthetic>') {
        const [i, cw, cr, o] = u.slice(1).map(Number);
        s.tokens.in += i; s.tokens.cacheWrite += cw; s.tokens.cacheRead += cr; s.tokens.out += o;
        s.ctx = i + cw + cr + o; s.lastModel = model;
        s.models[model] = (s.models[model] || 0) + 1;
      }
      const ts = lastMatch(line, /"timestamp":"([^"]+)"/g); if (ts) { s.lastTs = ts; if (!s.firstTs) s.firstTs = ts; }
      const c = RX.cwd.exec(line); if (c) setCwd(unescapeJson(c[1]));
    } else if (t === 'user') {
      const c = RX.cwd.exec(line); if (c) setCwd(unescapeJson(c[1]));
      const ts = lastMatch(line, /"timestamp":"([^"]+)"/g); if (ts) { s.lastTs = ts; if (!s.firstTs) s.firstTs = ts; }
      if (line.includes('"isSidechain":true') || line.includes('"tool_result"') || line.includes('"isMeta":true')) continue;
      if (line.includes('"isCompactSummary":true')) { s.compactions++; continue; }
      const l = noImages(line); if (l.length > 300000) { s.prompts++; continue; }
      let o; try { o = JSON.parse(l); } catch { continue; }
      const text = userText(o.message?.content);
      if (!text || eventTag(text)) continue;
      s.prompts++;
      if (!s.firstPrompt) s.firstPrompt = text.slice(0, 200);
    } else if (t === 'cost-state') {
      try {
        const o = JSON.parse(line);
        s.cost = o.totalCostUSD; s.modelUsage = o.modelUsage; s.linesAdded = o.totalLinesAdded || 0;
        s.linesRemoved = o.totalLinesRemoved || 0; s.durationMs = o.totalAPIDuration || 0;
      } catch {}
    } else if (t === 'custom-title') {
      try { s.title = JSON.parse(line).customTitle || s.title; } catch {}
    } else if (t === 'ai-title') {
      try { const o = JSON.parse(line); s.aiTitle = o.aiTitle || o.title || s.aiTitle; } catch {}
    } else if (t === 'last-prompt') {
      try { s.lastPrompt = (JSON.parse(line).lastPrompt || '').slice(0, 200); } catch {}
    } else if (t === 'relocated') {
      try { const o = JSON.parse(line); if (o.relocatedCwd) s.cwd = o.relocatedCwd; } catch {}
    } else if (t === 'system' && line.includes('"compact_boundary"')) {
      s.compactions++; s.ctx = +(/"postTokens":(\d+)/.exec(line)?.[1] || 0); // sinon l'ancienne taille resterait affichée jusqu'au message suivant
    }
  }
  return s;
}
function lastMatch(str, rx) { let m, last = null; while ((m = rx.exec(str))) last = m[1]; return last; }
function unescapeJson(s) { try { return JSON.parse('"' + s + '"'); } catch { return s; } }

// Messages automatiques (notifications de tâches, évènements de l'app) : pas tapés par toi.
function eventTag(text) {
  const m = /^<([a-z][a-z-]*)>([\s\S]*)<\/\1>$/.exec(text.trim());
  if (!m) return null;
  const sum = /<summary>([\s\S]*?)<\/summary>/.exec(m[2]);
  return '🔔 ' + (sum ? sum[1].trim().slice(0, 140) : m[1].replace(/-/g, ' '));
}

function userText(content) {
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) text = content.filter(b => b.type === 'text').map(b => b.text).join('\n');
  text = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<(local-command-[a-z]+|command-[a-z]+)>[\s\S]*?<\/\1>/g, m => {
      const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(m); return name ? name[1] : '';
    })
    .replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/g, '[texte collé]')
    .trim();
  if (Array.isArray(content) && content.some(b => b.type === 'image')) text = (text ? text + '\n' : '') + '[image]';
  return text;
}

async function runScan() {
  if (scan.running) return;
  scan.running = true;
  try {
    readDesktopRecords();
    const files = listTranscriptFiles();
    const todo = files.filter(f => { const c = cache[f.file]; return !c || c.v !== SCAN_VERSION || c.mtimeMs !== f.mtimeMs || c.size !== f.size; });
    scan.total = todo.length; scan.done = 0;
    // les plus récents d'abord, pour que l'accueil se remplisse vite
    todo.sort((a, b) => b.mtimeMs - a.mtimeMs);
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const f = todo[i++];
        try { cache[f.file] = { v: SCAN_VERSION, mtimeMs: f.mtimeMs, size: f.size, stats: await scanTranscript(f.file) }; } catch {}
        scan.done++;
        if (scan.done % 20 === 0) fs.writeFile(CACHE_FILE, JSON.stringify(cache), () => {});
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    for (const k of Object.keys(cache)) if (!files.some(f => f.file === k)) delete cache[k];
    fs.writeFile(CACHE_FILE, JSON.stringify(cache), () => {});
  } finally { scan.running = false; }
}

const TMP = os.tmpdir().replace(/\\/g, '/').toLowerCase();
function isScratch(cwd) {
  if (!cwd) return true;
  const c = cwd.replace(/\\/g, '/');
  return c.includes('/scratch-workspaces/') || /^\/(private\/)?(tmp|var\/folders)\//.test(c) || c.toLowerCase().startsWith(TMP + '/');
}

const rootOk = cwd => !!cwd && path.resolve(cwd) !== HOME && path.resolve(cwd) !== path.parse(cwd).root && path.resolve(cwd).length > 3;
function buildSessions() {
  docCounts = countDocs();
  const files = listTranscriptFiles();
  const roots = new Set();
  const out = [];
  const seen = new Set();
  for (const f of files) {
    const c = cache[f.file]?.stats;
    const d = desktopById.get(f.id);
    if (!c && !d) continue;
    if (c && c.prompts === 0 && !c.ctx && !d) continue; // vraiment vide
    seen.add(f.id);
    const s = merge(f.id, f, c, d);
    for (const r of [s.cwd, c?.lastCwd]) if (rootOk(r) && (r === s.cwd || !isPrivate(r))) roots.add(r); // fichiers visibles aussi dans le dernier dossier où Claude a travaillé
    out.push(s);
  }
  // tout juste lancée (ou arrêtée avant d'avoir été enregistrée) : visible quand même
  for (const r of runs.values()) if (r.sessionId && !seen.has(r.sessionId)) { seen.add(r.sessionId); out.push(merge(r.sessionId, null, null, { cwd: r.cwd, title: r.prompt.slice(0, 80), createdAt: r.startedAt, lastActivityAt: r.startedAt })); }
  viewRoots = roots;
  return out.filter(s => state.showArchived || !s.archived).sort((a, b) => b.lastActivity - a.lastActivity);
}

function merge(id, f, c, d) {
  const cwd = d?.cwd || c?.cwd || '';
  const lastTs = c?.lastTs ? Date.parse(c.lastTs) : 0;
  const title = state.titles?.[id] || d?.title || c?.title || c?.aiTitle || c?.firstPrompt || 'Session sans titre';
  return {
    id, title: title.replace(/\s+/g, ' ').slice(0, 140), cwd,
    folder: isScratch(cwd) ? 'Sans dossier' : path.basename(cwd),
    scratch: isScratch(cwd),
    source: d ? 'desktop' : 'cli',
    lastActivity: Math.max(d?.lastActivityAt || 0, lastTs || 0, f ? Math.min(f.mtimeMs, Date.now()) : 0),
    createdAt: d?.createdAt || (c?.firstTs ? Date.parse(c.firstTs) : 0),
    model: c?.lastModel || d?.model || '', effort: d?.effort || '',
    permissionMode: d?.permissionMode || '',
    archived: !!d?.archived,
    // épinglée ici, ou étoilée dans l'app Claude (sauf si on l'a désépinglée ici)
    docsKey: sessionDocsKey(id), docsCount: docCounts.get(sessionDocsKey(id)) || 0,
    running: [...runs.values()].some(r => !r.ended && r.sessionId === id)
      || (!!f && Date.now() - f.mtimeMs < 30000 && ![...runs.values()].some(r => r.ended && r.sessionId === id && Date.now() - r.endedAt < 60000)),
    pinned: state.pins.includes(id) || (!!d?.starred && !(state.unpins || []).includes(id)),
    prompts: c?.prompts || 0, lastPrompt: c?.lastPrompt || '',
    ctx: c?.ctx || 0, compactions: c?.compactions || 0,
    cost: c?.cost ?? null, modelUsage: c?.modelUsage || null, tokens: c?.tokens || null,
    linesAdded: c?.linesAdded || 0, linesRemoved: c?.linesRemoved || 0,
    sizeMB: f ? +(f.size / 1e6).toFixed(1) : 0,
    running: [...runs.values()].some(r => r.sessionId === id && !r.ended),
    indexed: !!c,
  };
}

// ---------- messages d'une session (lecture en flux, on garde la fin) ----------
async function readMessages(id, limit = 400, before = 0) {
  const f = listTranscriptFiles().find(x => x.id === id);
  if (!f) return [];
  const items = [];
  // Le compactage automatique (rangement dans Essentiel.md puis /compact) n'est pas montré : on cache tout jusqu'au vrai message suivant
  let hide = false;
  const push = it => { if (hide) return; items.push(it); if (items.length > limit * 1.5) items.splice(0, items.length - limit); };
  const rl = readline.createInterface({ input: fs.createReadStream(f.file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    const added = line.includes('"type":"queued_command"') && line.includes('"type":"attachment"'); // consigne ajoutée pendant un travail
    const t = added ? 'added' : lineType(line);
    if (!added && t !== 'user' && t !== 'assistant' && t !== 'system') continue;
    if (line.includes('"isSidechain":true')) continue;
    if (before && Date.parse(/"timestamp":"([^"]+)"/.exec(line)?.[1] || '') >= before) break; // le travail en cours est affiché en direct
    if (added) {
      try { const a = JSON.parse(noImages(line)).attachment; const text = a?.type === 'queued_command' && a.commandMode === 'prompt' && userText(a.prompt); if (text && !eventTag(text)) { hide = false; push({ role: 'user', text: text.slice(0, 8000) }); } } catch {}
      continue;
    }
    if (t === 'system') continue;
    if (t === 'user') {
      if (line.includes('"tool_result"') || line.includes('"isMeta":true')) continue;
      if (line.includes('"isCompactSummary":true')) continue;
      const l = noImages(line); if (l.length > 400000) continue;
      let o; try { o = JSON.parse(l); } catch { continue; }
      const text = userText(o.message?.content);
      const ev = eventTag(text);
      if (text) hide = text.startsWith('Le contexte de cette conversation devient long, elle va être compactée.') || line.includes('Garde l’essentiel : consignes de l’utilisateur');
      if (ev) push({ role: 'marker', text: ev });
      else if (text) push({ role: 'user', text: text.slice(0, 8000), ts: o.timestamp });
      continue;
    }
    if (line.length > 2000000) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const content = o.message?.content;
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (b.type === 'text' && b.text?.trim()) push({ role: 'assistant', text: b.text.slice(0, 20000), ts: o.timestamp, model: o.message.model });
      else if (b.type === 'tool_use') push(toolItem(b));
    }
  }
  return items.slice(-limit);
}

// Une étape lisible : quel outil, sur quoi, et le plan (TodoWrite) s'il y en a un
function toolItem(b) {
  const i = b.input || {};
  const it = { role: 'tool', name: b.name, summary: toolSummary(b.name, i) };
  if (b.name === 'ExitPlanMode' && typeof i.plan === 'string') it.plan = i.plan.slice(0, 60000);
  if (typeof (i.file_path || i.notebook_path) === 'string') it.file = String(i.file_path || i.notebook_path).slice(0, 1000);
  if (i.description && b.name === 'Bash') it.desc = String(i.description).slice(0, 160);
  if (Array.isArray(i.todos)) it.todos = i.todos.slice(0, 30).map(t => ({ text: String(t.content || t.subject || '').slice(0, 200), active: String(t.activeForm || '').slice(0, 200), status: t.status }));
  return it;
}
function toolSummary(name, input = {}) {
  const v = input.file_path || input.command || input.pattern || input.url || input.query || input.description || input.prompt || input.skill || '';
  return String(v).replace(HOME, '~').replace(/\s+/g, ' ').slice(0, 160);
}

// ---------- quota mesuré par l'app desktop ----------
// + relevés en direct envoyés par Claude Code à chaque réponse (rate_limit_event)
const QUOTA_LIVE = path.join(DATA, 'quota-live.json');
let quotaLive = readJSON(QUOTA_LIVE, []);
function recordQuota(info) {
  const w = info?.unifiedWindows, fh = w?.five_hour?.utilization, sd = w?.seven_day?.utilization;
  if (typeof fh !== 'number' || typeof sd !== 'number') return;
  const q = { t: Date.now(), fiveHour: Math.round(fh * 100), week: Math.round(sd * 100), fiveReset: w.five_hour.resetsAt * 1000, weekReset: w.seven_day.resetsAt * 1000 };
  const last = quotaLive[quotaLive.length - 1];
  if (last && last.fiveHour === q.fiveHour && last.week === q.week && q.t - last.t < 10 * 60e3) quotaLive[quotaLive.length - 1] = { ...q, t: last.t, seen: q.t };
  else quotaLive.push(q);
  quotaLive = quotaLive.slice(-2000);
  writeSafe(QUOTA_LIVE, JSON.stringify(quotaLive));
}
function readQuota() {
  const h = readJSON(path.join(APP, 'plan-usage-history.json'), { samples: [] });
  const samples = (h.samples || []).filter(s => s.u).map(s => ({ t: s.t, fiveHour: s.u.fh, week: s.u.sd }))
    .concat(quotaLive.map(q => ({ ...q, t: q.seen || q.t })));
  samples.sort((a, b) => a.t - b.t);
  return { samples, latest: samples[samples.length - 1] || null };
}

// ---------- CLAUDE.md ----------
function claudeMdAudit(cwd) {
  const files = [{ label: 'Global (~/.claude/CLAUDE.md)', p: path.join(HOME, '.claude', 'CLAUDE.md') }];
  if (cwd && !isScratch(cwd)) {
    files.push({ label: 'Projet CLAUDE.md', p: path.join(cwd, 'CLAUDE.md') });
    files.push({ label: 'Projet .claude/CLAUDE.md', p: path.join(cwd, '.claude', 'CLAUDE.md') });
    files.push({ label: 'CLAUDE.local.md', p: path.join(cwd, 'CLAUDE.local.md') });
    const slug = cwd.replace(/[^a-zA-Z0-9]/g, '-');
    files.push({ label: 'Mémoire auto (MEMORY.md)', p: path.join(PROJECTS, slug, 'memory', 'MEMORY.md') });
  }
  return files.map(f => {
    try {
      const txt = fs.readFileSync(f.p, 'utf8');
      return { label: f.label, path: f.p.replace(HOME, '~'), abs: f.p, exists: true, lines: txt.split('\n').length, chars: txt.length, tokensEst: Math.round(txt.length / 3.6) };
    } catch { return { label: f.label, path: f.p.replace(HOME, '~'), exists: false }; }
  });
}

// ---------- documents rangés par conversation ----------
// Un dossier par conversation : <données>/documents/<id de session>. Une nouvelle session
// commence avec un dossier « draft-… » qui reste ensuite associé à la session (state.docDirs).
const DOCS = path.join(DATA, 'documents');
const DOC_KEY = /^(draft-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_DOC = 200 * 1024 * 1024;
let docCounts = new Map();
function docsDir(key) { if (!DOC_KEY.test(String(key || ''))) throw new Error('Dossier de documents invalide'); return path.join(DOCS, key); }
function sessionDocsKey(id) { return state.docDirs?.[id] || id; }
function safeName(n) {
  n = path.basename(String(n || '').replace(/\\/g, '/')).replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').trim().slice(0, 180);
  return !n || /^\.+$/.test(n) ? 'document' : n.replace(/^\./, '_');
}
function uniqueName(dir, n) {
  if (!fs.existsSync(path.join(dir, n))) return n;
  const ext = path.extname(n), b = n.slice(0, n.length - ext.length);
  for (let i = 2; ; i++) { const c = `${b} (${i})${ext}`; if (!fs.existsSync(path.join(dir, c))) return c; }
}
function listDocs(key) {
  const dir = docsDir(key), out = [];
  const walk = (d, rel, depth) => {
    for (const f of safeReaddir(d)) {
      if (f.startsWith('.')) continue;
      const full = path.join(d, f), r = rel ? rel + '/' + f : f;
      let st; try { st = fs.statSync(full); } catch { continue; }
      if (st.isDirectory()) { if (depth < 3) walk(full, r, depth + 1); }
      else if (out.length < 300) out.push({ name: r, size: st.size, mtime: st.mtimeMs, path: full });
    }
  };
  walk(dir, '', 0);
  return out.sort((a, b) => b.mtime - a.mtime);
}
// Fichier d'un dossier Documents à partir de son nom relatif (« site/index.html »), sans jamais en sortir
function docFile(key, name) {
  const dir = docsDir(key), f = path.resolve(dir, String(name || ''));
  if (!f.startsWith(dir + path.sep)) throw new Error('Nom de document invalide');
  return f;
}
function countDocs() {
  const m = new Map();
  for (const k of safeReaddir(DOCS)) if (DOC_KEY.test(k)) { const n = listDocs(k).length; if (n) m.set(k, n); }
  return m;
}

// ---------- affichage des fichiers (visionneuse) ----------
// Un jeton séparé, réservé à la lecture : il apparaît dans l'adresse des fichiers affichés,
// et ne permet rien d'autre (ni lancer Claude, ni modifier quoi que ce soit).
const VIEW_TOKEN = crypto.randomBytes(18).toString('hex');
let viewRoots = new Set(); // dossiers de travail des conversations
const VIEW_TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.json': 'application/json; charset=utf-8',
};
const PLANS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude'), 'plans');
function listPlans() {
  return safeReaddir(PLANS).filter(f => f.endsWith('.md')).map(f => {
    const p = path.join(PLANS, f);
    try {
      const st = fs.statSync(p), head = fs.readFileSync(p, 'utf8').slice(0, 4000);
      const title = (/^#\s+(.+)$/m.exec(head)?.[1] || f.replace(/\.md$/, '').replace(/-/g, ' ')).slice(0, 140);
      return { name: f, title, size: st.size, mtime: st.mtimeMs, path: p };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.mtime - a.mtime).slice(0, 100);
}
const TEXT_EXT = /^\.(md|markdown|txt|csv|tsv|log|py|ts|tsx|jsx|sh|zsh|yml|yaml|toml|xml|sql|rb|go|rs|java|kt|swift|c|cpp|h|php|ini|env\.example|srt|vtt)$/i;
function viewableRoots() {
  const out = [];
  for (const r of [DOCS, PLANS, ...viewRoots, ...[...runs.values()].map(r => r.cwd).filter(rootOk)]) { try { out.push(fs.realpathSync(r)); } catch {} }
  return out;
}
// Dossiers et gros fichiers hors des conversations, ouverts par un clic : visibles jusqu'à l'arrêt de Pilot
const opened = new Set();
function canView(file) {
  let real; try { real = fs.realpathSync(path.resolve(file)); } catch { return null; }
  const low = x => IS_WIN ? x.toLowerCase() : x; // Windows : « c:\\ » et « C:\\ » sont le même disque
  if (viewableRoots().some(r => low(real) === low(r) || low(real).startsWith(low(r) + path.sep))) return real;
  if ([...opened].some(o => real === o || (real.startsWith(o + path.sep) && copyable(real)))) return real;
  // CLAUDE.md global et fichiers mémoire de Claude Code (lecture seule)
  try { if (real === fs.realpathSync(path.join(HOME, '.claude', 'CLAUDE.md'))) return real; } catch {}
  try { const pr = fs.realpathSync(PROJECTS); if (real.startsWith(pr + path.sep) && real.includes(path.sep + 'memory' + path.sep) && real.endsWith('.md')) return real; } catch {}
  return null;
}
// ---------- retrouver un fichier cité par Claude ----------
// Un fichier hors des dossiers de la conversation (Bureau, Téléchargements, dossier temporaire…) est copié
// dans ses Documents : il s'affiche, et il reste là même si l'original disparaît.
const DELIVERABLE = /\.(png|jpe?g|gif|webp|avif|svg|pdf|mp4|webm|mov|m4v|mp3|m4a|wav|ogg|docx?|xlsx?|pptx?|csv|txt|md|html?|zip)$/i;
const isFile = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
// Jamais de copie depuis un dossier caché ou système (clés, mots de passe, données d'autres apps)
const copyable = real => (DELIVERABLE.test(real) || TEXT_EXT.test(path.extname(real)) || /\.(json|js|mjs|css)$/i.test(real)) && !isPrivate(real);
const SYSTEM = /^(\/(private|etc|var|usr|bin|sbin|opt|dev|proc|sys|root|System|Library|Applications)(\/|$)|[A-Za-z]:\\(Windows|Program))/i;
function isPrivate(real) {
  const tmps = [os.tmpdir(), ...(IS_WIN ? [] : ['/tmp'])].map(d => { try { return fs.realpathSync(d); } catch { return d; } });
  const tmp = tmps.find(d => real.startsWith(d + path.sep));
  const parts = (tmp ? real.slice(tmp.length) : real).split(path.sep);
  return parts.some(x => x.startsWith('.')) || (!tmp && (SYSTEM.test(real) || parts.some(x => x === 'Library' || x === 'AppData')));
}
// Dossier cité par Claude : ce qu'il contient d'affichable. show = à proposer sous la réponse (des médias, et pas un projet de code)
function locateDir(dir, open) {
  let real; try { real = fs.realpathSync(dir); if (!fs.statSync(real).isDirectory()) return null; } catch { return null; }
  if (!rootOk(real) || (!canView(real) && isPrivate(real))) return null;
  const files = []; let seen = 0, video = false, image = false;
  const walk = (d, rel, depth) => {
    for (const f of safeReaddir(d).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))) {
      if (f.startsWith('.') || f === 'node_modules' || files.length >= 300 || ++seen > 3000) continue;
      const full = path.join(d, f), name = rel ? rel + '/' + f : f;
      let st; try { st = fs.lstatSync(full); } catch { continue; }
      if (st.isDirectory()) { if (depth < 3) walk(full, name, depth + 1); }
      else if (st.isFile() && DELIVERABLE.test(f)) { files.push({ name, path: full, size: st.size }); if (/\.(mp4|webm|mov|m4v)$/i.test(f)) video = true; else if (!depth && /\.(png|jpe?g|gif|webp)$/i.test(f)) image = true; }
    }
  };
  walk(real, '', 0);
  if (open && !canView(real)) opened.add(real);
  const code = ['.git', 'package.json'].some(f => fs.existsSync(path.join(real, f)));
  return { path: real, dir: open ? files : [], show: (video || image) && !code && path.dirname(real) !== HOME };
}
function copyToDocs(src, key, max) {
  const real = fs.realpathSync(src), st = fs.statSync(real);
  if (!copyable(real) || st.size > max) return null;
  const dir = docsDir(key); fs.mkdirSync(dir, { recursive: true });
  const n = safeName(path.basename(real));
  try { const o = fs.statSync(path.join(dir, n)); if (o.size === st.size && Math.abs(o.mtimeMs - st.mtimeMs) < 2000) return path.join(dir, n); } catch {}
  const dest = path.join(dir, uniqueName(dir, n));
  fs.copyFileSync(real, dest, fs.constants.COPYFILE_FICLONE);
  try { fs.utimesSync(dest, st.atime, st.mtime); } catch {}
  return dest;
}
function pathVariants(p, cwd, key) {
  p = String(p || '').trim().replace(/^file:\/\/(?=\/)/, '').slice(0, 1000);
  const out = [];
  let dec = p; try { dec = decodeURIComponent(p); } catch {}
  for (let x of new Set([p, dec])) {
    if (/^~[\\/]/.test(x)) x = path.join(HOME, x.slice(2));
    if (IS_WIN) x = x.replace(/^\/([a-z]:)/i, '$1').replace(/^\/([a-z])\//i, '$1:/').replace(/^\/tmp\//, os.tmpdir().replace(/\$/g, '$$$$') + '/'); // chemins écrits par Git Bash
    if (path.isAbsolute(x)) out.push(path.resolve(x));
    else { if (key) out.push(path.resolve(docsDir(key), x)); if (cwd) out.push(path.resolve(cwd, x)); }
  }
  return out;
}
// copy : 0 = ne rien copier, sinon taille maximale
function locateFile(p, { key, cwd, copy = 0 }) {
  if (!DOC_KEY.test(String(key || ''))) key = '';
  const tries = pathVariants(p, cwd, key);
  for (const f of tries) { const real = isFile(f) && canView(f); if (real) return { path: real }; }
  for (const f of tries) { const d = locateDir(f, !!copy); if (d) return d; }
  // déjà rangé dans les Documents sous le même nom ?
  const same = x => path.basename(x).normalize('NFC').toLowerCase(), names = new Set(tries.map(same));
  const doc = key && listDocs(key).find(d => names.has(same(d.path)));
  if (copy && key) for (const f of tries) if (isFile(f)) { try { const dest = copyToDocs(f, key, copy); if (dest) return { path: dest, copied: true }; const real = fs.realpathSync(f); if (copyable(real)) { opened.add(real); return { path: real }; } } catch (e) { log('copie impossible', e.message); } }
  return doc ? { path: doc.path } : { missing: true, outside: tries.some(isFile) };
}
// Fichiers cités dans une réponse : liens, `code` et chemins complets
function citedFiles(text) {
  const out = new Set();
  const src = String(text || '').replace(/```[\s\S]*?```/g, '');
  for (const re of [/\]\(<?((?:[^()\n<>]|\([^()\n]*\))+)>?\)/g, /`([^`\n]+)`/g, /(?:^|[\s(«"])((?:~[\\/]|\/|[A-Za-z]:[\\/])[^\s`"<>|*?]+)/g])
    for (const m of src.matchAll(re)) { const p = m[1].trim().replace(/[.,;:)]+$/, ''); if (DELIVERABLE.test(p) && !/^https?:/i.test(p)) out.add(p); }
  return [...out].slice(0, 30);
}
function serveView(req, res, p) {
  const parts = p.split('/'); // ['', 'view', jeton, ...chemin]
  if (parts[2] !== VIEW_TOKEN) return send(res, 403, 'Accès refusé', 'text/plain; charset=utf-8');
  let rest; try { rest = parts.slice(3).map(decodeURIComponent).join('/'); } catch { return send(res, 400, 'Adresse invalide', 'text/plain; charset=utf-8'); }
  const real = canView(IS_WIN ? rest : '/' + rest);
  let st; try { st = real && fs.statSync(real); } catch {}
  if (!real || !st || !st.isFile()) return send(res, 404, 'Fichier introuvable, ou hors des dossiers de tes conversations.', 'text/plain; charset=utf-8');
  const ext = path.extname(real).toLowerCase();
  const type = VIEW_TYPES[ext] || (TEXT_EXT.test(ext) ? 'text/plain; charset=utf-8' : 'application/octet-stream');
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes',
    'Content-Disposition': `${type === 'application/octet-stream' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(path.basename(real))}` };
  // Les pages affichées tournent dans un bac à sable : elles ne peuvent pas agir sur le tableau de bord.
  if (ext !== '.pdf') headers['Content-Security-Policy'] = 'sandbox allow-scripts allow-popups allow-forms allow-modals allow-downloads';
  // lecture par morceaux (vidéos)
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    let start = m[1] ? +m[1] : st.size - +m[2], end = m[1] && m[2] ? +m[2] : st.size - 1;
    if (start < 0 || start >= st.size || end >= st.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(real, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  fs.createReadStream(real).pipe(res);
}

const DOC_TYPES = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.json': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav' };

const DOCS_PROMPT = d => `Cette conversation est pilotée depuis Claude Pilot et possède un dossier « Documents » : ${d}
Quand tu produis un document important que l'utilisateur voudra retrouver plus tard (brief, rapport, script, plan, résumé, export, livrable…), enregistre-le directement dans ce dossier avec un nom de fichier clair (ou copies-y la version finale s'il doit aussi exister ailleurs), puis mentionne-le dans ta réponse. Pilot affiche les images et les vidéos directement dans la conversation : pour montrer une capture, une image ou un fichier, enregistre-le dans ce dossier puis cite-le dans ta réponse avec son chemin complet, sous la forme [nom](<chemin complet>). N'y mets pas de fichiers temporaires ou intermédiaires. Quand tu rédiges un texte à envoyer ou à copier (message, mail, publication…), écris-le en texte normal, séparé du reste par une ligne « --- » avant et après : jamais de « > » en début de ligne, jamais de citation Markdown. Si l'utilisateur t'envoie un message pendant que tu travailles, c'est un ajout : tiens-en compte et termine aussi tout ce qui était déjà demandé, sauf s'il te dit d'arrêter ou de remplacer. Les fichiers que l'utilisateur y a déposés sont lisibles quand il te les signale.`;

// ---------- lancer Claude Code ----------
const runs = new Map(); // runId -> { proc, events[], clients:Set, sessionId, ended }

function startRun({ sessionId, cwd, prompt, model, effort, permissionMode, name, docsKey }) {
  if (sessionId && !UUID.test(sessionId)) throw new Error('Session invalide');
  if (!cwd || !fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error("Ce dossier n'existe pas : " + cwd);
  if (!prompt || !prompt.trim()) throw new Error('Message vide');
  if (model && !/^[a-z0-9.-]{2,40}$/.test(model)) throw new Error('Modèle invalide');
  if (effort && !['low', 'medium', 'high', 'xhigh', 'max'].includes(effort)) throw new Error('Effort invalide');
  if (permissionMode && !['auto', 'default', 'acceptEdits', 'plan', 'bypassPermissions'].includes(permissionMode)) throw new Error('Permissions invalides');
  // --chrome : Claude peut piloter ton vrai Chrome (extension Claude in Chrome), pas un navigateur intégré
  const args = ['-p', '--input-format', 'stream-json', '--replay-user-messages', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--chrome'];
  if (model) args.push('--model', model);
  if (effort) args.push('--effort', effort);
  if (permissionMode) args.push('--permission-mode', permissionMode);
  if (sessionId) args.push('--resume', sessionId);
  else if (name) args.push('--name', name.slice(0, 80));
  // Dossier Documents de la conversation : Claude peut y lire les fichiers joints
  // et y ranger lui-même les documents importants qu'il produit.
  const key = docsKey || (sessionId ? sessionDocsKey(sessionId) : '');
  if (key) {
    const d = docsDir(key);
    fs.mkdirSync(d, { recursive: true });
    args.push('--add-dir', d, '--append-system-prompt', DOCS_PROMPT(d));
  }
  const runId = crypto.randomUUID();
  const [cmd, cmdArgs] = claudeCommand(args);
  // Groupe de processus à part (Mac/Linux) : un arrêt coupe aussi tout ce que Claude a lancé (commandes, Chrome…)
  const proc = spawn(cmd, cmdArgs, { cwd, env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: !IS_WIN });
  const run = { proc, events: [], clients: new Set(), sessionId: sessionId || null, ended: false, cwd, startedAt: Date.now(), prompt, waiting: new Set(), bg: [], idle: false };
  runs.set(runId, run);
  const emit = ev => {
    run.events.push(ev);
    const data = `id: ${run.events.length}\ndata: ${JSON.stringify(ev)}\n\n`; // le numéro permet de reprendre après une coupure, sans doublon
    for (const res of run.clients) res.write(data);
  };
  proc.stdin.on('error', e => log('envoi du message à Claude interrompu', e.message)); // Claude fermé trop tôt : sans ceci, tout le serveur s'arrêtait
  const write = (text, uuid) => proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text }, uuid }) + '\n');
  write(prompt, crypto.randomUUID());
  // Consigne ajoutée pendant le travail : Claude la lit à sa prochaine étape, sans rien interrompre
  run.say = text => {
    if (run.ended || run.closing || run.stopped || !proc.stdin.writable) return false;
    const id = crypto.randomUUID();
    clearTimeout(run.closeTimer); run.waiting.add(id); emit({ k: 'user', id, text }); write(text, id);
    return true;
  };
  // Réponse terminée : on ferme l'entrée et Claude s'arrête. Mais tant qu'un travail tourne en arrière-plan, l'entrée reste
  // ouverte : la fermer le couperait, et les messages suivants ne passeraient plus. Avec `grace`, on laisse 30 s à Claude pour enchaîner.
  const close = () => { run.closing = true; proc.stdin.end(); };
  const settle = grace => {
    clearTimeout(run.closeTimer); run.closeTimer = null;
    if (!run.idle || run.closing) return;
    if (run.bg.length && !run.stopped) emit({ k: 'background', tasks: run.bg });
    else if (grace) run.closeTimer = setTimeout(close, 30000);
    else close();
  };
  let gotResult = false, lastRaw = '';
  readline.createInterface({ input: proc.stdout }).on('line', line => {
    let o; try { o = JSON.parse(line); } catch { if (line.trim()) lastRaw = line.trim().slice(0, 600); return; }
    if (o.session_id && !run.sessionId) {
      run.sessionId = o.session_id;
      if (key && key.startsWith('draft-') && UUID.test(o.session_id)) { state.docDirs = { ...(state.docDirs || {}), [o.session_id]: key }; saveState(); }
      emit({ k: 'session', sessionId: o.session_id });
    }
    if (o.type === 'system' && o.subtype === 'init' && run.idle) { run.idle = false; settle(); emit({ k: 'background', tasks: [] }); } // Claude reprend la main
    if (o.type === 'system' && o.subtype === 'background_tasks_changed') { run.bg = (o.tasks || []).map(t => String(t.description || 'tâche').slice(0, 120)); settle(true); }
    if (run.closeTimer && /^(stream_event|assistant)$/.test(o.type)) { clearTimeout(run.closeTimer); run.closeTimer = null; }
    if (o.type === 'user' && run.waiting.delete(o.uuid)) emit({ k: 'seen', id: o.uuid });
    // taille du contexte à cet instant : la page décide avec elle s'il faut compacter (l'historique relu a un temps de retard)
    const us = o.type === 'assistant' && !o.parent_tool_use_id && o.message?.model !== '<synthetic>' && o.message?.usage;
    if (us) run.ctx = (us.input_tokens || 0) + (us.cache_read_input_tokens || 0) + (us.cache_creation_input_tokens || 0) + (us.output_tokens || 0);
    if (o.type === 'stream_event') {
      const e = o.event;
      if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') emit({ k: 'delta', text: e.delta.text });
      else if (e?.type === 'content_block_start' && e.content_block?.type === 'text') emit({ k: 'textStart' });
      else if (e?.type === 'content_block_start' && e.content_block?.type === 'thinking') emit({ k: 'thinking' });
    } else if (o.type === 'assistant') {
      if (o.message?.model === '<synthetic>') return; // message d'erreur interne, déjà dans le résultat
      for (const b of o.message?.content || []) {
        if (b.type === 'tool_use') emit({ k: 'tool', ...toolItem(b) });
        else if (b.type === 'text') {
          if (key) for (const f of citedFiles(b.text)) { try { locateFile(f, { key, cwd, copy: 60e6 }); } catch (e) { log('copie impossible', e.message); } }
          emit({ k: 'text', text: b.text });
        }
      }
    } else if (o.type === 'rate_limit_event') {
      recordQuota(o.rate_limit_info);
    } else if (o.type === 'system' && o.subtype === 'api_retry') {
      emit({ k: 'status', text: `Nouvelle tentative (${o.attempt}/${o.max_retries})…` });
    } else if (o.type === 'system' && o.subtype === 'compact_boundary') {
      run.ctx = o.compact_metadata?.post_tokens || 0;
      if (o.compact_metadata?.trigger !== 'auto') emit({ k: 'status', text: 'Contexte compacté' });
    } else if (o.type === 'result') {
      gotResult = true;
      const interrupted = run.stopped || /^abort/.test(o.terminal_reason || '');
      emit({ k: 'result', ctx: run.ctx, interrupted, isError: !!o.is_error && !interrupted, text: o.result, cost: o.total_cost_usd, durationMs: o.duration_ms, turns: o.num_turns, usage: o.usage, authError: !!o.is_error && (o.api_error_status === 401 || /\/login|OAuth token|authentication_error/i.test(o.result || '')) });
      run.idle = true; settle(run.waiting.size && !o.is_error);
    }
  });
  let errBuf = '';
  proc.stderr.on('data', d => { errBuf += d.toString(); if (errBuf.length > 4000) errBuf = errBuf.slice(-4000); });
  proc.on('error', err => { if (run.ended) return; gotResult = true; emit({ k: 'error', text: 'Impossible de lancer Claude Code : ' + err.message }); if (!proc.pid) run.finish(-1); });
  // Fin du travail : une seule fois, même si un sous-programme garde la sortie ouverte
  run.finish = code => {
    if (run.ended) return;
    if (!gotResult && !run.stopped) {
      const why = errBuf.trim().slice(-1500) || lastRaw;
      emit({ k: 'error', text: `Claude s'est arrêté avant d'avoir fini (code ${code ?? 'inconnu'}).\n${why || 'Il n’a donné aucune explication.'}\nRenvoie ton message pour reprendre : la conversation est gardée.`, authError: /\/login|OAuth token|authentication_error/i.test(why) });
    }
    if (code && !run.stopped) log('Claude terminé avec le code', code, errBuf.trim().slice(-500));
    run.ended = true; run.endedAt = Date.now(); clearTimeout(run.killTimer); clearTimeout(run.closeTimer); emit({ k: 'end', code });
    for (const res of run.clients) res.end();
    run.clients.clear();
    setTimeout(() => runs.delete(runId), 10 * 60 * 1000);
    setTimeout(runScan, 500);
  };
  proc.on('close', code => run.finish(code));
  // Claude est sorti mais un programme qu'il a lancé tient encore la sortie : on n'attend pas indéfiniment
  proc.on('exit', code => setTimeout(() => { if (!run.ended) { killGroup(proc, 'SIGKILL'); proc.stdout.destroy(); proc.stderr.destroy(); run.finish(code); } }, 1500));
  return { runId };
}

// Arrêter un travail de Claude pour de bon : demande polie, puis de plus en plus ferme.
function killGroup(proc, sig) {
  if (!proc.pid) return;
  // Windows : couper Claude seul laisserait ses sous-programmes ouverts, on arrête toujours l'ensemble
  if (IS_WIN) { spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {}); return; }
  try { process.kill(-proc.pid, sig); } catch { try { proc.kill(sig); } catch {} }
}
function stopRunProcess(run) {
  if (!run || run.ended) return;
  run.stopped = true;
  killGroup(run.proc, 'SIGINT');
  const steps = [[2500, 'SIGTERM'], [5000, 'SIGKILL']];
  for (const [ms, sig] of steps) setTimeout(() => { if (!run.ended) killGroup(run.proc, sig); }, ms);
  // dernier recours : on déclare le travail terminé pour que l'interface se débloque
  run.killTimer = setTimeout(() => { if (!run.ended) { try { run.proc.stdout.destroy(); run.proc.stderr.destroy(); } catch {} run.finish(null); } }, 7000);
}

// ---------- plusieurs ordinateurs ----------
// Un dossier synchronisé (Google Drive…) sert de boîte aux lettres : machines/<id>.json dit qui existe,
// envoi/<id>/<message>.json contient une demande pour cet ordinateur. Chaque demande est chiffrée avec le
// code choisi par l'utilisateur : sans ce code, personne ne peut lire ni faire exécuter quoi que ce soit.
const SYNC_AGE = 7 * 864e5, SYNC_MAX = 15e6;
let syncError = '', syncBusy = false, syncSeen = 0;
const syncOn = () => !!(state.sync?.dir && state.sync.code && state.sync.id);
const syncPath = (...p) => path.join(state.sync.dir, 'Claude Pilot', ...p);
const syncKeys = new Map();
function syncKey() { const c = state.sync.code; if (!syncKeys.has(c)) syncKeys.set(c, crypto.scryptSync(c, 'claude-pilot-sync', 32)); return syncKeys.get(c); }
function seal(obj, aad) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', syncKey(), iv).setAAD(Buffer.from(aad));
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
}
function unseal(text, aad) {
  const o = JSON.parse(text), d = crypto.createDecipheriv('aes-256-gcm', syncKey(), Buffer.from(o.iv, 'base64'), { authTagLength: 16 }).setAAD(Buffer.from(aad));
  d.setAuthTag(Buffer.from(o.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(o.data, 'base64')), d.final()]).toString('utf8'));
}
async function writeShared(file, text) { // jamais de fichier à moitié écrit chez l'autre
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp'; await fsp.writeFile(tmp, text); await fsp.rename(tmp, file);
}
async function syncMachines() {
  if (!syncOn()) return [];
  const out = [];
  for (const n of await fsp.readdir(syncPath('machines')).catch(() => [])) {
    const id = n.replace(/\.json$/, ''); if (!UUID.test(id) || id === state.sync.id) continue;
    try {
      const m = JSON.parse(await fsp.readFile(syncPath('machines', n), 'utf8'));
      const waiting = (await fsp.readdir(syncPath('envoi', id)).catch(() => [])).filter(x => x.endsWith('.json')).length;
      out.push({ id, name: String(m.name || 'Ordinateur').slice(0, 40), seen: +m.seen || 0, waiting });
    } catch {}
  }
  return out;
}
async function syncSend({ to, prompt, model, effort, folder, files }) {
  if (!syncOn() || !UUID.test(to || '')) throw new Error('Relie d’abord tes ordinateurs dans Réglages');
  if (!prompt?.trim()) throw new Error('Message vide');
  const joined = []; let size = 0;
  for (const p of (files || []).slice(0, 20)) {
    const real = canView(p); if (!real) throw new Error('Document introuvable : ' + path.basename(p));
    size += fs.statSync(real).size; if (size > SYNC_MAX) throw new Error('Documents trop lourds pour l’envoi (15 Mo maximum)');
    joined.push({ name: path.basename(real), data: (await fsp.readFile(real)).toString('base64') });
  }
  const id = crypto.randomUUID();
  await writeShared(syncPath('envoi', to, id + '.json'), seal({ id, t: Date.now(), from: state.sync.name, prompt, model, effort, folder, files: joined }, to + id));
}
// Dossier de travail : le projet du même nom sur cet ordinateur, sinon un dossier à part
function syncCwd(folder) {
  const same = folder && [...viewRoots, ...recentFolders].find(d => path.basename(d).toLowerCase() === String(folder).toLowerCase() && fs.existsSync(d));
  if (same) return same;
  const d = path.join(HOME, 'Documents', 'Claude Pilot'); fs.mkdirSync(d, { recursive: true }); return d;
}
async function syncTick() {
  if (!syncOn() || syncBusy) return;
  syncBusy = true;
  try {
    if (!fs.existsSync(state.sync.dir)) throw new Error('Le dossier partagé est introuvable. Google Drive est-il ouvert ?');
    if (Date.now() - syncSeen > 10 * 60e3) { await writeShared(syncPath('machines', state.sync.id + '.json'), JSON.stringify({ name: state.sync.name, seen: Date.now() })); syncSeen = Date.now(); }
    syncError = '';
    const box = syncPath('envoi', state.sync.id);
    for (const n of await fsp.readdir(box).catch(() => [])) {
      const id = n.replace(/\.json$/, ''), file = path.join(box, n); if (!UUID.test(id)) continue;
      if ((state.syncDone || []).includes(id)) { await fsp.rm(file, { force: true }).catch(() => {}); continue; }
      let m;
      try { m = unseal(await fsp.readFile(file, 'utf8'), state.sync.id + id); }
      catch { syncError = 'Une demande reçue est illisible : vérifie que le code est le même sur les deux ordinateurs.'; continue; }
      // noté avant de lancer : une demande ne part jamais deux fois
      state.syncDone = [...(state.syncDone || []), id].slice(-500); saveState();
      await fsp.rm(file, { force: true }).catch(() => {});
      if (m.id !== id || !(Date.now() - m.t < SYNC_AGE)) { log('demande trop ancienne ignorée', id); continue; }
      const docsKey = 'draft-' + crypto.randomUUID(), dir = docsDir(docsKey), paths = [];
      if (m.files?.length) fs.mkdirSync(dir, { recursive: true });
      for (const d of m.files || []) { const p = path.join(dir, uniqueName(dir, safeName(d.name))); fs.writeFileSync(p, Buffer.from(d.data, 'base64')); paths.push(p); }
      const prompt = m.prompt + (paths.length ? '\n\nDocuments joints (lis-les si c’est utile pour la tâche) :\n' + paths.map(p => '- ' + p).join('\n') : '');
      try { startRun({ cwd: syncCwd(m.folder), prompt, model: m.model, effort: m.effort, permissionMode: state.permissionMode, name: m.prompt.slice(0, 60), docsKey }); log('demande reçue de', m.from); }
      catch (e) { syncError = 'Demande reçue mais non lancée : ' + e.message; log('demande non lancée', e.message); }
    }
  } catch (e) { syncError = e.message; } finally { syncBusy = false; }
}
setInterval(syncTick, 8000);

// ---------- système (Mac / Windows / Linux) ----------
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => execFile(cmd, args, { timeout: 5 * 60 * 1000, windowsHide: true, ...opts }, (err, stdout) => err ? reject(err) : resolve(String(stdout).trim())));
}
async function pickFolder() {
  if (IS_MAC) return (await osa(['tell application "System Events" to activate', 'POSIX path of (choose folder with prompt "Choisis le dossier du projet")'])).replace(/\/$/, '');
  if (IS_WIN) return run('powershell.exe', ['-NoProfile', '-STA', '-Command',
    "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = 'Choisis le dossier du projet'; " +
    "$w = New-Object System.Windows.Forms.Form; $w.TopMost = $true; if ($f.ShowDialog($w) -eq 'OK') { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $f.SelectedPath }"]);
  return run('zenity', ['--file-selection', '--directory', '--title=Choisis le dossier du projet']);
}
// args : uniquement des mots sûrs (« --resume » + identifiant vérifié, « auth login »)
async function openTerminal(cwd, args = []) {
  CLAUDE_BIN = findClaudeBin();
  if (IS_MAC) return osa([
    'on run argv',
    'set cmd to "cd " & quoted form of item 1 of argv & " && " & quoted form of item 3 of argv & " " & item 2 of argv',
    'tell application "Terminal"', 'activate', 'do script cmd', 'end tell',
    'end run',
  ], [cwd, args.join(' '), CLAUDE_BIN]);
  // Windows : « start » ouvre une vraie nouvelle fenêtre (sans lui, la fenêtre se referme aussitôt)
  if (IS_WIN) { spawn('cmd.exe', ['/d', '/c', `start "Claude" cmd /k ""${CLAUDE_BIN}" ${args.join(' ')}"`], { cwd, windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore' }).on('error', () => {}).unref(); return; }
  spawn('x-terminal-emulator', ['-e', CLAUDE_BIN, ...args], { cwd, detached: true, stdio: 'ignore' }).unref();
}
function reveal(target) {
  const [cmd, args] = IS_MAC ? ['open', [target]] : IS_WIN ? ['explorer.exe', [target]] : ['xdg-open', [target]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}
function osa(lines, args = []) {
  return new Promise((resolve, reject) => {
    const a = []; for (const l of lines) a.push('-e', l);
    execFile('osascript', [...a, ...args], { timeout: 5 * 60 * 1000 }, (err, stdout) => err ? reject(err) : resolve(stdout.trim()));
  });
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
async function body(req) {
  let b = ''; for await (const c of req) { b += c; if (b.length > 2e6) throw new Error('trop gros'); }
  return b ? JSON.parse(b) : {};
}

// ---------- Dictée précise (Whisper, sur l'ordinateur) ----------
// Il faut le programme whisper-cli et un modèle ggml dans <données>/voix ; sinon la page garde la dictée du navigateur.
const VOICE_WORDS = 'Consigne dictée à Claude Code dans Claude Pilot : Opus, Sonnet, Haiku, dashboard, GitHub, sous-agent, ClickFunnels, ActiveCampaign.';
function whisper() {
  const dir = path.join(DATA, 'voix'), exe = IS_WIN ? 'whisper-cli.exe' : 'whisper-cli';
  const bin = [dir, '/opt/homebrew/bin', '/usr/local/bin'].map(d => path.join(d, exe)).find(f => fs.existsSync(f));
  let model; try { model = fs.readdirSync(dir).find(f => /^ggml-.*\.bin$/.test(f)); } catch {}
  return bin && model ? { bin, model: path.join(dir, model) } : null;
}
async function transcribe(req) {
  const w = whisper(); if (!w) throw new Error('Dictée précise non installée');
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 80e6) throw new Error('Dictée trop longue'); parts.push(c); }
  const f = path.join(os.tmpdir(), `pilot-voix-${crypto.randomUUID()}.wav`);
  fs.writeFileSync(f, Buffer.concat(parts), { mode: 0o600 });
  try {
    const out = await new Promise((ok, ko) => execFile(w.bin, ['-m', w.model, '-l', 'fr', '-nt', '-np', '-sns', '--prompt', VOICE_WORDS, '-f', f], { timeout: 180000, windowsHide: true, maxBuffer: 1e7 }, (e, so) => e ? ko(e) : ok(so)));
    // Whisper invente parfois un générique de sous-titres sur un silence
    return out.replace(/sous-titr[^\n]*(amara\.org|radio-canada|st' ?501)[^\n]*/gi, '').replace(/\s+/g, ' ').replace(/^[\s.…]+$/, '').trim();
  } finally { fs.rm(f, { force: true }, () => {}); }
}

const server = http.createServer(async (req, res) => {
  try {
    const host = (req.headers.host || '').split(':')[0];
    if (host !== 'localhost' && host !== '127.0.0.1') return send(res, 403, { error: 'Hôte refusé' });
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const p = url.pathname;

    if (p === '/ping') return send(res, 200, { app: 'claude-pilot', version: VERSION });
    if (p.startsWith('/view/')) return serveView(req, res, p);
    if (!p.startsWith('/api/')) {
      let file = p === '/' ? '/index.html' : p;
      file = path.normalize(path.join(PUBLIC, file));
      if (!file.startsWith(PUBLIC)) return send(res, 403, 'Non');
      try {
        let buf = await fsp.readFile(file);
        if (file.endsWith('index.html')) buf = buf.toString().replace('__TOKEN__', TOKEN).replace('__USER__', USER_FIRST.replace(/[^\p{L} '-]/gu, '')).replace('__OS__', IS_WIN ? 'win' : IS_MAC ? 'mac' : 'linux').replace('__VIEW__', VIEW_TOKEN).replace('"__HOME__"', JSON.stringify(HOME));
        return send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream');
      } catch { return send(res, 404, 'Introuvable', 'text/plain'); }
    }

    // Jeton obligatoire : un autre site ouvert dans ton navigateur ne peut pas piloter Claude.
    const tok = req.headers['x-pilot-token'] || url.searchParams.get('t');
    if (tok !== TOKEN) return send(res, 401, { error: 'Jeton invalide — recharge la page' });
    // Une action (POST) doit venir de la page elle-même : jeton en en-tête et origine du tableau de bord.
    const origin = req.headers.origin;
    if (origin && origin !== `http://localhost:${PORT}` && origin !== `http://127.0.0.1:${PORT}`) return send(res, 403, { error: 'Origine refusée' });
    if (req.method !== 'GET' && req.headers['x-pilot-token'] !== TOKEN) return send(res, 401, { error: 'Jeton manquant' });

    if (p === '/api/sessions' && req.method === 'GET') {
      if (!scan.running) runScan();
      readDesktopRecords();
      return send(res, 200, { sessions: buildSessions(), scan, recentFolders, quota: readQuota().latest, bin: CLAUDE_BIN });
    }
    let m;
    if ((m = p.match(/^\/api\/session\/([0-9a-f-]{36})\/messages$/))) {
      return send(res, 200, { messages: await readMessages(m[1], 400, +url.searchParams.get('before') || 0) });
    }
    if (p === '/api/quota') return send(res, 200, readQuota());
    if (p === '/api/claudemd') return send(res, 200, { files: claudeMdAudit(url.searchParams.get('cwd') || '') });
    if (p === '/api/state' && req.method === 'GET') return send(res, 200, state);
    if (p === '/api/state' && req.method === 'POST') {
      const b = await body(req);
      for (const k of Object.keys(defaultState)) if (k in b) state[k] = b[k];
      saveState(); return send(res, 200, state);
    }
    if (p === '/api/pin' && req.method === 'POST') {
      const { id, pinned } = await body(req);
      if (!UUID.test(id)) return send(res, 400, { error: 'id' });
      state.pins = state.pins.filter(x => x !== id);
      state.unpins = (state.unpins || []).filter(x => x !== id);
      if (pinned) state.pins.unshift(id); else state.unpins.push(id);
      saveState(); return send(res, 200, { pins: state.pins });
    }
    if (p === '/api/rename' && req.method === 'POST') {
      const { id, title } = await body(req);
      if (!UUID.test(id)) return send(res, 400, { error: 'id' });
      state.titles = { ...(state.titles || {}) };
      const t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      if (t) state.titles[id] = t; else delete state.titles[id];
      saveState(); return send(res, 200, { ok: true });
    }
    if (p === '/api/dictation') {
      if (req.method !== 'POST') return send(res, 200, { precise: !!whisper() });
      try { return send(res, 200, { text: await transcribe(req) }); } catch (e) { log('dictée précise impossible', e.message); return send(res, 500, { error: 'Dictée précise impossible' }); }
    }
    if (p === '/api/run' && req.method === 'POST') {
      const b = await body(req);
      try { return send(res, 200, startRun(b)); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if ((m = p.match(/^\/api\/run\/([0-9a-f-]{36})\/events$/))) {
      const run = runs.get(m[1]);
      if (!run) return send(res, 404, { error: 'run' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      const from = Math.max(0, +(req.headers['last-event-id'] || url.searchParams.get('from')) || 0);
      for (let i = from; i < run.events.length; i++) res.write(`id: ${i + 1}\ndata: ${JSON.stringify(run.events[i])}\n\n`);
      if (run.ended) return res.end();
      // un signe de vie régulier : une connexion silencieuse finit coupée (mise en veille, antivirus, pare-feu)
      const beat = setInterval(() => res.write(': ok\n\n'), 15000);
      run.clients.add(res); res.on('close', () => { clearInterval(beat); run.clients.delete(res); });
      return;
    }
    if ((m = p.match(/^\/api\/run\/([0-9a-f-]{36})\/say$/)) && req.method === 'POST') {
      const { prompt } = await body(req);
      return send(res, 200, { ok: !!prompt?.trim() && !!runs.get(m[1])?.say(prompt) });
    }
    if ((m = p.match(/^\/api\/run\/([0-9a-f-]{36})\/stop$/)) && req.method === 'POST') {
      stopRunProcess(runs.get(m[1]));
      return send(res, 200, { ok: true });
    }
    if (p === '/api/runs') {
      return send(res, 200, { runs: [...runs.entries()].filter(([, r]) => !r.ended).map(([runId, r]) => ({ runId, sessionId: r.sessionId, cwd: r.cwd, startedAt: r.startedAt, prompt: r.prompt })) });
    }
    if (p === '/api/pick-folder' && req.method === 'POST') {
      try { const out = await pickFolder(); return send(res, 200, { path: out || null }); } catch { return send(res, 200, { path: null }); }
    }
    if (p === '/api/open-terminal' && req.method === 'POST') {
      const { id, cwd } = await body(req);
      if (id && !UUID.test(id)) return send(res, 400, { error: 'id' });
      if (!cwd || !fs.existsSync(cwd)) return send(res, 400, { error: 'Dossier introuvable' });
      try { await openTerminal(cwd, id ? ['--resume', id] : []); } catch (e) { return send(res, 500, { error: "Impossible d'ouvrir le terminal : " + e.message }); }
      return send(res, 200, { ok: true });
    }
    // Compte déconnecté : ouvre une fenêtre qui relance la connexion de Claude Code
    if (p === '/api/login' && req.method === 'POST') {
      try { await openTerminal(HOME, ['auth', 'login']); } catch (e) { return send(res, 500, { error: "Impossible d'ouvrir le terminal : " + e.message }); }
      return send(res, 200, { ok: true });
    }
    if (p === '/api/sync' && req.method === 'GET') return send(res, 200, { ...state.sync, on: syncOn(), error: syncError, machines: await syncMachines() });
    if (p === '/api/sync' && req.method === 'POST') {
      const b = await body(req);
      const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (b.dir && !(fs.existsSync(b.dir) && fs.statSync(b.dir).isDirectory())) return send(res, 400, { error: 'Dossier introuvable' });
      if (code && code.length < 16) return send(res, 400, { error: 'Le code doit faire 16 caractères : copie celui de l’autre ordinateur' });
      state.sync = { id: state.sync?.id || crypto.randomUUID(), dir: b.dir || '', name: String(b.name || os.hostname()).trim().slice(0, 40), code };
      saveState(); syncSeen = 0; await syncTick();
      return send(res, 200, { ...state.sync, on: syncOn(), error: syncError, machines: await syncMachines() });
    }
    if (p === '/api/sync/code' && req.method === 'POST') { // 16 caractères faciles à recopier (sans 0/O ni 1/I)
      const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      return send(res, 200, { code: [...crypto.randomBytes(16)].map(x => abc[x % 32]).join('').replace(/(.{4})(?=.)/g, '$1-') });
    }
    if (p === '/api/sync/send' && req.method === 'POST') {
      try { await syncSend(await body(req)); return send(res, 200, { ok: true }); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    // Où sont ces fichiers ? open = l'utilisateur a cliqué « Voir » : on copie si besoin dans ses Documents
    if (p === '/api/locate' && req.method === 'POST') {
      const { paths, key, cwd, open } = await body(req);
      return send(res, 200, { files: (Array.isArray(paths) ? paths : []).slice(0, 200).map(f => { try { return locateFile(f, { key, cwd, copy: open ? MAX_DOC : 0 }); } catch { return { missing: true }; } }) });
    }
    if (p === '/api/reveal' && req.method === 'POST') {
      const { cwd } = await body(req);
      if (!cwd || !fs.existsSync(cwd)) return send(res, 400, { error: 'Dossier introuvable' });
      reveal(cwd); return send(res, 200, { ok: true });
    }
    // ----- documents -----
    if (p === '/api/docs' && req.method === 'GET') return send(res, 200, { docs: listDocs(url.searchParams.get('key')), dir: docsDir(url.searchParams.get('key')) });
    if (p === '/api/plans' && req.method === 'GET') return send(res, 200, { plans: listPlans() });
    if (p === '/api/docs/all' && req.method === 'GET') {
      const owner = new Map(Object.entries(state.docDirs || {}).map(([sid, k]) => [k, sid]));
      const groups = [];
      for (const k of safeReaddir(DOCS)) if (DOC_KEY.test(k)) { const docs = listDocs(k); if (docs.length) groups.push({ key: k, sessionId: owner.get(k) || (UUID.test(k) ? k : null), docs }); }
      return send(res, 200, { groups });
    }
    if (p === '/api/docs/upload' && req.method === 'POST') {
      const dir = docsDir(url.searchParams.get('key'));
      fs.mkdirSync(dir, { recursive: true });
      const name = uniqueName(dir, safeName(url.searchParams.get('name')));
      const dest = path.join(dir, name), tmp = path.join(dir, '.' + crypto.randomUUID() + '.part');
      const out = fs.createWriteStream(tmp);
      let size = 0;
      try {
        for await (const c of req) {
          size += c.length;
          if (size > MAX_DOC) throw new Error('Fichier trop gros (200 Mo maximum)');
          if (!out.write(c)) await new Promise(r => out.once('drain', r));
        }
        await new Promise((r, j) => out.end(e => e ? j(e) : r()));
        fs.renameSync(tmp, dest);
      } catch (e) { out.destroy(); fs.rmSync(tmp, { force: true }); return send(res, 400, { error: e.message }); }
      return send(res, 200, { name, path: dest, size });
    }
    if (p === '/api/docs/file' && req.method === 'GET') {
      const f = docFile(url.searchParams.get('key'), url.searchParams.get('name'));
      let st; try { st = fs.statSync(f); } catch { return send(res, 404, { error: 'Document introuvable' }); }
      const type = DOC_TYPES[path.extname(f).toLowerCase()];
      // « sandbox » : un document ouvert ne peut jamais agir sur le tableau de bord
      res.writeHead(200, { 'Content-Type': type || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store',
        'Content-Disposition': `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(path.basename(f))}`,
        'Content-Security-Policy': 'sandbox', 'X-Content-Type-Options': 'nosniff' });
      fs.createReadStream(f).pipe(res); return;
    }
    if (p === '/api/docs/delete' && req.method === 'POST') {
      const { key, name } = await body(req);
      fs.rmSync(docFile(key, name), { force: true });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/docs/reveal' && req.method === 'POST') {
      const { key, name } = await body(req);
      const dir = docsDir(key); fs.mkdirSync(dir, { recursive: true });
      if (name && IS_MAC) spawn('open', ['-R', docFile(key, name)], { detached: true, stdio: 'ignore' }).unref();
      else if (name && IS_WIN) spawn('explorer.exe', ['/select,', docFile(key, name)], { detached: true, stdio: 'ignore' }).unref();
      else reveal(dir);
      return send(res, 200, { ok: true });
    }
    if ((p === '/api/open-file' || p === '/api/reveal-file') && req.method === 'POST') {
      const { path: f } = await body(req);
      const real = f && canView(f);
      if (!real) return send(res, 404, { error: 'Fichier introuvable, ou hors des dossiers de tes conversations' });
      if (p === '/api/reveal-file') {
        const [cmd, args] = IS_MAC ? ['open', ['-R', real]] : IS_WIN ? ['explorer.exe', ['/select,', real]] : ['xdg-open', [path.dirname(real)]];
        spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
      } else reveal(real); // ouvre avec l'application par défaut
      return send(res, 200, { ok: true });
    }
    // Télécharger : copie le fichier dans le dossier Téléchargements (sans jamais écraser un fichier existant)
    // Modifier un document texte (Markdown, texte, HTML…) depuis la visionneuse : uniquement un fichier existant
    if (p === '/api/save-file' && req.method === 'POST') {
      const { path: f, text } = await body(req);
      const real = f && canView(f);
      if (!real || !fs.statSync(real).isFile()) return send(res, 404, { error: 'Fichier introuvable, ou hors des dossiers de tes conversations' });
      if (typeof text !== 'string') return send(res, 400, { error: 'Texte manquant' });
      if (!/\.(md|markdown|txt|csv|tsv|json|html?|svg|css|js|mjs|ts|py|sh|ya?ml|toml|xml|srt|vtt|log)$/i.test(real)) return send(res, 400, { error: 'Ce type de fichier ne se modifie pas ici' });
      fs.writeFileSync(real, text);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/download-file' && req.method === 'POST') {
      const { path: f } = await body(req);
      const real = f && canView(f);
      if (!real || !fs.statSync(real).isFile()) return send(res, 404, { error: 'Fichier introuvable, ou hors des dossiers de tes conversations' });
      const dir = path.join(HOME, 'Downloads'); fs.mkdirSync(dir, { recursive: true });
      const ext = path.extname(real), stem = path.basename(real, ext);
      for (let i = 1; i < 1000; i++) {
        const dest = path.join(dir, i === 1 ? stem + ext : `${stem} (${i})${ext}`);
        try { fs.copyFileSync(real, dest, fs.constants.COPYFILE_EXCL); return send(res, 200, { ok: true, dest, name: path.basename(dest) }); }
        catch (e) { if (e.code !== 'EEXIST') return send(res, 500, { error: 'Copie impossible : ' + e.message }); }
      }
      return send(res, 500, { error: 'Trop de fichiers du même nom dans Téléchargements' });
    }
    if (p === '/api/quit' && req.method === 'POST') {
      send(res, 200, { ok: true });
      for (const r of runs.values()) if (!r.ended) killGroup(r.proc, 'SIGTERM');
      setTimeout(() => process.exit(0), 200); return;
    }
    return send(res, 404, { error: 'Route inconnue' });
  } catch (e) {
    return send(res, 500, { error: e.message });
  }
});

function openBrowser(u) {
  const [cmd, args] = IS_MAC ? ['open', [u]] : IS_WIN ? ['rundll32', ['url.dll,FileProtocolHandler', u]] : ['xdg-open', [u]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}
server.on('error', async err => {
  // Déjà lancé ? On ouvre simplement la page existante.
  if (err.code === 'EADDRINUSE') {
    try {
      const r = await fetch(`http://localhost:${PORT}/ping`);
      if ((await r.json()).app === 'claude-pilot') { console.log('  Claude Pilot tourne déjà : ouverture de la page.'); if (OPEN_BROWSER) openBrowser(`http://localhost:${PORT}`); process.exit(0); }
    } catch {}
    console.error(`  Le port ${PORT} est déjà utilisé par un autre programme. Lance avec PORT=4848 par exemple.`);
    process.exit(1);
  }
  log('démarrage impossible', err.message); console.error(err.message); process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Claude Pilot est prêt : http://localhost:${PORT}\n  Claude Code utilisé : ${CLAUDE_BIN}\n  Données : ${DATA}\n`);
  if (OPEN_BROWSER) openBrowser(`http://localhost:${PORT}`);
  log('démarrage', VERSION, process.platform, 'node', process.version, CLAUDE_BIN);
  readDesktopRecords();
  runScan();
});
