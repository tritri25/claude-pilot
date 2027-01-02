/* Claude Pilot — interface */
'use strict';

const T = window.PILOT_TOKEN;
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

async function api(path, body) {
  const r = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-pilot-token': T, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  // Claude Pilot a redémarré : la page a un ancien jeton, on la recharge (au plus une fois toutes les 15 s)
  if (r.status === 401) {
    let last = 0; try { last = +sessionStorage.getItem('pilot-reload') || 0; } catch {}
    if (Date.now() - last > 15000) { try { sessionStorage.setItem('pilot-reload', Date.now()); sessionStorage.setItem('pilot-back', JSON.stringify({ id: S.current, text: $('#prompt')?.value || '' })); } catch {} location.reload(); }
  }
  if (!r.ok) throw new Error(j.error || 'Erreur ' + r.status);
  return j;
}

// ================== Routeur : tâche × profil → modèle / effort / thinking ==================
const TASKS = [
  { id: 'petit', label: 'Petite modif', hint: 'renommer, couleur, texte, typo' },
  { id: 'question', label: 'Question / résumé', hint: 'question simple, résumé, explication' },
  { id: 'contenu', label: 'Contenu', hint: 'post, mail, script, copywriting' },
  { id: 'bug', label: 'Corriger un bug', hint: 'bug classique, erreur identifiée' },
  { id: 'feature', label: 'Fonctionnalité', hint: 'nouvelle fonctionnalité, écran, script' },
  { id: 'analyse', label: 'Analyser un projet', hint: 'audit, comprendre un code' },
  { id: 'debug', label: 'Bug difficile', hint: 'problème introuvable, comportement bizarre' },
  { id: 'archi', label: 'Architecture', hint: 'refonte, structure, gros choix techniques' },
  { id: 'web', label: 'Recherche / navigateur', hint: 'chercher sur internet, utiliser Chrome, trouver une info ou une image' },
];
const ROUTES = {
  economie: { petit: ['haiku', 'low', 'off'], question: ['haiku', 'low', 'off'], contenu: ['haiku', 'medium', 'off'], bug: ['opus', 'low', 'off'], feature: ['opus', 'medium', 'léger'], analyse: ['opus', 'low', 'off'], debug: ['opus', 'high', 'on'], archi: ['opus', 'medium', 'on'] , web: ['opus', 'low', 'off']},
  equilibre: { petit: ['haiku', 'low', 'off'], question: ['haiku', 'medium', 'off'], contenu: ['sonnet', 'medium', 'off'], bug: ['opus', 'medium', 'léger'], feature: ['opus', 'high', 'léger'], analyse: ['opus', 'medium', 'léger'], debug: ['opus', 'high', 'on'], archi: ['opus', 'high', 'on'] , web: ['opus', 'medium', 'léger']},
  qualite: { petit: ['sonnet', 'low', 'off'], question: ['sonnet', 'medium', 'off'], contenu: ['sonnet', 'high', 'léger'], bug: ['opus', 'medium', 'on'], feature: ['opus', 'high', 'on'], analyse: ['opus', 'high', 'on'], debug: ['opus', 'xhigh', 'on'], archi: ['opus', 'xhigh', 'on'] , web: ['opus', 'high', 'on']},
};
// Modèle et effort réellement utilisés : ce que tu as choisi dans Réglages, sinon la valeur d'origine du profil
// Tâches perso (Réglages) : { id: 'u-…', label, hint (mots-clés), model, effort }, mêmes pour tous les profils
const userTasks = () => S.state.userTasks || [];
const allTasks = () => TASKS.concat(userTasks());
function route(profile, task) {
  const u = userTasks().find(t => t.id === task);
  if (u) return [u.model, u.effort, 'off', false];
  if (!ROUTES[profile][task]) task = 'question';
  const [m, e, th] = ROUTES[profile][task];
  const c = S.state.customRoutes?.[profile]?.[task];
  return [c?.[0] || m, c?.[1] || e, th, !!c];
}
const WHY = {
  petit: 'Tâche évidente : un modèle rapide suffit, inutile de le faire réfléchir.',
  question: 'Une réponse courte, pas de code à écrire : léger et rapide.',
  contenu: "De l'écriture : Sonnet écrit très bien sans la facture d'Opus.",
  bug: 'Tout ce qui touche au développement passe par Opus, le meilleur pour corriger un bug.',
  feature: 'Développement : Opus, le meilleur modèle pour coder.',
  analyse: "Analyse : cadre bien le périmètre pour qu'il ne lise pas tout le projet.",
  debug: 'Problème dur à diagnostiquer : ici le raisonnement poussé vaut son prix.',
  archi: "Décisions structurantes : c'est exactement pour ça qu'Opus existe.",
  web: 'Recherche et navigateur : Opus, le seul qui s’en sort vraiment bien.',
};
const PROFILES = [
  { id: 'economie', label: 'Économie max' },
  { id: 'equilibre', label: 'Équilibré' },
  { id: 'qualite', label: 'Qualité max' },
];
const MODEL_NAMES = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', 'claude-fable-5-2': 'Fable 5.2' };
const EFFORTS = { low: 'Faible', medium: 'Moyen', high: 'Élevé', xhigh: 'Très élevé', max: 'Max' };
const THINK = { off: 'Thinking minimal', 'léger': 'Thinking léger', on: 'Thinking poussé' };
const PERMS = [
  ['auto', 'Auto (Claude décide)'],
  ['acceptEdits', 'Accepter les modifs'],
  ['plan', 'Plan (lecture seule)'],
  ['bypassPermissions', 'Tout autoriser'],
];
const SCOPE_TEXT = "\n\nPérimètre : travaille uniquement sur les fichiers nécessaires à cette tâche. N'explore pas le reste du projet sans raison et propose la modification la plus courte possible.";

function detectTask(text) {
  const t = (text || '').toLowerCase();
  if (!t.trim()) return null;
  for (const u of userTasks()) if (String(u.hint || '').toLowerCase().split(',').map(k => k.trim()).some(k => k && t.includes(k))) return u.id;
  if (/archi|refacto|refonte|restructur|migr(er|ation)|toute l'app/.test(t)) return 'archi';
  if (/(comprends pas|aucune idée|bizarre|introuvable|toujours pas|depuis des heures|intermittent)/.test(t)) return 'debug';
  if (/bug|erreur|error|crash|marche pas|fonctionne pas|cass|corrige|fix|plante/.test(t)) return 'bug';
  if (/navigateur|chrome|sur (internet|le web|google)|recherche[sr]? |cherche|trouve(-moi)? |photo de|image de|en ligne|site web|scrap/.test(t)) return 'web';
  if (/renomm|couleur|typo|faute|remplace|change (le|la|les) (texte|titre|mot)|padding|marge|police/.test(t)) return 'petit';
  if (/analys|audit|passe en revue|review|explique(-moi)? (le|ce) (code|projet)/.test(t)) return 'analyse';
  if (/ajoute|crée|créer|construis|développe|implémente|fonctionnalit|nouvel écran|dashboard|script/.test(t)) return 'feature';
  if (/écris|rédige|post|caption|mail|e-mail|newsletter|accroche|hook|copy|texte de vente/.test(t)) return 'contenu';
  if (/résume|c'est quoi|qu'est-ce|comment |pourquoi|explique/.test(t)) return 'question';
  return t.length > 400 ? 'feature' : 'question';
}

// ================== État ==================
const S = {
  sessions: [], state: { pins: [], profile: 'equilibre', lastCwd: '', permissionMode: 'auto' },
  quota: null, scan: {}, recentFolders: [],
  view: 'home', current: null, draftCwd: null,
  search: '', openFolders: new Set(), sort: { key: 'lastActivity', dir: -1 },
  messages: new Map(), live: new Map(), // sessionId|'draft' -> live run
  composer: { task: null, model: '', effort: '', scope: true, open: false },
  openSteps: new Set(), showFolders: false,
  docs: new Map(), attach: [], uploaded: new Set(), wasRunning: new Set(), done: loadDone(), planTexts: [], found: new Map(), draftDocsKey: null, docsOpen: false, allDocs: null,
};

// Conversations terminées que tu n'as pas encore rouvertes (gardé dans ce navigateur)
function loadDone() { try { return new Set(JSON.parse(localStorage.getItem('pilot-done') || '[]')); } catch { return new Set(); } }
function saveDone() { try { localStorage.setItem('pilot-done', JSON.stringify([...S.done].slice(-200))); } catch {} }
function markDone(id) {
  if (!id) return;
  // déjà sous tes yeux (conversation ouverte, fenêtre visible) : pas de vert, tu as vu la fin
  if (S.view === 'session' && S.current === id && document.visibilityState === 'visible') { if (S.done.delete(id)) saveDone(); renderSide(); return; }
  S.done.add(id); saveDone();
  renderSide();
}
// Tu reviens sur la fenêtre alors que cette conversation est déjà ouverte : tu vois la fin, plus besoin du vert
function seen() { if (S.view === 'session' && document.visibilityState === 'visible' && S.done.delete(S.current)) { saveDone(); renderSide(); } }
document.addEventListener('visibilitychange', seen); window.addEventListener('focus', seen);

// ================== Formats ==================
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const fmtCost = v => v == null ? '—' : usd.format(v);
function fmtK(n) { if (!n) return '0'; if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',') + ' M'; if (n >= 1e3) return Math.round(n / 1e3) + ' k'; return String(n); }
function ago(ms) {
  if (!ms) return '';
  const d = Date.now() - ms, m = 60e3, h = 60 * m, day = 24 * h;
  if (d < m) return "à l'instant";
  if (d < h) return `il y a ${Math.floor(d / m)} min`;
  if (d < day) return `il y a ${Math.floor(d / h)} h`;
  if (d < 2 * day) return 'hier';
  if (d < 7 * day) return `il y a ${Math.floor(d / day)} j`;
  return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
function shortModel(m) {
  if (!m) return '';
  const k = Object.keys(MODEL_NAMES).find(k => m.includes(k));
  if (k) return MODEL_NAMES[k] + (m.match(/(\d+)-(\d+)$/) && k !== 'claude-fable-5-2' ? ' ' + m.match(/(\d+)-(\d+)$/).slice(1).join('.') : '');
  return m.replace('claude-', '');
}
function modelColor(m) { m = m || ''; return m.includes('opus') ? 'violet' : m.includes('sonnet') ? 'blue' : m.includes('haiku') ? 'green' : m.includes('fable') ? 'orange' : ''; }
function ctxLevel(ctx) { return ctx >= 200e3 ? 'bad' : ctx >= 80e3 ? 'warn' : 'ok'; }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2600); }
async function copy(text) { await navigator.clipboard.writeText(text); toast('Copié ✓'); }

// Markdown minimal et sûr (on échappe d'abord)
// Les « > » en début de ligne (citations) : jamais affichés ni copiés, sauf dans du code
const noQuote = t => String(t ?? '').split(/(```[\s\S]*?(?:```|$))/).map((x, i) => i % 2 ? x : x.replace(/^[ \t]*(?:>[ \t]?)+/gm, '')).join('');
function md(src) {
  src = noQuote(src);
  const blocks = [];
  let s = String(src || '').replace(/```(\w*)\n?([\s\S]*?)```/g, (_, l, code) => { blocks.push(code.replace(/\n$/, '')); return `\u0000${blocks.length - 1}\u0000`; });
  s = esc(s);
  const fileLink = (label, p) => `<a class="file-link" data-file="${p}">${label}</a>`;
  const inline = x => x
    .replace(/`([^`]+)`/g, (m, c) => isPath(c.replace(/&amp;/g, '&')) ? fileLink(`<code>${c}</code>`, c) : `<code>${c}</code>`)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/!?\[([^\]]*)\]\((?:&lt;)?((?:[^()\n]|\([^()\n]*\))+?)(?:&gt;)?\)/g, (m, l, p) => isPath(p.replace(/&amp;/g, '&')) ? fileLink(l || p.split(/[\\/]/).pop(), p) : `<code>${l}</code>`);
  const out = []; let list = null; let table = null;
  const flushList = () => { if (list) { out.push(`<${list.t}>${list.items.map(i => `<li>${inline(i)}</li>`).join('')}</${list.t}>`); list = null; } };
  const flushTable = () => { if (table) { out.push('<table>' + table.map((r, i) => '<tr>' + r.map(c => i === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</table>'); table = null; } };
  for (const line of s.split('\n')) {
    let m;
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushList();
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
      (table = table || []).push(line.trim().slice(1, -1).split('|').map(c => c.trim()));
      continue;
    } else flushTable();
    if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { if (!list || list.t !== 'ul') { flushList(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (!list || list.t !== 'ol') { flushList(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    flushList();
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) { out.push(`<h3>${inline(m[2])}</h3>`); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); continue; }
    if (/^\u0000\d+\u0000$/.test(line.trim())) { out.push(line.trim()); continue; }
    if (line.trim() === '') { out.push(''); continue; }
    out.push(`<p>${inline(line)}</p>`);
  }
  flushList(); flushTable();
  return out.join('\n').replace(/\u0000(\d+)\u0000/g, (_, i) => `<pre class="snippet"><button class="copy" data-copy="${esc(blocks[i])}">Copier</button><code>${esc(blocks[i])}</code></pre>`);
}

// ================== Données ==================
async function loadSessions() {
  try {
    const j = await api('/api/sessions');
    S.sessions = j.sessions; S.scan = j.scan; S.recentFolders = j.recentFolders || []; S.quota = j.quota;
    // Travail fini côté serveur mais la page a raté la fin (connexion coupée) : on débloque l'affichage
    for (const [k, live] of S.live) {
      if (!live.running || !live.runId || !live.sessionId || Date.now() - (live.startedAt || 0) < 20000) continue;
      const ss = j.sessions.find(s => s.id === live.sessionId); if (!ss || ss.running) continue;
      live.running = live.thinking = live.stopping = false; live.es?.close(); S.live.delete(k);
      const back = (live.queue || []).splice(0);
      if (S.current === live.sessionId && S.view === 'session') openSession(live.sessionId); else renderComposerState();
      const ta = $('#prompt'); // les messages en attente reviennent dans la zone de saisie : rien ne part tout seul, rien n'est perdu
      if (back.length && ta && S.current === live.sessionId) { ta.value = [...back.map(m => m.text), ta.value].filter(Boolean).join('\n\n'); autoGrow(ta); }
    }
    // une conversation qui travaillait et qui s'arrête → terminée (vert)
    const now = new Set(S.sessions.filter(isRunning).map(s => s.id));
    for (const id of S.wasRunning) if (!now.has(id)) markDone(id);
    for (const id of now) S.done.delete(id);
    S.wasRunning = now;
    if (!S.live.get('draft')?.running && S.sessions.some(s => s.running && !S.live.get(s.id)?.running)) attachRuns(); // demande reçue d'un autre ordinateur
    renderSide(); renderQuota();
    if (S.view === 'home') renderHomeData();
    if (S.view === 'session') renderSessionHead();
    offline(false);
  } catch (e) { if (e instanceof TypeError) offline(true); else $('#scanInfo').textContent = '⚠️ ' + e.message; }
}
// Deux essais ratés de suite : Claude Pilot est arrêté. Le bandeau disparaît seul dès qu'il répond.
function offline(down) {
  offline.n = down ? (offline.n || 0) + 1 : 0;
  let b = $('#offline');
  if (offline.n < 2) { b?.remove(); return; }
  if (b) return;
  b = document.createElement('div'); b.id = 'offline'; b.className = 'offline';
  b.innerHTML = '<span class="spin"></span><span><b>Claude Pilot est arrêté.</b> Rouvre l’application : cette page se reconnecte toute seule, rien n’est perdu.</span>';
  document.body.appendChild(b);
}
const byId = id => S.sessions.find(s => s.id === id);

function knownFolders() {
  const map = new Map();
  for (const s of S.sessions) if (!s.scratch && s.cwd) {
    const f = map.get(s.cwd) || { cwd: s.cwd, name: s.folder, last: 0, n: 0 };
    f.n++; f.last = Math.max(f.last, s.lastActivity); map.set(s.cwd, f);
  }
  for (const p of S.recentFolders) if (!map.has(p)) map.set(p, { cwd: p, name: p.split('/').pop(), last: 0, n: 0 });
  if (S.state.lastCwd && !map.has(S.state.lastCwd)) map.set(S.state.lastCwd, { cwd: S.state.lastCwd, name: S.state.lastCwd.split('/').pop(), last: Date.now(), n: 0 });
  return [...map.values()].sort((a, b) => b.last - a.last);
}

// ================== Pilo, la mascotte (lunettes d'aviateur) ==================
const PILO = `<img class="pilo" src="/pilo.png" alt="" aria-hidden="true">`;

// ================== Icônes (trait fin) ==================
const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  chart: '<path d="M4 20V11M10 20V5M16 20v-6M21 20H3"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  download: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  terminal: '<path d="m5 8 4 4-4 4M12 16h7"/><rect x="2" y="3" width="20" height="18" rx="3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/>',
  clip: '<path d="M20.5 11.5 12 20a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.7-7.7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  screen: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  tune: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3"/>',
};
const ic = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24">${ICONS[n] || ''}</svg>`;
function hydrateIcons(root = document) { $$('[data-ic]', root).forEach(el => { el.outerHTML = ic(el.dataset.ic); }); }

// Épinglées : d'abord dans l'ordre où tu les as épinglées ici, puis celles étoilées dans l'app Claude
function pinnedSessions() {
  const order = new Map(S.state.pins.map((id, i) => [id, i]));
  return S.sessions.filter(s => s.pinned).sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9) || b.lastActivity - a.lastActivity);
}

// ================== Barre latérale ==================
function matches(s) {
  if (!S.search) return true;
  const q = S.search.toLowerCase();
  return (s.title + ' ' + s.folder + ' ' + s.lastPrompt).toLowerCase().includes(q);
}
// le compactage automatique ne compte pas comme un travail : la carte reste « Terminé »
const hidden = l => !!(l?.running && l.auto && !l.spoke);
function isRunning(s) { const l = S.live.get(s.id); return !hidden(l) && (s.running || l?.running); }
function convHTML(s) {
  const active = S.view === 'session' && S.current === s.id ? ' active' : '';
  const st = isRunning(s) ? 'working' : S.done.has(s.id) ? 'done' : '';
  const badge = st === 'working' ? '<span class="st-ic"><span class="spin st"></span></span>' : st === 'done' ? `<span class="st-ic">${ic('check')}</span>` : '';
  return `<div class="conv${active}${st ? ' is-' + st : ''}" data-open="${s.id}">
    <div class="conv-title">${badge}<span style="overflow:hidden;text-overflow:ellipsis">${esc(s.title)}</span></div>
    <div class="conv-meta">${st === 'working' ? 'Claude travaille…' : st === 'done' ? 'Terminé · ' + ago(s.lastActivity) : esc(s.folder) + ' · ' + ago(s.lastActivity)}</div>
    <span class="conv-actions"><button class="icon-btn" data-rename="${s.id}" title="Renommer">${ic('pencil')}</button><button class="icon-btn pin-btn${s.pinned ? ' on' : ''}" data-pin="${s.id}" title="${s.pinned ? 'Désépingler' : 'Épingler'}">${ic('star')}</button></span>
  </div>`;
}
function renderSide() {
  if ($('#sideList .rename-input')) return; // ne pas casser un renommage en cours
  const list = S.sessions.filter(matches);
  const pinned = pinnedSessions().filter(matches);
  const others = list.filter(s => !s.pinned), recent = others.slice(0, S.sideMax || 25);
  let h = '';
  if (pinned.length) h += `<div class="side-label">Épinglées</div>${pinned.map(convHTML).join('')}`;
  h += `<div class="side-label">${S.search ? 'Résultats' : 'Récentes'}</div>${recent.map(convHTML).join('') || '<div class="conv-meta" style="padding:6px 12px">Aucune conversation</div>'}${others.length > recent.length ? `<button class="link-btn" data-more>Afficher plus (${others.length - recent.length})</button>` : ''}`;
  const folders = new Map();
  for (const s of list) { const k = s.scratch ? '__scratch' : s.cwd; if (!folders.has(k)) folders.set(k, { name: s.scratch ? 'Sans dossier' : s.folder, cwd: s.cwd, items: [] }); folders.get(k).items.push(s); }
  h += `<div class="side-label click" data-togglefolders>Par dossier ${ic('chev', S.showFolders ? 'rot' : '')}</div>`;
  if (S.showFolders || S.search) for (const [k, f] of folders) {
    const open = S.openFolders.has(k);
    h += `<button class="folder-row${open ? ' open' : ''}" data-folder="${esc(k)}">${ic('chev', 'chev')}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</span><span class="n">${f.items.length}</span></button>`;
    if (open) h += `<div class="folder-children">${k !== '__scratch' ? `<button class="link-btn" data-newin="${esc(f.cwd)}">+ Nouvelle session ici</button>` : ''}${f.items.map(convHTML).join('')}</div>`;
  }
  if (renderSide.h !== h || !$('#sideList').children.length) { const g = $('#sideList > .glide'); $('#sideList').innerHTML = renderSide.h = h; if (g) $('#sideList').prepend(g); } // rien n'a changé : on ne touche à rien
  const act = $('#sideList .conv.active');
  glide($('#sideList'), act, 'conv');
  $('#sideList > .glide')?.classList.toggle('run', !!act?.classList.contains('is-working'));
  const sc = S.scan;
  $('#scanInfo').textContent = sc.running && sc.total > 5 ? `Lecture de l'historique… ${sc.done}/${sc.total}` : '';
}

// ================== Limites (mesurées par l'app Claude) ==================
function quotaPill() {
  const q = S.quota; if (!q) return '';
  const cls = v => v >= 80 ? 'bad' : v >= 50 ? 'warn' : '';
  const at = t => t ? new Date(t).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const tip = `Relevé ${ago(q.t)}` + (q.fiveReset ? ` · 5 h remise à zéro ${at(q.fiveReset)} · semaine ${at(q.weekReset)}` : '');
  return `<div class="pill" title="${esc(tip)}">Limite 5 h <b class="${cls(q.fiveHour)}">${q.fiveHour} %</b><span class="sep"></span>Semaine <b class="${cls(q.week)}">${q.week} %</b></div>`;
}
function renderQuota() { $$('[data-quota]').forEach(el => { el.innerHTML = quotaPill(); }); }

// Pastille qui glisse jusqu'à l'élément actif du menu (section ou conversation).
// La liste des conversations est souvent redessinée : on repart de la dernière position connue.
const glidePos = {};
function glide(box, target, key) {
  if (!box) return;
  let pill = box.querySelector(':scope > .glide');
  const fresh = !pill;
  if (fresh) { pill = document.createElement('div'); pill.className = 'glide'; box.prepend(pill); }
  if (!target) { pill.style.opacity = '0'; glidePos[key] = null; return; }
  const pos = { y: target.offsetTop, x: target.offsetLeft, w: target.offsetWidth, h: target.offsetHeight };
  const prev = glidePos[key];
  const place = (p, o) => Object.assign(pill.style, { transform: `translateY(${p.y}px)`, left: p.x + 'px', width: p.w + 'px', height: p.h + 'px', opacity: o });
  if (fresh || !prev) { pill.style.transition = 'none'; place(prev || pos, prev ? 1 : 0); void pill.offsetHeight; pill.style.transition = ''; }
  place(pos, 1);
  if (prev && (prev.y !== pos.y)) { target.classList.remove('pop'); void target.offsetWidth; target.classList.add('pop'); }
  glidePos[key] = pos;
}

// ================== Navigation ==================
// La dictée s'arrête quand tu changes de conversation ou de page
function stopDictation() {
  const d = dict; if (!d) return;
  d.userStop = d.away = true; dict = null; $('#micBtn')?.classList.remove('rec', 'busy');
  if (d.rec) { d.rec.onresult = null; try { d.rec.abort(); } catch {} }
  if (!d.done) closeMic(d);
}
function show(view) {
  if (view !== 'session' && view !== S.view) stopDictation();
  S.view = view;
  for (const v of ['home', 'session', 'track', 'library', 'info', 'docs']) $('#view-' + v).classList.toggle('hidden', v !== view);
  // un seul composer dans la page à la fois (les #prompt sont uniques)
  if (view !== 'home') $('#view-home').innerHTML = '';
  if (view !== 'session') $('#view-session').innerHTML = '';
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  glide($('.nav'), $('.nav-item.active'), 'nav');
  if (view === 'home') { S.current = null; detachDraft(); if (!S.attach.length) S.draftDocsKey = null; renderHome(); }
  if (view === 'track') renderTrack();
  if (view === 'library') renderLibrary();
  if (view === 'info') renderInfo();
  if (view === 'docs') renderDocsPage();
  renderSide();
}
async function openSession(id) {
  if (S.current !== id) { S.attach = []; stopDictation(); }
  if (S.done.delete(id)) saveDone();
  S.current = id; S.draftCwd = null; S.composer.open = false;
  const old = S.live.get(id); if (old && !old.running) S.live.delete(id);
  show('session');
  renderSessionView();
  if (!S.live.get(id)?.running) {
    try { const j = await api(`/api/session/${id}/messages`); S.messages.set(id, j.messages); } catch (e) { toast(e.message); }
    if (S.current === id) renderMsgs(true);
  } else if (!S.messages.has(id)) { // page rechargée pendant un travail : l'historique, puis le direct
    try { const j = await api(`/api/session/${id}/messages?before=${S.live.get(id).startedAt || 0}`); S.messages.set(id, j.messages); } catch {}
    if (S.current === id) renderMsgs(true);
  }
}
function newSession(cwd) {
  stopDictation(); detachDraft();
  S.current = null; S.composer.open = false; S.attach = []; S.draftDocsKey = null;
  S.draftCwd = cwd || S.state.lastCwd || knownFolders()[0]?.cwd || '';
  show('session');
  renderSessionView();
  setTimeout(() => $('#prompt')?.focus(), 30);
}

// ================== Composer (accueil + session) ==================
function recoFor(text) {
  const task = S.composer.task || detectTask(text);
  if (!task) return null;
  const [model, effort, think] = route(S.state.profile, task);
  return { task, model, effort, think, auto: !S.composer.task };
}
function folderSelectHTML(current) {
  const opts = knownFolders().map(f => `<option value="${esc(f.cwd)}"${f.cwd === current ? ' selected' : ''}>${esc(f.name)}</option>`).join('');
  return `<label class="sel folder-pick" title="Dossier de travail">${ic('folder')}<select id="cwdSel">${current ? '' : '<option value="">Choisir un dossier…</option>'}${opts}<option value="__pick">Autre dossier…</option></select></label>`;
}
function composerHTML({ withFolder, placeholder, sendLabel }) {
  const c = S.composer;
  return `<div class="composer" id="composer">
    <div class="queue-box hidden" id="queueBox"></div>
    <div class="attach-row hidden" id="attachRow"></div>
    <div class="voice"><textarea id="prompt" placeholder="${esc(placeholder)}"></textarea><div class="voice-text" aria-hidden="true"></div></div>
    <div class="bar">
      <label class="cfg-btn" title="Joindre un document">${ic('clip')}<input type="file" multiple hidden id="attachInput"></label>
      <button class="cfg-btn" id="micBtn" title="Parler à Claude (dictée)">${ic('mic')}<span class="wave">${'<i></i>'.repeat(7)}</span></button>
      ${withFolder ? folderSelectHTML(S.draftCwd) : ''}
      ${withFolder ? targetHTML() : ''}
      <span class="quick" id="quickModels">${QUICK.map(([m, e, l]) => `<button class="q-btn" data-quick="${m}|${e}" title="${MODEL_NAMES[m]}, effort ${EFFORTS[e].toLowerCase()}">${l}</button>`).join('')}</span>
      <button class="cfg-btn${c.open ? ' open' : ''}" id="cfgBtn" title="Tous les réglages : modèle, effort, permissions">${ic('tune')}<span id="cfgLabel"></span></button>
      <span class="grow"></span>
      <button class="btn btn-dark btn-sm hidden" id="stopBtn">${ic('stop')} Stop</button>
      <button class="btn btn-primary" id="sendBtn">${esc(sendLabel)} ${ic('arrow')}</button>
    </div>
    <div class="opts${c.open ? '' : ' hidden'}" id="opts">
      <div class="row">
        <label class="sel">Tâche <select id="taskSel"><option value="">Détection auto</option>${allTasks().map(t => `<option value="${t.id}"${c.task === t.id ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>
        <label class="sel">Modèle <select id="modelSel"><option value="">Auto</option>${Object.entries(MODEL_NAMES).map(([k, v]) => `<option value="${k}"${c.model === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="sel">Effort <select id="effortSel"><option value="">Auto</option>${Object.entries(EFFORTS).map(([k, v]) => `<option value="${k}"${c.effort === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="sel">Permissions <select id="permSel">${PERMS.map(([k, v]) => `<option value="${k}"${S.state.permissionMode === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="check" title="Ajoute une consigne pour qu'il n'explore pas tout le projet"><input type="checkbox" id="scopeChk"${c.scope ? ' checked' : ''}> Cadrer la demande</label>
      </div>
      <div class="why" id="why"></div>
    </div>
  </div>
  <div class="warn-line hidden" id="warnLine" style="margin-top:10px"></div>`;
}
// Trois choix en un clic : Haiku effort moyen, Sonnet effort élevé, Opus effort élevé (re-cliquer = retour en Auto)
const QUICK = [['haiku', 'medium', 'Haiku'], ['sonnet', 'high', 'Sonnet'], ['opus', 'high', 'Opus']];
function setQuick(v) {
  const [m, e] = v.split('|');
  const on = S.composer.model === m && S.composer.effort === e;
  S.composer.model = on ? '' : m; S.composer.effort = on ? '' : e;
  const ms = $('#modelSel'), es = $('#effortSel'); if (ms) ms.value = S.composer.model; if (es) es.value = S.composer.effort;
  updateReco();
}
function updateReco() {
  $$('#quickModels .q-btn').forEach(b => b.classList.toggle('on', b.dataset.quick === `${S.composer.model}|${S.composer.effort}`));
  const lab = $('#cfgLabel'); if (!lab) return;
  const text = $('#prompt')?.value || '';
  const r = recoFor(text);
  const m = S.composer.model || r?.model, e = S.composer.effort || r?.effort;
  const manual = S.composer.model || S.composer.effort || S.composer.task;
  lab.innerHTML = m ? `${MODEL_NAMES[m]} · effort ${EFFORTS[e].toLowerCase()} <small>${manual ? 'manuel' : 'auto'}</small>` : 'Auto <small>selon ta demande</small>';
  const why = $('#why');
  if (why) why.innerHTML = r ? `<b>${esc(allTasks().find(t => t.id === r.task)?.label || '')}</b> : ${WHY[r.task] || 'Ta tâche perso : le modèle et l’effort que tu as choisis.'}` : 'Décris ta tâche : le modèle et l’effort sont choisis selon ton profil (' + esc(PROFILES.find(p => p.id === S.state.profile).label) + ').';
  const sess = S.current && byId(S.current);
  const wl = $('#warnLine');
  if (wl) {
    const warn = sess && m && sess.ctx > 50e3 && sess.model && !sess.model.includes(m);
    wl.classList.toggle('hidden', !warn);
    if (warn) wl.innerHTML = `Cette session tourne sur <b>${esc(shortModel(sess.model))}</b> avec ${fmtK(sess.ctx)} tokens de contexte : changer de modèle ici recharge tout. Pour une petite tâche, une nouvelle session coûte moins.`;
  }
}
// Envoyer la nouvelle demande vers un autre ordinateur relié (Réglages → Plusieurs ordinateurs)
const targetHTML = () => S.sync?.machines?.length ? `<label class="sel" id="targetWrap" title="Sur quel ordinateur Claude travaille">${ic('screen')}<select id="targetSel"><option value="">Cet ordinateur</option>${S.sync.machines.map(m => `<option value="${m.id}"${S.composer.target === m.id ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : '';
async function loadSync() { try { S.sync = await api('/api/sync'); } catch { S.sync = null; } }
async function sendAway(text, cwd) {
  const to = S.composer.target, name = S.sync.machines.find(m => m.id === to)?.name || 'l’autre ordinateur', r = recoFor(text), ta = $('#prompt'), files = S.attach.map(a => a.path);
  stopDictation();
  try {
    await api('/api/sync/send', { to, prompt: S.composer.scope ? text + SCOPE_TEXT : text, model: S.composer.model || r?.model || '', effort: S.composer.effort || r?.effort || '', folder: byId(S.current)?.folder || String(cwd || '').split(/[\\/]/).pop(), files });
    S.attach = []; renderAttach(); if (ta) { ta.value = ''; autoGrow(ta); }
    S.composer.target = ''; if ($('#targetSel')) $('#targetSel').value = '';
    toast(`Envoyé vers ${name} : Claude démarre là-bas dès que le dossier est synchronisé`);
  } catch (e) { toast(e.message); }
}
function bindComposer(root) {
  const tg = $('#targetSel', root); if (tg) tg.onchange = e => { S.composer.target = e.target.value; };
  const ta = $('#prompt', root);
  ta.value = texts.get(S.current || 'draft') || ''; if (ta.value) autoGrow(ta);
  ta.addEventListener('input', () => { autoGrow(ta); updateReco(); });
  ta.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); uploadFiles(f, { attach: true }); } });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  $('#cfgBtn', root).onclick = () => { S.composer.open = !S.composer.open; $('#opts', root).classList.toggle('hidden', !S.composer.open); $('#cfgBtn', root).classList.toggle('open', S.composer.open); };
  $('#taskSel', root).onchange = e => { S.composer.task = e.target.value || null; updateReco(); };
  $('#modelSel', root).onchange = e => { S.composer.model = e.target.value; updateReco(); };
  $('#effortSel', root).onchange = e => { S.composer.effort = e.target.value; updateReco(); };
  $('#permSel', root).onchange = e => { S.state.permissionMode = e.target.value; api('/api/state', { permissionMode: e.target.value }); };
  $('#scopeChk', root).onchange = e => { S.composer.scope = e.target.checked; };
  $('#sendBtn', root).onclick = () => send();
  $('#micBtn', root).onclick = () => toggleDictation();
  if (dict) $('#micBtn', root).classList.add(dict.done ? 'busy' : 'rec'); // la dictée continue quand l'écran se redessine
  $('#attachInput', root).onchange = e => { const f = [...e.target.files]; e.target.value = ''; uploadFiles(f, { attach: true }); };
  renderAttach();
  $('#stopBtn', root).onclick = stopRun;
  bindFolderSelect(root);
  updateReco();
}
function bindFolderSelect(root) {
  const cs = $('#cwdSel', root); if (!cs) return;
  cs.onchange = async e => {
    if (e.target.value === '__pick') {
      toast('Choisis le dossier dans la fenêtre qui s’ouvre…');
      try { const j = await api('/api/pick-folder', {}); if (j.path) { S.draftCwd = j.path; S.state.lastCwd = j.path; api('/api/state', { lastCwd: j.path }); } } catch (err) { toast(err.message); }
      $('.folder-pick', root).outerHTML = folderSelectHTML(S.draftCwd);
      bindFolderSelect(root);
    } else S.draftCwd = e.target.value;
  };
}
// Dictée vocale : ta voix devient du texte dans la zone de saisie (reconnaissance vocale du navigateur).
// - elle reste allumée jusqu'à ce que tu recliques sur le micro (Chrome la coupe après un silence : on la relance) ;
// - elle s'arrête toute seule à l'envoi d'un message (et au changement de conversation) ;
// - si le texte change sans elle (envoi, message en attente remis, frappe), elle repart de ce texte sans le doubler.
// Dictée précise (Whisper, si installé) : le texte du navigateur sert de brouillon pendant que tu parles,
// puis il est remplacé par la version de Whisper quand tu recliques sur le micro ou que tu envoies.
let dict = null, precise = null;
async function toggleDictation() {
  if (dict) { finishDictation(); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const v = $('#prompt')?.value || '', d = dict = { userStop: false, quick: 0, from: v, last: v };
  $('#micBtn')?.classList.add('rec');
  if (SR) startRec(d);
  if (precise == null) precise = await api('/api/dictation').then(j => j.precise, () => null);
  if (precise && dict === d && !d.done) try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, autoGainControl: true } });
    d.mr = new MediaRecorder(stream); d.chunks = []; d.mr.ondataavailable = e => d.chunks.push(e.data);
    if (dict !== d || d.done) closeMic(d); else { d.mr.start(); wave(d, stream); }
  } catch { d.mr = null; }
  if (!SR && !d.mr && dict === d) { stopDictation(); toast('La dictée n’est pas disponible dans ce navigateur : utilise Chrome, Edge ou Safari'); }
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches; // réglage « réduire les animations » de l'ordinateur
// Les barres du bouton micro suivent ta voix (sans Whisper : simple ondulation, voir .wave)
function wave(d, stream) {
  if (calm()) return;
  const ctx = new AudioContext(), an = ctx.createAnalyser(), f = new Uint8Array(128);
  an.fftSize = 256; an.smoothingTimeConstant = .7; ctx.createMediaStreamSource(stream).connect(an);
  (function draw() {
    if (dict !== d || d.done) { ctx.close(); $('#micBtn .wave')?.classList.remove('live'); return; }
    an.getByteFrequencyData(f);
    const w = $('#micBtn .wave'); w?.classList.add('live');
    if (w) [...w.children].forEach((b, i) => { const k = 1 + Math.abs(i - 3) * 3; b.style.transform = `scaleY(${Math.max(.18, Math.min(1, (f[k] + f[k + 1] + f[k + 2]) / 560))})`; });
    requestAnimationFrame(draw);
  })();
}
function closeMic(d) { if (!d.mr) return; try { if (d.mr.state !== 'inactive') d.mr.stop(); } catch {} d.mr.stream.getTracks().forEach(t => t.stop()); }
// Fin de la dictée : renvoie le texte complet de la zone de saisie
function finishDictation() {
  const d = dict; if (!d || d.done) return d?.done;
  d.userStop = true;
  if (d.rec) { d.rec.onresult = null; try { d.rec.abort(); } catch {} }
  const draft = d.draft = $('#prompt')?.value || '';
  const edited = d.edited || (d.last !== undefined && draft !== d.last); // tu as corrigé à la main : on n'y touche pas
  if (d.mr?.state !== 'recording' || edited) { closeMic(d); dict = null; $('#micBtn')?.classList.remove('rec'); return Promise.resolve(draft); }
  $('#micBtn')?.classList.replace('rec', 'busy');
  return d.done = (async () => {
    let text = draft;
    try {
      const stopped = new Promise(r => { d.mr.onstop = r; }); closeMic(d); await stopped;
      const wav = await toWav(new Blob(d.chunks, { type: d.mr.mimeType }));
      const j = wav && await fetch('/api/dictation', { method: 'POST', headers: { 'x-pilot-token': T, 'content-type': 'audio/wav' }, body: wav }).then(r => r.json());
      const said = draft.slice(d.from.length).trim();
      if (j?.error) toast('Dictée précise indisponible : le texte du navigateur est gardé');
      else if (j?.text && j.text.length >= said.length / 2) text = (d.from.trim() ? d.from.replace(/\s*$/, ' ') : '') + j.text; // bien plus court : il manque un bout, on garde le brouillon
    } catch {}
    const ta = $('#prompt');
    if (!d.away && ta) { if (ta.value === draft) { ta.value = text; autoGrow(ta); updateReco(); if (text !== draft && !calm()) ta.animate(FX.fix, { duration: 350, easing: 'ease-out' }); } else text = ta.value; }
    if (dict === d) { dict = null; $('#micBtn')?.classList.remove('busy'); }
    return text;
  })();
}
// Son du micro → WAV 16 kHz, le format attendu par Whisper (rien si c'est du silence)
async function toWav(blob) {
  const pcm = (await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
  let peak = 0; for (const v of pcm) if (Math.abs(v) > peak) peak = Math.abs(v);
  if (peak < 0.01) return null;
  const b = new DataView(new ArrayBuffer(44 + pcm.length * 2)), str = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); b.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, 16000, true); b.setUint32(28, 32000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); str(36, 'data'); b.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return b.buffer;
}
// La phrase en cours a-t-elle disparu ? (Chrome la retouche sans cesse : on compare les mots, pas le texte exact)
function forgot(before, now) {
  const w = s => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [], old = w(before), cur = new Set(w(now));
  return old.length > 2 && old.filter(x => cur.has(x)).length < old.length / 2;
}
function startRec(d) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const ta = $('#prompt');
  if (d.last !== undefined && ta && ta.value !== d.last) d.edited = true;
  Object.assign(d, { base: ta?.value.trim() ? ta.value.replace(/\s*$/, ' ') : (ta?.value || ''), said: '', fin: '', tmp: '', skip: 0, n: 0, nf: 0, last: ta?.value ?? '', started: Date.now() });
  const rec = d.rec = new SR(); rec.lang = 'fr-FR'; rec.continuous = true; rec.interimResults = true;
  rec.onresult = e => {
    if (dict !== d || d.rec !== rec) return;
    const t = $('#prompt'); if (!t) return;
    if (t.value !== d.last) { // le texte a changé sans la dictée
      d.edited = true;
      if (d.said && t.value.endsWith(d.said)) d.base = t.value.slice(0, -d.said.length);
      else { d.base = t.value.trim() ? t.value.replace(/\s*$/, ' ') : ''; d.skip = d.n; d.fin = d.tmp = ''; }
    }
    // Chrome oublie parfois ce qu'il a entendu (silence, autre onglet) : le texte déjà affiché n'est jamais effacé, la suite s'écrit derrière
    let fin, tmp, nf;
    const read = () => { fin = tmp = ''; nf = 0; [...e.results].forEach((r, i) => { if (r.isFinal) nf = i + 1; if (i >= d.skip) r.isFinal ? (fin += r[0].transcript) : (tmp += r[0].transcript); }); return fin + tmp; };
    let reset = e.results.length < d.nf; if (reset) d.skip = 0;
    const all = read(); reset ||= !all.startsWith(d.fin);
    const rest = reset ? all : all.slice(d.fin.length);
    if (!rest.trim() && (reset || d.tmp.trim())) return;
    const gone = forgot(d.tmp, rest);
    if (reset || gone) { d.base = (d.base + d.fin + (gone ? d.tmp : '')).replace(/\s*$/, ' '); d.skip = reset ? 0 : Math.max(d.skip, d.nf); read(); }
    Object.assign(d, { fin, tmp, nf, n: e.results.length, said: /\S$/.test(d.base) ? fin + tmp : (fin + tmp).trimStart() });
    t.value = d.last = d.base + d.said; autoGrow(t); t.scrollTop = t.scrollHeight; updateReco();
  };
  rec.onerror = e => {
    if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) { d.fatal = true; toast(e.error === 'audio-capture' ? 'Aucun micro trouvé' : 'Autorise le micro pour Claude Pilot dans ton navigateur'); }
  };
  rec.onend = () => {
    if (dict !== d || d.done) return;
    d.quick = Date.now() - d.started < 2000 ? d.quick + 1 : 0;
    if (!d.userStop && !d.fatal && d.quick < 4) { try { startRec(d); return; } catch {} }
    if (d.mr?.state === 'recording') return; // Whisper continue d'écouter
    if (!d.userStop && !d.fatal) toast('La dictée s’est arrêtée : reclique sur le micro');
    dict = null; $('#micBtn')?.classList.remove('rec');
  };
  if (ta) voiceText(ta);
  try { rec.start(); $('#micBtn')?.classList.add('rec'); } catch { dict = null; $('#micBtn')?.classList.remove('rec'); }
}
const texts = new Map(); // texte pas encore envoyé, gardé pour chaque conversation quand l'écran change
function autoGrow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 260) + 'px'; if (ta.id === 'prompt') texts.set(S.current || 'draft', ta.value); voiceText(ta); }
// Pendant la dictée, les nouveaux mots apparaissent en douceur : une copie du texte, posée exactement sur la zone de saisie (dont le texte devient transparent)
function voiceText(ta) {
  const g = ta.nextElementSibling; if (!dict?.rec || dict.done || !g?.matches('.voice-text')) return;
  const words = ta.value.match(/\s+|\S+/g) || []; let n = 0;
  words.forEach((w, i) => {
    const old = g.children[i]; if (old) { if (old.textContent !== w) old.textContent = w; return; }
    const el = document.createElement('span'); el.textContent = w;
    if (dict.said) { el.className = 'new'; el.style.animationDelay = Math.min(n++, 12) * 18 + 'ms'; }
    g.append(el);
  });
  while (g.children.length > words.length) g.lastChild.remove();
  g.style.width = ta.clientWidth + 'px'; g.style.height = ta.clientHeight + 'px'; g.scrollTop = ta.scrollTop; ta.onscroll = () => { g.scrollTop = ta.scrollTop; };
  ta.parentNode.classList.add('on');
}

// ================== Envoi / exécution ==================
// opt : sessionId (envoyer dans une autre conversation que celle affichée), cwd, model, effort, attach, fromQueue
async function send(forcedPrompt, opt = {}) {
  // Rien d'écrit encore (dictée très courte) : on attend le texte précis. Si tu changes de conversation entre-temps, il part quand même dans la bonne.
  if (dict?.mr && forcedPrompt == null && !$('#prompt')?.value.trim()) {
    const d = dict; if (d.sending) return; d.sending = true;
    const id = S.current, cwd = (id && byId(id)?.cwd) || S.draftCwd, attach = S.attach.slice(), { model, effort } = S.composer;
    const t = (await finishDictation())?.trim();
    if (d.away) {
      if (!t) return;
      const r = recoFor(t); S.attach = S.attach.filter(a => !attach.includes(a));
      return send(t, { sessionId: id, cwd, attach, model: model || r?.model, effort: effort || r?.effort });
    }
  }
  const sid = 'sessionId' in opt ? opt.sessionId : S.current;
  const viewing = sid === S.current;
  const ta = viewing ? $('#prompt') : null;
  let text = forcedPrompt ?? ta?.value.trim();
  if (!text) return;
  // Dictée : le message part tout de suite à l'écran avec le brouillon ; Claude reçoit la version précise dès qu'elle est prête (2 à 3 s)
  const d = ta && forcedPrompt == null && dict?.mr ? dict : null, precised = d && finishDictation(), later = precised && text === d.draft.trim() ? precised : null;
  if (ta) bubbleFx('fly', text);
  const key = sid || 'draft';
  const prev = S.live.get(key);
  const sess = sid ? byId(sid) : null;
  const cwd = opt.cwd || sess?.cwd || prev?.cwd || S.draftCwd;
  if (!sid && viewing && S.composer.target && forcedPrompt == null) return sendAway((await later)?.trim() || text, cwd);
  if (!cwd) { toast("Choisis d'abord un dossier"); return; }
  // Claude travaille encore : la consigne lui est transmise en route ; à défaut (commande /…), elle attend son tour
  if (prev?.running && !opt.fromQueue) {
    const attach = opt.attach || S.attach.splice(0);
    if (ta) { ta.value = ''; autoGrow(ta); stopDictation(); }
    renderAttach();
    if (later || prev.pending || !prev.runId) { // affiché tout de suite, transmis dans l'ordre dès que la dictée est corrigée et Claude démarré
      const shown = { role: 'user', text };
      prev.items.push(shown); prev.spoke = true; if (viewing) renderMsgs(true);
      const turn = prev.pending = Promise.all([later, prev.pending]); text = (await turn)[0]?.trim() || text; if (text !== shown.text) bubbleFx('fix', text);
      if (prev.pending === turn) prev.pending = null;
      for (let i = 0; !prev.runId && prev.running && i < 300; i++) await new Promise(r => setTimeout(r, 100));
      prev.items.splice(prev.items.indexOf(shown), 1);
      if (prev.stopping || !prev.runId) { queueMsgs(); return giveBack(text, attach, prev.sessionId || sid); }
    }
    // Claude reçoit la consigne en route : il l'ajoute à ce qu'il fait, sans s'arrêter
    if ((!text.startsWith('/') || prev.bg) && prev.runId && !prev.stopping) {
      try { if ((await api(`/api/run/${prev.runId}/say`, { prompt: text + attachText(attach) })).ok) return; } catch {}
      if (!prev.running) return send(text, { sessionId: prev.sessionId, cwd: prev.cwd, attach, fromQueue: !S.live.get(prev.sessionId)?.running, model: S.composer.model, effort: S.composer.effort }); // il venait de finir
    }
    prev.queue = prev.queue || [];
    prev.queue.push({ text, model: S.composer.model, effort: S.composer.effort, attach });
    renderQueue();
    toast('Message en attente : il partira dès que Claude aura fini');
    return;
  }
  const r = forcedPrompt && !opt.fromQueue ? null : recoFor(text);
  const model = opt.model || S.composer.model || r?.model || '';
  const effort = opt.effort || S.composer.effort || r?.effort || '';
  const isSlash = text.startsWith('/');
  const att = isSlash ? [] : (opt.attach || (viewing ? S.attach.splice(0) : []));
  const scope = !isSlash && S.composer.scope ? SCOPE_TEXT : '';
  const docsKey = sess?.docsKey || (viewing ? currentDocsKey() : undefined);
  renderAttach();
  if (ta && forcedPrompt == null) { ta.value = ''; autoGrow(ta); stopDictation(); }
  if (!sid) { S.state.lastCwd = cwd; api('/api/state', { lastCwd: cwd }); }
  // on garde à l'écran ce qui a déjà été échangé pendant cette visite
  const userItem = { role: 'user', text, attach: att.map(a => a.path), hide: !!opt.auto };
  const live = { startedAt: Date.now(), running: true, thinking: true, items: [...(prev?.items || []), userItem], runId: null, sessionId: sid, cwd, auto: opt.auto, from: prev?.items?.length || 0 };
  S.live.set(key, live);
  if (viewing && S.view !== 'session') { S.draftCwd = cwd; show('session'); renderSessionView(); }
  if (viewing) { renderMsgs(true); renderComposerState(); } else renderSide();
  try {
    if (later) {
      text = (await later).trim() || text; if (text !== userItem.text) bubbleFx('fix', text); userItem.text = text; queueMsgs();
      if (live.stopping) { live.items = live.items.filter(m => m !== userItem); live.running = live.thinking = false; queueMsgs(); renderComposerState(); return giveBack(text, att, sid); }
    }
    const j = await api('/api/run', { sessionId: sid, cwd, prompt: text + scope + attachText(att), model: isSlash ? '' : model, effort: isSlash ? '' : effort, permissionMode: S.state.permissionMode, name: sid ? undefined : text.slice(0, 60), docsKey });
    live.runId = j.runId;
    follow(live, key);
  } catch (e) {
    live.running = false; live.items.push({ role: 'error', text: e.message }); if (viewing) { renderMsgs(true); renderComposerState(); }
  }
}
// Stop juste après l'envoi : le message revient dans la zone de saisie
function giveBack(text, attach, sid) {
  const ta = S.current === sid && $('#prompt'); if (!ta) return;
  ta.value = [text, ta.value].filter(Boolean).join('\n\n'); autoGrow(ta); S.attach.push(...attach); renderAttach();
}
const attachText = att => att.length ? '\n\nDocuments joints (lis-les si c’est utile pour la tâche) :\n' + att.map(a => '- ' + a.path).join('\n') : '';
// Une nouvelle session vient d'être lancée et n'a pas encore son numéro : on la détache,
// sinon le message suivant partirait dedans au lieu d'ouvrir une autre conversation
function detachDraft() { S.live.delete('draft'); }
// File d'attente : pour les commandes (/compact…) écrites pendant que Claude travaille
function renderQueue() {
  const box = $('#queueBox'); if (!box) return;
  const live = S.live.get(S.current || 'draft');
  const q = live?.running ? (live.queue || []) : [];
  box.classList.toggle('hidden', !q.length);
  box.innerHTML = q.map((m, i) => `<div class="queued">${ic('chat')}<span class="q-t">${esc(m.text)}</span>
    <button class="icon-btn" data-qdel="${i}" title="Retirer">${ic('x')}</button></div>`).join('');
}
function follow(live, key, cur = null) {
  const es = new EventSource(`/api/run/${live.runId}/events?t=${T}&from=${live.seen || 0}`);
  live.es = es;
  es.onmessage = ev => {
    const n = +ev.lastEventId || 0; if (n && n <= (live.seen || 0)) return; live.seen = n; // déjà reçu avant une coupure
    const e = JSON.parse(ev.data);
    if (e.k === 'session') {
      live.sessionId = e.sessionId;
      if (key === 'draft') { const mine = S.live.get('draft') === live; if (mine) S.live.delete('draft'); S.live.set(e.sessionId, live); key = e.sessionId; if (mine && !S.current && S.view === 'session') { texts.set(e.sessionId, texts.get('draft') || ''); texts.delete('draft'); S.current = e.sessionId; S.messages.set(e.sessionId, []); } setTimeout(loadSessions, 800); }
    } else if (e.k === 'user') { live.items.push({ role: 'user', text: e.text, id: e.id, wait: true }); live.spoke = true; live.bg = null; live.thinking = true; }
    else if (e.k === 'background') { // Claude a répondu, mais un travail continue derrière : on peut lui parler sans rien couper
      live.bg = e.tasks.length ? e.tasks : null; live.thinking = true;
      if (live.bg) for (const m of (live.queue || []).splice(0)) api(`/api/run/${live.runId}/say`, { prompt: m.text + attachText(m.attach) }).then(j => { if (!j.ok) throw 0; }).catch(() => { (live.queue = live.queue || []).push(m); renderQueue(); });
      renderQueue();
    }
    else if (e.k === 'seen') { const u = live.items.find(m => m.id === e.id); if (u) u.wait = false; }
    else if (e.k === 'thinking') { live.thinking = true; }
    else if (e.k === 'textStart') { live.thinking = false; cur = { role: 'assistant', text: '', streaming: true }; live.items.push(cur); }
    else if (e.k === 'delta') { live.thinking = false; if (!cur) { cur = { role: 'assistant', text: '', streaming: true }; live.items.push(cur); } cur.text += e.text; }
    else if (e.k === 'text') { if (cur && cur.streaming) { cur.text = e.text; cur.streaming = false; cur = null; } else live.items.push({ role: 'assistant', text: e.text }); live.thinking = true; }
    else if (e.k === 'tool') { live.thinking = false; cur = null; const { k, ...it } = e; live.items.push(it); if (/\/documents\/(draft-)?[0-9a-f-]{36}\//.test(e.summary || '')) setTimeout(() => refreshDocsAfterRun(live), 1500); }
    else if (e.k === 'status') live.items.push({ role: 'marker', text: e.text });
    else if (e.k === 'result') {
      cur = null; live.ctx = e.ctx;
      if (e.interrupted) live.items.push({ role: 'marker', text: 'Interrompu' });
      else if (e.isError) live.items.push(errItem(e, 'Erreur'));
      live.items.push({ role: 'result', text: `${(e.durationMs / 1000 || 0).toFixed(0)} s` });
    } else if (e.k === 'error') live.items.push(errItem(e));
    else if (e.k === 'end') {
      // consignes que Claude n'a pas eu le temps de lire : renvoyées, ou rendues à la zone de saisie si tu as cliqué Stop
      const unread = live.items.filter(m => m.wait).map(m => m.text);
      if (unread.length) {
        live.items = live.items.filter(m => !m.wait);
        const ta = $('#prompt');
        if (!live.stopping) (live.queue = live.queue || []).unshift(...unread.map(text => ({ text, attach: [] })));
        else if (ta && S.current === live.sessionId) { ta.value = [...unread, ta.value].filter(Boolean).join('\n\n'); autoGrow(ta); }
      }
      live.running = false; live.thinking = false; es.close(); S.wasRunning.delete(live.sessionId);
      const ended = byId(live.sessionId); if (ended) ended.running = false; // sinon la carte reste « en cours » jusqu'à la prochaine mise à jour
      for (const [k, v] of S.found) if (!v) S.found.delete(k); // un fichier introuvable au début a pu être créé depuis
      if (live.queue?.length && !live.stopping) {
        const q = live.queue.splice(0), last = q[q.length - 1];
        setTimeout(() => send(q.map(m => m.text).join('\n\n'), { sessionId: live.sessionId, cwd: live.cwd, model: last.model, effort: last.effort, attach: q.flatMap(m => m.attach || []), fromQueue: true }), 300);
      } else if (!live.auto || live.spoke) markDone(live.sessionId);
      setTimeout(() => loadSessions().then(() => { if (!live.stopping && !live.queue?.length) autoCompact(live); }), 600); renderComposerState(); refreshDocsAfterRun(live); }
    if (live.auto && !live.spoke) for (const m of live.items.slice(live.from)) if (m.role !== 'error') m.hide = true;
    const showing = (S.current && S.current === live.sessionId) || (!S.current && key === 'draft');
    if (showing && S.view === 'session') queueMsgs();
  };
  // Coupure (veille, réseau) : le navigateur se reconnecte seul et reprend où il en était.
  // S'il abandonne, on réessaie ; et si le travail n'existe plus, loadSessions débloque la conversation.
  es.onerror = () => {
    if (!live.running) return es.close();
    if (es.readyState !== EventSource.CLOSED) return;
    setTimeout(() => { if (live.running && live.es === es) api('/api/runs').then(j => { if (j.runs.some(r => r.runId === live.runId)) follow(live, live.sessionId || key, cur); }, () => es.onerror()); }, 3000);
  };
}
const errItem = (e, dflt) => e.authError
  ? { role: 'error', login: true, text: "Claude n'est plus connecté à ton compte sur cet ordinateur.\nClique sur le bouton, termine la connexion dans ton navigateur, puis renvoie ton message." }
  : { role: 'error', text: e.text || dflt };
// « Stop » : Claude s'arrête pour de bon (la file d'attente ne part pas).
// Compactage automatique : au-delà du seuil choisi dans Réglages, Claude range l'essentiel
// dans « Essentiel.md » (Documents de la conversation), puis la conversation est compactée (/compact).
const AUTO_SAVE = 'Le contexte de cette conversation devient long, elle va être compactée. Avant cela, crée ou mets à jour le fichier « Essentiel.md » dans ton dossier Documents de cette conversation, avec uniquement l’essentiel pour continuer sans rien perdre : objectif, consignes et préférences de l’utilisateur, décisions prises, fichiers importants (chemins), état actuel et ce qui reste à faire. Pas de détails inutiles ni d’historique. Réponds seulement « Essentiel enregistré ».';
const AUTO_COMPACT = '/compact Garde l’essentiel : consignes de l’utilisateur, décisions, fichiers modifiés et ce qui reste à faire. Le détail est dans le fichier Essentiel.md du dossier Documents de cette conversation : relis-le si besoin.';
function autoCompact(live) {
  const lim = +(S.state.autoCompact ?? 250000);
  const s = live.sessionId && byId(live.sessionId);
  if (!lim || !s || live.auto === 'compact' || (live.ctx ?? s.ctx ?? 0) < lim) return;
  if ([...S.live.values()].some(l => l.running && l.sessionId === live.sessionId)) return; // un autre message est déjà parti
  const next = live.auto === 'save' ? 'compact' : 'save';
  send(next === 'save' ? AUTO_SAVE : AUTO_COMPACT, { sessionId: live.sessionId, cwd: live.cwd, fromQueue: true, auto: next });
}
async function stopRun() {
  const live = S.live.get(S.current || 'draft');
  if (!live?.running) return;
  live.stopping = true;
  if (live.queue?.length) {
    // on rend les messages en attente à la zone de saisie : rien n'est perdu, rien ne part tout seul
    const back = live.queue.splice(0);
    const ta = $('#prompt');
    if (ta) { ta.value = [...back.map(m => m.text), ta.value].filter(Boolean).join('\n\n'); autoGrow(ta); }
    S.attach.push(...back.flatMap(m => m.attach || []));
    renderAttach?.();
    toast('Claude s’arrête. Tes messages en attente sont revenus dans la zone de saisie.');
  } else toast('Claude s’arrête…');
  renderComposerState();
  if (live.runId) { try { await api(`/api/run/${live.runId}/stop`, {}); } catch (e) { toast(e.message); } }
}

// ================== Étapes de travail ==================
const base = p => String(p || '').split('/').filter(Boolean).pop() || p || '';
function stepInfo(m) {
  const n = m.name || '', s = m.summary || '';
  if (m.todos) { const d = m.todos.filter(t => t.status === 'completed').length; return { verb: 'Met à jour son plan', obj: `${d}/${m.todos.length}` }; }
  switch (n) {
    case 'Read': return { verb: 'Lit', obj: base(s), det: s };
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return { verb: 'Modifie', obj: base(s), det: s };
    case 'Write': return /\/documents\/(draft-)?[0-9a-f-]{36}\//.test(s) ? { verb: 'Range dans les documents', obj: base(s), det: s } : { verb: 'Écrit', obj: base(s), det: s };
    case 'Bash': return m.desc ? { verb: m.desc, det: s } : { verb: 'Lance une commande', det: s };
    case 'Grep': case 'Glob': return { verb: 'Cherche', obj: s };
    case 'WebFetch': { let h = s; try { h = new URL(s).host; } catch {} return { verb: 'Consulte', obj: h, det: s }; }
    case 'WebSearch': return { verb: 'Recherche sur le web', obj: s };
    case 'Task': case 'Agent': return { verb: 'Confie une partie à un assistant', det: s };
    case 'Skill': return { verb: 'Utilise la compétence', obj: s };
    case 'AskUserQuestion': return { verb: 'Pose une question' };
    case 'ExitPlanMode': return { verb: 'Propose un plan' };
    case 'ToolSearch': return { verb: 'Charge des outils' };
  }
  if (n.startsWith('mcp__')) { const parts = n.split('__'); return { verb: 'Utilise', obj: parts.slice(-1)[0].replace(/_/g, ' '), det: parts[1] }; }
  return { verb: n, det: s };
}
function stepHTML(m, state) {
  const i = stepInfo(m);
  const dot = state === 'now' ? '<span class="dot now"><span class="spin"></span></span>' : `<span class="dot done">${ic('check')}</span>`;
  const view = m.plan ? ` <button class="link-btn mini" data-plan="${S.planTexts.push(m.plan) - 1}">Lire le plan</button>`
    : m.file && /^(Write|Edit|MultiEdit|Read|NotebookEdit)$/.test(m.name) ? ` <button class="link-btn mini" data-file="${esc(m.file)}">Voir</button>` : '';
  return `<li class="step">${dot}<div class="step-txt"><div class="step-lab">${esc(i.verb)}${i.obj ? ' <b>' + esc(i.obj) + '</b>' : ''}${view}</div>${i.det && i.det !== i.obj ? `<div class="step-det">${esc(i.det)}</div>` : ''}</div></li>`;
}
function stepsHTML(group, gkey, live, isLast) {
  const current = isLast && live?.running && !live.thinking;
  const open = S.openSteps.has(gkey) || (isLast && live?.running);
  const lastInfo = stepInfo(group[group.length - 1]);
  const lastLab = lastInfo.verb + (lastInfo.obj ? ' ' + lastInfo.obj : '');
  const head = current
    ? `<span class="spin dark"></span><span class="lab">En cours : ${esc(lastLab)}</span>`
    : `<span class="dot done">${ic('check')}</span><span class="lab">${group.length} étape${group.length > 1 ? 's' : ''} <small>· ${esc(lastLab)}</small></span>`;
  return `<div class="msg"><div class="steps${open ? ' open' : ''}" data-steps="${gkey}">
    <button class="steps-head">${head}${ic('chev', 'chev')}</button>
    <ol class="steps-list">${group.map((m, i) => stepHTML(m, current && i === group.length - 1 ? 'now' : 'done')).join('')}</ol>
  </div></div>`;
}

// ================== Vue Session ==================
function renderSessionView() {
  const s = S.current ? byId(S.current) : null;
  $('#view-session').innerHTML = `<div class="s-main">
    <div class="s-head" id="sHead"></div>
    <div id="ctxBar"></div>
    <div class="msgs" id="msgs" tabindex="-1"></div>
    <div class="to-bottom"><button class="hidden" id="toBottom">${ic('arrow')} Revenir en bas</button></div>
    <div class="plan-wrap" id="planBox"></div>
    <div class="composer-wrap">${composerHTML({ withFolder: !s, placeholder: s ? 'Continue la conversation…' : 'Que veux-tu faire ?', sendLabel: 'Envoyer' })}</div>
  </div><aside class="docs-panel hidden" id="docsPanel"></aside><div class="drop-overlay hidden" id="dropOverlay"><div>${ic('file')}Dépose tes fichiers : ils sont rangés avec cette conversation et joints au prochain message</div></div>`;
  renderSessionHead();
  renderDocsPanel();
  bindComposer($('#view-session')); bindScroll();
  renderMsgs(true); renderComposerState();
}
function renderSessionHead() {
  const s = S.current ? byId(S.current) : null;
  const head = $('#sHead'); if (!head || $('.rename-input', head)) return;
  if (!s) {
    head.innerHTML = `<div class="txt"><div class="t">Nouvelle session</div><div class="s">Claude Code démarre dans le dossier choisi</div></div><button class="btn btn-sm" id="docsBtn" data-act="docs"></button>`;
    renderDocsBtn();
    $('#ctxBar').innerHTML = ''; return;
  }
  const meta = [s.scratch ? 'Sans dossier' : s.folder, s.model && shortModel(s.model), `${s.prompts} message${s.prompts > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
  const lvl = ctxLevel(s.ctx);
  head.innerHTML = `
    <div class="txt"><div class="t">${esc(s.title)}</div><div class="s" title="${esc(s.cwd)}">${esc(meta)}</div></div>
    <button class="icon-btn" data-rename="${s.id}" title="Renommer">${ic('pencil')}</button>
    <button class="btn btn-sm" id="docsBtn" data-act="docs"></button>
    <button class="icon-btn${s.pinned ? ' on' : ''}" data-act="pin" title="${s.pinned ? 'Désépingler' : 'Épingler'}">${ic('star')}</button>
    ${!s.scratch ? `<button class="btn btn-sm" data-act="finder">${ic('folder')} ${window.PILOT_OS === 'win' ? 'Explorateur' : window.PILOT_OS === 'mac' ? 'Finder' : 'Dossier'}</button>` : ''}
    <div class="ctx-wrap"><button class="btn btn-sm ctx-btn" data-act="ctx" title="Taille de la conversation et actions"><span class="ctx-dot ${lvl}"></span>Contexte ${fmtK(s.ctx)}</button>
      <div class="ctx-pop hidden" id="ctxPop">
        <div class="ctx-pop-t"><span class="ctx-dot ${lvl}"></span>${lvl === 'ok' ? 'Conversation légère' : lvl === 'warn' ? 'Conversation qui grossit' : 'Conversation lourde'}</div>
        <p>${fmtK(s.ctx)} tokens relus à chaque message.${lvl === 'ok' ? ' Tout va bien, tu peux continuer ici.' : ' Compacter garde l’essentiel et allège les prochains messages.'}</p>
        <button class="pop-item" data-act="compact">${ic('chat')}<span><b>Compacter</b><small>Résumer et garder l’essentiel</small></span></button>
        <button class="pop-item" data-act="clear">${ic('plus')}<span><b>Repartir à neuf</b><small>Nouvelle session dans le même dossier</small></span></button>
        <button class="pop-item" data-act="term">${ic('terminal')}<span><b>Ouvrir dans le Terminal</b><small>Reprendre cette conversation dans Claude Code</small></span></button>
      </div></div>`;
  renderDocsBtn();
  head.querySelector('[data-act="pin"]').onclick = () => togglePin(s.id);
  const f = head.querySelector('[data-act="finder"]'); if (f) f.onclick = () => api('/api/reveal', { cwd: s.cwd });
  const pop = $('#ctxPop', head);
  head.querySelector('[data-act="ctx"]').onclick = e => { e.stopPropagation(); pop.classList.toggle('hidden'); };
  pop.querySelector('[data-act="compact"]').onclick = () => { pop.classList.add('hidden'); send('/compact garde les décisions prises, les fichiers modifiés et ce qui reste à faire'); };
  pop.querySelector('[data-act="clear"]').onclick = () => newSession(s.scratch ? '' : s.cwd);
  pop.querySelector('[data-act="term"]').onclick = () => { pop.classList.add('hidden'); api('/api/open-terminal', { id: s.id, cwd: s.cwd }).then(() => toast('Session ouverte dans le Terminal'), err => toast(err.message)); };
  $('#ctxBar').innerHTML = '';
}
const copyBtn = text => `<button class="msg-copy" data-copy="${esc(String(text).replace(SCOPE_TEXT, '').trim())}" title="Copier le message">${ic('copy')} Copier</button>`;
const mdCache = new WeakMap(); // un message terminé ne change plus : on ne le recalcule pas à chaque mot
function mdOnce(m) { const c = mdCache.get(m); if (c && c.t === m.text) return c.h; const h = md(m.text); mdCache.set(m, { t: m.text, h }); return h; }
function msgHTML(m) {
  if (m.role === 'user') {
    let text = m.text.replace(SCOPE_TEXT, ''), files = m.attach || [];
    // dans l'historique, les fichiers joints sont listés à la fin du message envoyé à Claude
    const j = text.match(/\n\nDocuments joints \(lis-les si c’est utile pour la tâche\) :\n((?:- .+(?:\n|$))+)/);
    if (j) { files = files.concat(j[1].trim().split('\n').map(l => l.replace(/^- /, ''))); text = text.replace(j[0], ''); }
    const box = files.length ? `<div class="msg-files">${files.map(f => IMG_RE.test(f)
      ? `<img class="thumb" src="${viewUrl(f)}" alt="" loading="lazy" title="${esc(f.split(/[\\/]/).pop())} : cliquer pour agrandir" data-file="${esc(f)}">`
      : `<button class="file-chip" data-file="${esc(f)}"><span class="doc-ic">${ic('file')}<small>${esc(extOf(f).slice(0, 4).toUpperCase())}</small></span><span>${esc(f.split(/[\\/]/).pop())}</span></button>`).join('')}</div>` : '';
    return `<div class="msg user">${box}${text.trim() ? `<div class="bubble">${esc(text)}</div>${m.wait ? '<div class="msg-wait">Ajouté : Claude le lit à sa prochaine étape</div>' : copyBtn(text)}` : ''}</div>`;
  }
  if (m.role === 'assistant') return `<div class="msg assistant"><div class="bubble">${m.streaming ? md(m.text) : mdOnce(m)}</div>${m.streaming ? '' : citedHTML(m.text) + copyBtn(noQuote(m.text))}</div>`;
  if (m.role === 'marker') return `<div class="msg marker"><span>${esc(m.text)}</span></div>`;
  if (m.role === 'error') return `<div class="msg error"><div class="bubble">${esc(m.text)}${m.login ? '<br><button class="btn btn-sm btn-primary" data-login style="margin-top:10px">Reconnecter Claude</button>' : ''}</div></div>`;
  if (m.role === 'result') return `<div class="msg result">${esc(m.text)}</div>`;
  return '';
}
// Suivre la fin de la conversation : oui tant que tu es en bas, non dès que tu remontes lire
let stick = true;
function bindScroll() {
  const box = $('#msgs'), btn = $('#toBottom'); let last = box.scrollTop;
  const gap = () => box.scrollHeight - box.scrollTop - box.clientHeight;
  const upd = () => btn.classList.toggle('hidden', stick || gap() < 40);
  const leave = () => { if (box.scrollHeight > box.clientHeight + 4) { stick = false; upd(); } };
  box.addEventListener('wheel', e => { if (e.deltaY < 0) leave(); }, { passive: true });
  box.addEventListener('keydown', e => { if (/^(ArrowUp|PageUp|Home)$/.test(e.key)) leave(); });
  box.addEventListener('scroll', () => {
    const t = box.scrollTop;
    if (t < last - 1 && gap() >= 40) stick = false; else if (t > last && gap() < 40) stick = true;
    last = t; upd();
  }, { passive: true });
  // une image qui finit de charger allonge la page : on reste en bas si on y était
  box.addEventListener('load', () => { if (stick) box.scrollTop = box.scrollHeight; }, true);
  btn.onclick = () => { stick = true; box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }); upd(); };
  bindScroll.upd = upd;
}
// Pendant que Claude écrit, au plus un affichage toutes les 60 ms
// Message envoyé : sa bulle monte depuis la zone de saisie ('fly') ; dictée corrigée : son texte se remet au net ('fix')
const FX = { fly: [{ transform: 'translateY(70px) scale(.94)', opacity: 0 }, { opacity: 1, offset: .45 }, { transform: 'none', opacity: 1 }], fix: [{ opacity: .4, filter: 'blur(3px)' }, { opacity: 1, filter: 'none' }] };
let fx = null;
function bubbleFx(kind, text) { if (!calm()) fx = { kind, text, asked: Date.now() }; }
function playFx(box) {
  if (!fx) return;
  const ms = fx.kind === 'fly' ? 460 : 350, now = Date.now();
  if (now - (fx.start || fx.asked + 3000) > ms) { fx = null; return; }
  const el = [...box.querySelectorAll('.msg.user .bubble')].pop(); if (!el || el === fx.el || (!fx.start && el.textContent !== fx.text)) return;
  fx.start ??= now; fx.el = el; // bulle redessinée en cours de route : l'animation reprend où elle en était
  el.animate(FX[fx.kind], { duration: ms, easing: fx.kind === 'fly' ? 'cubic-bezier(.2,.9,.25,1.15)' : 'ease-out' }).currentTime = now - fx.start;
}
function queueMsgs() { if (!queueMsgs.t) queueMsgs.t = setTimeout(() => { queueMsgs.t = 0; if (S.view === 'session') renderMsgs(); }, 60); }
// Ne remplace que les blocs qui ont changé : le reste de la conversation ne bouge pas
function patchMsgs(box, parts) {
  const old = box._parts;
  if (!old || box.children.length !== old.length) box.innerHTML = parts.join('');
  else {
    const tpl = document.createElement('template');
    const el = h => { tpl.innerHTML = h; return tpl.content.firstElementChild; };
    for (let i = 0; i < parts.length; i++) {
      if (i >= old.length) box.appendChild(el(parts[i]));
      else if (old[i] !== parts[i]) box.children[i].replaceWith(el(parts[i]));
    }
    while (box.children.length > parts.length) box.lastElementChild.remove();
  }
  box._parts = parts;
}
function renderMsgs(forceBottom) {
  const box = $('#msgs'); if (!box) return;
  if (forceBottom) stick = true;
  const sel = window.getSelection();
  if (!forceBottom && sel && !sel.isCollapsed && box.contains(sel.anchorNode)) { clearTimeout(renderMsgs.t); renderMsgs.t = setTimeout(() => renderMsgs(), 800); return; }
  const key = S.current || 'draft';
  const hist = S.current ? (S.messages.get(S.current) || null) : [];
  const live = S.live.get(key);
  const items = [...(hist || []), ...(live ? live.items : [])].filter(m => !m.hide);
  renderPlan(live, items);
  if (hist === null && !live) { box._parts = null; box.innerHTML = `<div class="empty">Chargement de la conversation…</div>`; return; }
  if (!items.length) { box._parts = null; box.innerHTML = `<div class="empty">${PILO.replace('class="pilo"', 'class="pilo big-pilo"')}<div class="big">Nouvelle session</div>${S.draftCwd ? 'dans <b>' + esc(S.draftCwd.split('/').pop()) + '</b>. ' : ''}Décris ta tâche, le modèle et l’effort sont choisis pour toi.</div>`; return; }
  S.planTexts = [];
  const from = Math.max(0, items.length - 400);
  const h = []; const add = x => { if (x) h.push(x); };
  if (from) add(`<div class="msg marker"><span>${from} éléments plus anciens masqués</span></div>`);
  for (let i = from; i < items.length;) {
    if (items[i].role === 'tool') {
      const start = i; while (i < items.length && items[i].role === 'tool') i++;
      add(stepsHTML(items.slice(start, i), `${key}:${start}`, live, i === items.length));
      add(filesRowHTML(items.slice(start, i)));
    } else add(msgHTML(items[i++]));
  }
  const last = items[items.length - 1];
  if (live?.running && (live.thinking || last.role !== 'tool') && !(last.role === 'assistant' && last.streaming)) add(`<div class="msg working">${PILO.replace('class="pilo"', 'class="pilo bob"')}${live.bg ? 'En arrière-plan : ' + esc(live.bg.join(', ')) + '. Tu peux continuer à lui écrire.' : hidden(live) ? 'Petit rangement de la conversation…' : 'Claude réfléchit…'}</div>`);
  patchMsgs(box, h);
  if (stick) box.scrollTop = box.scrollHeight;
  playFx(box);
  bindScroll.upd?.();
}
// Plan de Claude (TodoWrite) : visible pendant et juste après un run
function renderPlan(live, items) {
  const box = $('#planBox'); if (!box) return;
  const plan = live ? [...live.items].reverse().find(m => m.todos)?.todos : null;
  if (!plan || !plan.length) { box.innerHTML = ''; return; }
  const done = plan.filter(t => t.status === 'completed').length;
  box.innerHTML = `<div class="plan"><div class="card"><div class="card-head"><h2>Plan de Claude</h2><span class="count">${done} / ${plan.length}</span></div>
    <ol class="plan-list">${plan.map((t, i) => {
      const st = t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'now' : 'todo';
      const dot = st === 'done' ? `<span class="dot done">${ic('check')}</span>` : st === 'now' ? `<span class="dot now">${live.running ? '<span class="spin"></span>' : i + 1}</span>` : `<span class="dot">${i + 1}</span>`;
      return `<li class="plan-item ${st}">${dot}${esc(st === 'now' && t.active ? t.active : t.text)}</li>`;
    }).join('')}</ol></div></div>`;
}
function renderComposerState() {
  const live = S.live.get(S.current || 'draft');
  const running = !!live?.running;
  const stop = $('#stopBtn');
  if (stop) { stop.classList.toggle('hidden', !running); stop.disabled = !!live?.stopping; stop.innerHTML = live?.stopping ? `<span class="spin dark"></span> Arrêt…` : `${ic('stop')} Stop`; }
  const sb = $('#sendBtn'); if (sb) { sb.disabled = false; sb.classList.toggle('queue', running); sb.title = running ? 'Claude travaille : ton message s’ajoute à ce qu’il fait, sans l’interrompre' : ''; }
  renderQueue();
  renderSide();
}

async function togglePin(id) {
  const s = byId(id); const pinned = !s?.pinned;
  const j = await api('/api/pin', { id, pinned });
  S.state.pins = j.pins; if (s) s.pinned = pinned;
  renderSide(); if (S.view === 'session') renderSessionHead(); if (S.view === 'home') renderHomeData();
  toast(pinned ? 'Épinglée' : 'Désépinglée');
}

// ================== Accueil ==================
function renderHome() {
  const el = $('#view-home');
  S.draftCwd = S.draftCwd || S.state.lastCwd || knownFolders()[0]?.cwd || '';
  const name = (window.PILOT_USER || '').replace('__USER__', '');
  el.innerHTML = `<div class="page">
    <div class="page-head"><h1>Bonjour${name ? ' ' + esc(name) : ''}.</h1><div data-quota>${quotaPill()}</div></div>
    <div class="card" id="homeComposer">
      <div class="card-head"><h2>Nouvelle tâche</h2></div>
      ${composerHTML({ withFolder: true, placeholder: 'Décris ce que tu veux faire…', sendLabel: 'Lancer' })}
    </div>
    <div class="card flush">
      <div class="card-head"><h2>Reprendre une conversation</h2><span class="count" id="homeCount"></span></div>
      <div class="rows" id="homeRecent"></div>
    </div>
  </div>`;
  bindComposer($('#homeComposer'));
  renderHomeData();
}
function renderHomeData() {
  if (!$('#homeRecent')) return;
  renderQuota();
  const recent = [...pinnedSessions(), ...S.sessions.filter(s => !s.pinned)].slice(0, 8);
  $('#homeCount').textContent = S.sessions.length ? `${S.sessions.length} au total` : '';
  $('#homeRecent').innerHTML = recent.map(s => {
    return `<div class="row-item" data-open="${s.id}">
      <span class="circle${isRunning(s) ? ' run' : ''}">${isRunning(s) ? '<span class="spin"></span>' : s.pinned ? ic('star') : ic('chat')}</span>
      <div class="txt"><div class="t">${esc(s.title)}</div><div class="s">${esc(s.scratch ? 'Sans dossier' : s.folder)} · ${ago(s.lastActivity)}${s.model ? ' · ' + esc(shortModel(s.model)) : ''}${s.docsCount ? ` · ${s.docsCount} document${s.docsCount > 1 ? 's' : ''}` : ''}</div></div>
      <div class="end"><button class="icon-btn${s.pinned ? ' on' : ''}" data-pin="${s.id}" title="${s.pinned ? 'Désépingler' : 'Épingler'}">${ic('star')}</button>${ic('chev')}</div>
    </div>`;
  }).join('') || '<div class="note" style="padding:0 18px">Lecture de ton historique…</div>';
}
async function saveRoutes(all) {
  S.state.customRoutes = all;
  try { await api('/api/state', { customRoutes: all }); toast('Réglage enregistré'); } catch (e) { toast(e.message); }
  renderLibrary();
}
function setProfile(p) {
  S.state.profile = p; api('/api/state', { profile: p });
  S.composer.scope = p !== 'qualite';
  if (S.view === 'library') renderLibrary();
}

// ================== Suivi ==================
const MODEL_COLORS = k => k.includes('Opus') ? '#7C3AED' : k.includes('Sonnet') ? '#A78BFA' : k.includes('Haiku') ? '#DDD6FE' : '#52525B';
// Répartition de la consommation (mesurée par Claude Code) par dossier et par modèle
function usageMaps() {
  const byFolder = new Map(), byModel = new Map();
  for (const s of S.sessions.filter(x => x.cost != null)) {
    const k = s.scratch ? 'Sans dossier' : s.folder; byFolder.set(k, (byFolder.get(k) || 0) + s.cost);
    for (const [m, u] of Object.entries(s.modelUsage || {})) byModel.set(shortModel(m), (byModel.get(shortModel(m)) || 0) + (u.costUSD || 0));
  }
  return { byFolder, byModel };
}
// money = true : montants en dollars (Réglages seulement) ; sinon part en %
function usageBars(map, colorFn, money) {
  const arr = [...map].sort((a, b) => b[1] - a[1]).slice(0, 8), max = arr[0]?.[1] || 1, total = [...map.values()].reduce((a, v) => a + v, 0) || 1;
  return arr.map(([k, v]) => `<div class="bar-row"><span class="lab">${esc(k)}</span><span class="track"><i style="width:${v / max * 100}%;background:${colorFn(k)}"></i></span><span class="val">${money ? fmtCost(v) : Math.max(1, Math.round(v / total * 100)) + ' %'}</span></div>`).join('') || '<div class="note">Pas encore de données</div>';
}
async function renderTrack() {
  const el = $('#view-track');
  const ss = S.sessions;
  const { byFolder, byModel } = usageMaps();
  const { key, dir } = S.sort;
  const rows = [...ss].sort((a, b) => ((a[key] ?? -1) > (b[key] ?? -1) ? 1 : -1) * dir);
  const th = (k, l, num) => `<th class="${num ? 'num' : ''}" data-sort="${k}">${l}${key === k ? (dir < 0 ? ' ↓' : ' ↑') : ''}</th>`;
  el.innerHTML = `<div class="page">
    <div class="page-head"><h1>Suivi</h1><div data-quota>${quotaPill()}</div></div>
    <div class="card quota" id="quotaChart"></div>
    <div class="grid2">
      <div class="card"><div class="card-head"><h2>Par dossier</h2><span class="tag">part de ta conso</span></div><div class="bars">${usageBars(byFolder, () => '#7C3AED')}</div></div>
      <div class="card"><div class="card-head"><h2>Par modèle</h2><span class="tag">part de ta conso</span></div><div class="bars">${usageBars(byModel, MODEL_COLORS)}</div></div>
    </div>
    <div class="card">
      <div class="card-head"><h2>Toutes les sessions</h2><span class="count">${ss.length}</span></div>
      <div style="overflow-x:auto"><table class="data"><thead><tr>
        ${th('title', 'Session')}${th('folder', 'Dossier')}${th('model', 'Modèle')}${th('ctx', 'Contexte', 1)}${th('lastActivity', 'Activité', 1)}
      </tr></thead><tbody>${rows.map(s => `<tr data-open="${s.id}"><td class="title">${esc(s.title)}</td><td>${esc(s.scratch ? 'Sans dossier' : s.folder)}</td><td>${esc(shortModel(s.model))}</td><td class="num">${fmtK(s.ctx)}</td><td class="num">${ago(s.lastActivity)}</td></tr>`).join('')}</tbody></table></div>
    </div>
  </div>`;
  $$('th[data-sort]', el).forEach(h => h.onclick = () => { const k = h.dataset.sort; S.sort = { key: k, dir: S.sort.key === k ? -S.sort.dir : -1 }; renderTrack(); });
  const first = !S.samples;
  if (!first) drawQuota(false);
  try { S.samples = (await api('/api/quota')).samples; drawQuota(first); } catch {}
}
// ----- Graphique des limites : la semaine en courbe, les pics de la limite 5 h en barres, même axe de temps -----
const SPANS = [{ d: 1, l: '24 h', step: 36e5 }, { d: 7, l: '7 jours', step: 6 * 36e5 }, { d: 30, l: '30 jours', step: 864e5 }];
const dayStart = t => new Date(t).setHours(0, 0, 0, 0);
function buckets(span) {
  const now = Date.now(), out = [];
  if (span.d === 1) { const h = Math.floor(now / 36e5) * 36e5; for (let i = 23; i >= 0; i--) out.push([h - i * 36e5, h - (i - 1) * 36e5]); return out; }
  for (let i = span.d - 1; i >= 0; i--) { // jour par jour à l'heure locale (un changement d'heure ne décale rien)
    const d = new Date(dayStart(now)); d.setDate(d.getDate() - i);
    const n = 864e5 / span.step;
    for (let k = 0; k < n; k++) { const a = new Date(d), b = new Date(d); a.setHours(k * 24 / n); b.setHours((k + 1) * 24 / n); if (+a <= now) out.push([+a, +b]); }
  }
  return out;
}
function drawQuota(anim) {
  const box = $('#quotaChart'); if (!box) return;
  const span = SPANS.find(x => x.d === S.span) || SPANS[1];
  const all = S.samples || [], q = all[all.length - 1];
  const bk = buckets(span), x0 = bk[0][0], x1 = Math.max(Date.now(), bk[bk.length - 1][1]);
  const pts = all.filter(p => p.t >= x0);
  const when = t => t && t > Date.now() ? 'Remise à zéro ' + new Date(t).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : q ? 'Relevé ' + ago(q.t) : '';
  const peak = pts.reduce((a, p) => p.fiveHour > (a?.fiveHour ?? -1) ? p : a, null);
  const lvl = v => v >= 80 ? ' bad' : '';
  const tile = (l, v, sub, meter) => `<div class="q-tile"><div class="q-l">${l}</div><div class="q-v">${v ?? '—'}<small>%</small></div>${meter ? `<div class="q-m"><i class="${lvl(v)}" style="width:${v || 0}%"></i></div>` : ''}<div class="q-s">${sub}</div></div>`;
  box.innerHTML = `<div class="card-head"><h2>Tes limites</h2><div class="seg">${SPANS.map(x => `<button class="${x === span ? 'on' : ''}" data-span="${x.d}">${x.l}</button>`).join('')}</div></div>
    <div class="q-tiles">${tile('Semaine', q?.week, when(q?.weekReset), true)}${tile('Limite 5 h', q?.fiveHour, when(q?.fiveReset), true)}${tile('Plus gros pic 5 h', peak?.fiveHour, peak ? new Date(peak.t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Aucun relevé')}</div>
    <div class="q-plot${anim ? ' anim' : ''}"></div>`;
  $$('[data-span]', box).forEach(b => b.onclick = () => { S.span = +b.dataset.span; drawQuota(true); });
  const plot = $('.q-plot', box);
  if (!pts.length) { plot.innerHTML = `<div class="note" style="padding:40px 0;text-align:center">Aucun relevé sur cette période. Le graphique se remplit à chaque réponse de Claude.</div>`; return; }

  const W = Math.max(320, plot.clientWidth), L = 42, R = 14, T1 = 30, H1 = 170, T2 = T1 + H1 + 58, H2 = 84, H = T2 + H2 + 28;
  const X = t => L + (t - x0) / (x1 - x0) * (W - L - R), top = [25, 50, 100].find(m => m >= Math.max(...pts.map(p => p.week)) * 1.05) || 100, Y = v => T1 + (1 - v / top) * H1, Y2 = v => T2 + (1 - v / 100) * H2;
  const n = v => v.toFixed(1);
  // courbe de la semaine : retombe à zéro au moment exact de la remise à zéro ; coupée après 36 h sans relevé
  const runs = [[]]; let holes = '';
  pts.forEach((p, i) => {
    const a = pts[i - 1], cur = runs[runs.length - 1];
    if (a && a.weekReset && a.weekReset > a.t && a.weekReset <= p.t && p.week < a.week) {
      if (a.weekReset - a.t < 36 * 36e5) cur.push([X(a.weekReset), Y(a.week)]);
      runs.push(p.t - a.weekReset < 36 * 36e5 ? [[X(a.weekReset), Y(0)]] : []);
    } else if (a && (p.t - a.t > 36 * 36e5 || p.week < a.week - 5)) {
      if (p.week >= a.week - 5) holes += `<path class="q-hole" d="M${n(X(a.t))},${n(Y(a.week))}L${n(X(p.t))},${n(Y(p.week))}"/>`; // pas de relevé entre les deux
      runs.push([]);
    }
    runs[runs.length - 1].push([X(p.t), Y(p.week)]);
  });
  const path = r => 'M' + r.map(([x, y]) => n(x) + ',' + n(y)).join('L');
  const area = runs.filter(r => r.length > 1).map(r => `<path class="q-area" d="${path(r)}L${n(r[r.length - 1][0])},${Y(0)}L${n(r[0][0])},${Y(0)}Z" fill="url(#qg)"/>`).join('');
  const line = runs.map(r => r.length > 1 ? `<path class="q-line" pathLength="1" d="${path(r)}"/>` : r.length ? `<circle cx="${n(r[0][0])}" cy="${n(r[0][1])}" r="3" fill="#7C3AED"/>` : '').join('');
  // barres : le plus haut de la limite 5 h dans chaque tranche
  const peaks = bk.map(([a, b]) => { const v = pts.filter(p => p.t >= a && p.t < b).map(p => p.fiveHour); return v.length ? Math.max(...v) : null; });
  const slot = (W - L - R) / bk.length, bw = Math.min(24, Math.max(3, slot - 4));
  const bars = peaks.map((v, i) => {
    if (v == null) return '';
    const x = (X(bk[i][0]) + X(bk[i][1])) / 2 - bw / 2, h = Math.max(2, v / 100 * H2), y = T2 + H2 - h, r = Math.min(4, bw / 2, h);
    return `<path class="q-bar${lvl(v)}" style="animation-delay:${i * 12}ms" d="M${n(x)},${T2 + H2}V${n(y + r)}q0,${-r} ${r},${-r}h${n(bw - 2 * r)}q${r},0 ${r},${r}V${T2 + H2}Z"/>`;
  }).join('');
  const grid = (y, vs) => vs.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="q-grid"/><text x="${L - 10}" y="${y(v) + 4}" text-anchor="end">${v} %</text>`).join('');
  const every = Math.ceil(bk.length / Math.min(8, W / 80));
  const ticks = bk.map(([a], i) => {
    const show = span.d === 7 ? new Date(a).getHours() === 0 : (bk.length - 1 - i) % every === 0; if (!show) return '';
    const lab = span.d === 1 ? new Date(a).getHours() + ' h' : new Date(a).toLocaleDateString('fr-FR', span.d === 7 ? { weekday: 'short', day: 'numeric' } : { day: 'numeric', month: 'short' });
    const mid = span.d === 7 ? X(a) + slot * 2 : X(a) + slot / 2;
    return `<text x="${n(Math.min(mid, W - R - 16))}" y="${H - 6}" text-anchor="middle">${lab}</text>`;
  }).join('');
  const e = pts[pts.length - 1], ex = X(e.t), ey = Y(e.week);
  plot.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Limite semaine : ${e.week} %. Limite 5 h : ${e.fiveHour} %.">
    <defs><linearGradient id="qg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7C3AED" stop-opacity=".28"/><stop offset="1" stop-color="#7C3AED" stop-opacity=".02"/></linearGradient>
    <linearGradient id="qb" gradientUnits="userSpaceOnUse" x1="0" y1="${T2}" x2="0" y2="${T2 + H2}"><stop offset="0" stop-color="#7C3AED"/><stop offset="1" stop-color="#A78BFA"/></linearGradient></defs>
    <text x="0" y="12" class="q-h">Limite de la semaine</text>${grid(Y, top === 25 ? [0, 10, 20] : [0, top / 2, top])}${holes}${area}${line}
    <text x="0" y="${T2 - 18}" class="q-h">Limite 5 h, au plus haut</text><text x="${W - R}" y="${T2 - 18}" text-anchor="end">rouge à partir de 80 %</text>${grid(Y2, [0, 100])}${bars}${ticks}
    <circle class="q-halo" cx="${n(ex)}" cy="${n(ey)}" r="5"/><circle cx="${n(ex)}" cy="${n(ey)}" r="5" fill="#7C3AED" stroke="#fff" stroke-width="2"/>
    <g class="q-cross" style="display:none"><line y1="${T1}" y2="${T2 + H2}"/><circle r="5" fill="#7C3AED" stroke="#fff" stroke-width="2"/></g></svg><div class="q-tip hidden"></div>`;
  // survol : la barre sous la souris et le relevé le plus proche
  const cross = $('.q-cross', plot), tip = $('.q-tip', plot), barEls = $$('.q-bar', plot);
  const barAt = peaks.map((v, i) => v == null ? null : barEls[peaks.slice(0, i).filter(x => x != null).length]);
  const leave = () => { cross.style.display = 'none'; tip.classList.add('hidden'); barEls.forEach(b => b.classList.remove('dim')); };
  plot.onpointerleave = leave;
  plot.onpointermove = ev => {
    const x = ev.clientX - plot.getBoundingClientRect().left;
    if (x < L || x > W - R) return leave();
    const t = x0 + (x - L) / (W - L - R) * (x1 - x0), i = bk.findIndex(([a, b]) => t >= a && t < b);
    const inBk = i < 0 ? [] : pts.filter(p => p.t >= bk[i][0] && p.t < bk[i][1]), hasPt = inBk.length > 0;
    const near = hasPt && inBk.reduce((a, p) => Math.abs(p.t - t) < Math.abs(a.t - t) ? p : a), px = hasPt ? X(near.t) : x;
    cross.style.display = ''; const cx = hasPt ? px : x;
    cross.firstElementChild.setAttribute('x1', cx); cross.firstElementChild.setAttribute('x2', cx);
    cross.lastElementChild.style.display = hasPt ? '' : 'none'; cross.lastElementChild.setAttribute('cx', px); if (hasPt) cross.lastElementChild.setAttribute('cy', Y(near.week));
    barEls.forEach(b => b.classList.toggle('dim', !!barAt[i] && b !== barAt[i]));
    const v = peaks[i];
    tip.innerHTML = `<b>${new Date(hasPt ? near.t : t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b>
      ${hasPt ? `<span>Semaine<em>${near.week} %</em></span>` : ''}${v != null ? `<span>Pic 5 h<em>${v} %</em></span>` : hasPt ? '' : '<span>Pas de relevé</span>'}`;
    tip.classList.remove('hidden');
    tip.style.left = Math.min(Math.max(cx, 85), W - 85) + 'px';
  };
}
window.addEventListener('resize', () => { clearTimeout(drawQuota.t); drawQuota.t = setTimeout(() => { if (S.view === 'track') drawQuota(false); }, 150); });

// ================== Réglages ==================
// Carte « Plusieurs ordinateurs »
async function renderSync(draft) {
  const el = $('#syncCard'); if (!el) return;
  if (!draft) { el.innerHTML = '<h2>Plusieurs ordinateurs</h2>'; await loadSync(); if (!S.sync) return; }
  const y = draft || { ...S.sync, name: S.sync.name || (window.PILOT_OS === 'win' ? 'PC fixe' : 'Mac') }, ms = S.sync?.machines || [];
  el.innerHTML = `<div class="card-head"><h2>Plusieurs ordinateurs</h2>${S.sync?.on ? '<span class="chip accent">activé</span>' : ''}</div>
    <p class="note">Dicte ici, Claude travaille sur l’autre ordinateur. Il faut le même dossier Google Drive et le même code des deux côtés, et Claude Pilot ouvert sur l’autre.</p>
    <div class="sync-form">
      <label>Nom de cet ordinateur<input id="syName" maxlength="40" value="${esc(y.name)}"></label>
      <label>Dossier partagé<button class="btn btn-sm" id="syDir" title="${esc(y.dir || '')}">${ic('folder')} ${esc((y.dir || '').split(/[\\/]/).pop() || 'Choisir…')}</button></label>
      <label>Code secret<input id="syCode" placeholder="Colle le code de l’autre ordinateur" value="${esc((y.code || '').replace(/-/g, '').replace(/(.{4})(?=.)/g, '$1-'))}"></label>
      <button class="btn btn-sm" id="syGen">Créer un code</button><button class="btn btn-sm btn-primary" id="sySave">Enregistrer</button>
    </div>
    ${S.sync?.error ? `<div class="warn-line" style="margin-top:12px">${esc(S.sync.error)}</div>` : ''}
    ${S.sync?.on ? `<p class="note" style="margin:14px 0 0">${ms.length ? ms.map(m => `<b>${esc(m.name)}</b> · vu ${ago(m.seen)}${m.waiting ? ` · ${m.waiting} demande${m.waiting > 1 ? 's' : ''} en attente` : ''}`).join('<br>') : 'Aucun autre ordinateur pour l’instant : fais le même réglage sur l’autre.'}</p>` : ''}`;
  const cur = () => ({ ...y, name: $('#syName').value, code: $('#syCode').value });
  $('#syDir').onclick = async () => { toast('Choisis le dossier dans la fenêtre qui s’ouvre…'); const j = await api('/api/pick-folder', {}).catch(() => ({})); if (j.path) renderSync({ ...cur(), dir: j.path }); };
  $('#syGen').onclick = async () => { if ($('#syCode').value && !confirm('Remplacer le code actuel ? Il faudra mettre le nouveau sur l’autre ordinateur aussi.')) return; renderSync({ ...cur(), code: (await api('/api/sync/code', {})).code }); };
  $('#sySave').onclick = async () => { const d = cur(); if (!d.dir || !d.code) return toast('Choisis le dossier et mets un code'); try { S.sync = await api('/api/sync', d); toast('Enregistré'); renderSync({ ...S.sync }); } catch (e) { toast(e.message); } };
}
async function renderLibrary() {
  const el = $('#view-library');
  const p = S.state.profile;
  const cwd = S.draftCwd || S.state.lastCwd || knownFolders()[0]?.cwd || '';
  const snip = code => `<div class="snippet"><button class="copy" data-copy="${esc(code)}">Copier</button>${esc(code)}</div>`;
  el.innerHTML = `<div class="page">
    <div class="page-head"><h1>Réglages</h1></div>
    <div class="card">
      <div class="card-head"><h2>Profil</h2><div class="seg" id="profileSeg">${PROFILES.map(x => `<button data-profile="${x.id}" class="${p === x.id ? 'on' : ''}">${x.label}</button>`).join('')}</div></div>
      <p class="note">Choisis le modèle et l’effort utilisés pour chaque type de tâche. Tes choix sont gardés pour ce profil.${S.state.customRoutes?.[p] && Object.keys(S.state.customRoutes[p]).length ? ` <button class="link-btn" id="resetRoutes" style="padding:0">Rétablir les réglages d’origine</button>` : ''}</p>
      <table class="data router"><thead><tr><th>Tâche</th><th>Modèle</th><th>Effort</th><th>Commande Terminal</th></tr></thead><tbody>
      ${allTasks().map(t => { const [m, e, , custom] = route(p, t.id); const mine = t.id.startsWith('u-'); const cmd = `claude --model ${m} --effort ${e}`; return `<tr><td>${esc(t.label)}${custom ? ' <span class="chip accent">modifié</span>' : ''}${mine ? ` <span class="chip accent">perso</span> <button class="link-btn" data-deltask="${t.id}" style="padding:0">Supprimer</button>` : ''}<div class="hint">${esc(mine ? (t.hint ? 'Mots-clés : ' + t.hint : 'À choisir dans « Tâche »') : t.hint)}</div></td>
        <td><select class="route-sel" data-route="${t.id}" data-part="0">${Object.entries(MODEL_NAMES).map(([k, v]) => `<option value="${k}"${k === m ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><select class="route-sel" data-route="${t.id}" data-part="1">${Object.entries(EFFORTS).map(([k, v]) => `<option value="${k}"${k === e ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><code>${cmd}</code> <button class="icon-btn" data-copy="${cmd}" title="Copier">${ic('check')}</button></td></tr>`; }).join('')}
      </tbody></table>
      <form class="add-task" id="addTask">
        <input id="atLabel" placeholder="Nouvelle tâche (ex. Montage vidéo)" maxlength="40" required>
        <input id="atHint" placeholder="Mots-clés, séparés par des virgules (facultatif)" maxlength="200">
        <select id="atModel">${Object.entries(MODEL_NAMES).map(([k, v]) => `<option value="${k}"${k === 'opus' ? ' selected' : ''}>${v}</option>`).join('')}</select>
        <select id="atEffort">${Object.entries(EFFORTS).map(([k, v]) => `<option value="${k}"${k === 'medium' ? ' selected' : ''}>${v}</option>`).join('')}</select>
        <button class="btn btn-sm" type="submit">Ajouter</button>
      </form>
    </div>
    <div class="card">
      <div class="card-head"><h2>Compactage automatique</h2><select id="autoCompactSel">${[[0, 'Désactivé'], [150000, 'À 150k'], [200000, 'À 200k'], [250000, 'À 250k'], [300000, 'À 300k']].map(([v, l]) => `<option value="${v}"${+(S.state.autoCompact ?? 250000) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <p class="note">Quand une conversation dépasse ce contexte, Claude range l’essentiel dans un fichier « Essentiel.md » de ses Documents, puis la conversation est compactée. Les messages suivants coûtent beaucoup moins, sans rien perdre d’important.</p>
    </div>
    <div class="card" id="syncCard"></div>
    <div class="card">
      <div class="card-head"><h2>Bons réflexes</h2></div>
      <ul class="tips">
        <li><b>Nouveau sujet</b> : nouvelle session plutôt que continuer une longue conversation.</li>
        <li><b>Longue session</b> : « Compacter » (/compact) garde l’essentiel et allège chaque message.</li>
        <li><b>Demande cadrée</b> : dis-lui quel fichier regarder. L’option « Cadrer la demande » l’ajoute pour toi.</li>
        <li><b>Opus</b> pour tout ce qui touche au code. Haiku et Sonnet suffisent pour les questions, petites modifs et textes.</li>
      </ul>
    </div>
    <div class="card">
      <div class="card-head"><h2>Fichiers CLAUDE.md</h2><span class="count">${esc(cwd.split('/').pop() || '')}</span></div>
      <p class="note">Ces fichiers sont renvoyés à chaque message : plus ils sont courts, moins chaque message coûte.</p>
      <div id="mdAudit" class="note">Analyse…</div>
    </div>
    <div class="card">
      <div class="card-head"><h2>Raccourcis Terminal</h2></div>
      <p class="note">À coller dans <code>~/.zshrc</code> pour lancer Claude Code dans le bon profil en un mot.</p>
      ${snip("alias ceco='claude --model haiku --effort low'\nalias cbal='claude --model sonnet --effort medium'\nalias cmax='claude --model opus --effort high'")}
    </div>
    <div class="card">
      <div class="card-head"><h2>Affichage</h2></div>
      <label class="check"><input type="checkbox" id="showArchived"${S.state.showArchived ? ' checked' : ''}> Afficher les conversations archivées dans l’app Claude</label>
    </div>
    <details class="card costs">
      <summary class="card-head" style="margin:0;cursor:pointer"><h2>Coût équivalent API</h2><span class="count">afficher</span></summary>
      <p class="note" style="margin-top:14px">Ce que coûteraient tes conversations au tarif de l’API, calculé par Claude Code. Avec un abonnement, ce n’est pas une facture : c’est seulement une mesure de ta consommation.</p>
      <div class="grid2">${(() => { const { byFolder, byModel } = usageMaps(); return `<div><h3 class="sub-h">Par dossier</h3><div class="bars">${usageBars(byFolder, () => '#7C3AED', true)}</div></div><div><h3 class="sub-h">Par modèle</h3><div class="bars">${usageBars(byModel, MODEL_COLORS, true)}</div></div>`; })()}</div>
    </details>
    <div class="card">
      <div class="card-head"><h2>Arrêter Claude Pilot</h2><button class="btn btn-sm" id="quitBtn">Arrêter</button></div>
      <p class="note" style="margin:0">Claude Pilot tourne en arrière-plan tant que tu ne l’arrêtes pas. Pour le rouvrir, relance l’app.</p>
    </div>
  </div>`;
  renderSync();
  $$('#profileSeg button', el).forEach(b => b.onclick = () => setProfile(b.dataset.profile));
  $('#autoCompactSel', el).onchange = e => { S.state.autoCompact = +e.target.value; api('/api/state', { autoCompact: S.state.autoCompact }); toast(+e.target.value ? 'Compactage automatique ' + e.target.selectedOptions[0].text.toLowerCase() : 'Compactage automatique désactivé'); };
  const saveTasks = (list, msg) => { S.state.userTasks = list; api('/api/state', { userTasks: list }).then(() => toast(msg), e => toast(e.message)); renderLibrary(); };
  $('#addTask', el).onsubmit = ev => {
    ev.preventDefault();
    const label = $('#atLabel', el).value.trim(); if (!label) return;
    saveTasks([...userTasks(), { id: 'u-' + Date.now().toString(36), label, hint: $('#atHint', el).value.trim(), model: $('#atModel', el).value, effort: $('#atEffort', el).value }], 'Tâche ajoutée');
  };
  $$('[data-deltask]', el).forEach(b => b.onclick = () => saveTasks(userTasks().filter(t => t.id !== b.dataset.deltask), 'Tâche supprimée'));
  $$('.route-sel', el).forEach(sel => sel.onchange = () => {
    const task = sel.dataset.route;
    if (task.startsWith('u-')) return saveTasks(userTasks().map(t => t.id === task ? { ...t, [+sel.dataset.part ? 'effort' : 'model']: sel.value } : t), 'Réglage enregistré');
    const [m0, e0] = ROUTES[p][task];
    const cur = route(p, task); cur[+sel.dataset.part] = sel.value;
    const all = { ...(S.state.customRoutes || {}) }; all[p] = { ...(all[p] || {}) };
    if (cur[0] === m0 && cur[1] === e0) delete all[p][task]; else all[p][task] = [cur[0], cur[1]];
    saveRoutes(all);
  });
  const rr = $('#resetRoutes', el); if (rr) rr.onclick = () => { const all = { ...(S.state.customRoutes || {}) }; delete all[p]; saveRoutes(all); };
  $('#quitBtn', el).onclick = async () => { await api('/api/quit', {}).catch(() => {}); document.body.innerHTML = '<div class="empty"><div class="big">Claude Pilot est arrêté</div>Tu peux fermer cet onglet.</div>'; };
  $('#showArchived', el).onchange = async e => { S.state.showArchived = e.target.checked; await api('/api/state', { showArchived: e.target.checked }); loadSessions(); };
  try {
    const j = await api('/api/claudemd?cwd=' + encodeURIComponent(cwd));
    const total = j.files.filter(f => f.exists).reduce((a, f) => a + f.tokensEst, 0);
    $('#mdAudit').innerHTML = j.files.map(f => `<div class="md-file"><div>${f.exists ? `<a class="file-link" data-file="${esc(f.abs)}">${esc(f.label)}</a>` : esc(f.label)}<code>${esc(f.path)}</code></div><span class="muted">${f.exists ? f.lines + ' lignes' : 'absent'}</span><span>${f.exists ? `<span class="chip ${f.tokensEst > 3000 ? 'red' : f.tokensEst > 1200 ? 'accent' : ''}">≈ ${fmtK(f.tokensEst)} tokens</span>` : ''}</span></div>`).join('') +
      `<div style="margin-top:12px;color:var(--ink-2)">Total ≈ <b>${fmtK(total)} tokens</b> <span class="tag">estimé</span> ${total > 4000 ? '· à alléger' : '· ça va'}</div>`;
  } catch (e) { $('#mdAudit').textContent = e.message; }
}



// ================== Documents de la conversation ==================
const fmtSize = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' Mo' : n >= 1e3 ? Math.round(n / 1e3) + ' Ko' : n + ' o';
function currentDocsKey() {
  const s = S.current && byId(S.current);
  if (s?.docsKey) return s.docsKey;
  if (!S.draftDocsKey) S.draftDocsKey = 'draft-' + crypto.randomUUID();
  return S.draftDocsKey;
}
const docUrl = (key, name) => `/api/docs/file?key=${encodeURIComponent(key)}&name=${encodeURIComponent(name)}&t=${T}`;
function docRowHTML(key, d, { attachable } = {}) {
  const on = S.attach.some(a => a.path === d.path);
  return `<div class="doc">
    ${IMG_RE.test(d.name) ? `<img class="doc-thumb" src="${viewUrl(d.path)}" alt="" loading="lazy" data-file="${esc(d.path)}">` : `<span class="doc-ic">${ic('file')}<small>${esc((d.name.split('.').pop() || '').slice(0, 4).toUpperCase())}</small></span>`}
    <a class="doc-txt" data-file="${esc(d.path)}" title="Afficher"><span class="doc-n">${esc(d.name)}</span><span class="doc-m">${fmtSize(d.size)} · ${ago(d.mtime)}</span></a>
    <span class="doc-act">
      ${attachable ? `<button class="icon-btn${on ? ' on' : ''}" data-attach="${esc(d.name)}" title="${on ? 'Retirer du prochain message' : 'Joindre au prochain message'}">${ic('clip')}</button>` : ''}
      <button class="icon-btn" data-docdl="${esc(d.path)}" title="Télécharger (copie dans Téléchargements)">${ic('download')}</button>
      <button class="icon-btn" data-docreveal="${esc(key)}" data-name="${esc(d.name)}" title="Afficher dans le dossier">${ic('folder')}</button>
      <button class="icon-btn" data-docdel="${esc(key)}" data-name="${esc(d.name)}" title="Supprimer">${ic('trash')}</button>
    </span>
  </div>`;
}
async function loadDocs(key) {
  try { const j = await api('/api/docs?key=' + encodeURIComponent(key)); S.docs.set(key, j.docs); } catch { S.docs.set(key, []); }
  return S.docs.get(key);
}
async function renderDocsPanel(reload) {
  const panel = $('#docsPanel'); if (!panel) return;
  panel.classList.toggle('hidden', !S.docsOpen);
  const key = currentDocsKey();
  if (reload || !S.docs.has(key)) await loadDocs(key);
  if (key !== currentDocsKey()) return;
  const docs = S.docs.get(key) || [];
  panel.innerHTML = `
    <div class="docs-head"><h2>Documents</h2><button class="icon-btn" data-act="closedocs" title="Fermer">${ic('x')}</button></div>
    <p class="note">Les fichiers de cette conversation : ceux que tu ajoutes (briefs, captures, PDF…) et les documents importants que Claude y range lui-même. Joins-en un à un message pour que Claude le lise.</p>
    <label class="drop" id="dropZone">${ic('plus')}<span>Glisse des fichiers ici<br><small>ou clique pour en ajouter</small></span><input type="file" multiple hidden id="docInput"></label>
    <div class="docs-list">${docs.map(d => docRowHTML(key, d, { attachable: true })).join('') || '<div class="note" style="text-align:center;padding:12px 0">Aucun document pour l’instant</div>'}</div>
    ${docs.length ? `<button class="link-btn" data-docreveal="${esc(key)}" style="padding:10px 0">Ouvrir le dossier</button>` : ''}`;
  $('#docInput', panel).onchange = e => { uploadFiles([...e.target.files]); e.target.value = ''; };
  renderDocsBtn();
}
function renderDocsBtn() {
  const b = $('#docsBtn'); if (!b) return;
  const n = (S.docs.get(currentDocsKey()) || []).length || (S.current && byId(S.current)?.docsCount) || 0;
  b.innerHTML = `${ic('file')} Documents${n ? ` <span class="badge">${n}</span>` : ''}`;
  b.classList.toggle('open', S.docsOpen);
}
async function uploadFiles(files, { attach = false } = {}) {
  if (!files.length) return;
  const key = currentDocsKey();
  for (const f of files) {
    toast(`Ajout de ${f.name}…`);
    try {
      const r = await fetch(`/api/docs/upload?key=${encodeURIComponent(key)}&name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'x-pilot-token': T, 'content-type': 'application/octet-stream' }, body: f });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Erreur');
      if (attach) S.attach.push({ name: j.name, path: j.path });
      S.uploaded.add(j.path);
    } catch (e) { toast(`${f.name} : ${e.message}`); return; }
  }
  toast(files.length > 1 ? `${files.length} documents ajoutés` : 'Document ajouté');
  const s = S.current && byId(S.current); if (s) s.docsCount = (s.docsCount || 0) + files.length;
  await renderDocsPanel(true); renderAttach();
}
function toggleAttach(name) {
  const key = currentDocsKey();
  const d = (S.docs.get(key) || []).find(x => x.name === name); if (!d) return;
  const i = S.attach.findIndex(a => a.path === d.path);
  if (i >= 0) S.attach.splice(i, 1); else S.attach.push({ name: d.name, path: d.path });
  renderAttach(); renderDocsPanel();
}
function renderAttach() {
  const row = $('#attachRow'); if (!row) return;
  row.classList.toggle('hidden', !S.attach.length);
  row.innerHTML = S.attach.map((a, i) => IMG_RE.test(a.path)
    ? `<span class="att att-img"><img src="${viewUrl(a.path)}" alt="${esc(a.name)}" title="${esc(a.name)} : cliquer pour agrandir" data-file="${esc(a.path)}"><button data-unattach="${i}" title="Retirer">${ic('x')}</button></span>`
    : `<span class="att">${ic('clip')}${esc(a.name)}<button data-unattach="${i}" title="Retirer">${ic('x')}</button></span>`).join('');
}
// Après (ou pendant) un travail de Claude : afficher les documents qu'il a rangés
async function refreshDocsAfterRun(live) {
  const s = live.sessionId && byId(live.sessionId);
  const key = s?.docsKey || (S.current === live.sessionId || !S.current ? S.draftDocsKey : null);
  if (!key) return;
  const docs = await loadDocs(key);
  live.announced = live.announced || new Set();
  const added = docs.filter(d => d.mtime >= (live.startedAt || Date.now()) - 1000 && !live.announced.has(d.name) && !S.uploaded.has(d.path));
  added.forEach(d => live.announced.add(d.name));
  if (s) s.docsCount = docs.length;
  if (added.length) toast(added.length > 1 ? `Claude a rangé ${added.length} documents` : `Claude a rangé « ${added[0].name} » dans les documents`);
  if (S.view === 'session' && currentDocsKey() === key) { if (added.length) S.docsOpen = true; renderDocsPanel(); }
}
async function deleteDoc(key, name) {
  if (!confirm(`Supprimer « ${name} » ? Le fichier sera effacé de ton ordinateur.`)) return;
  await api('/api/docs/delete', { key, name });
  S.attach = S.attach.filter(a => a.name !== name || !a.path.includes(key));
  const s = S.sessions.find(x => x.docsKey === key); if (s && s.docsCount) s.docsCount--;
  toast('Document supprimé'); renderAttach();
  if (S.view === 'docs') renderDocsPage(); else renderDocsPanel(true);
}

// ================== Page Documents ==================
async function renderDocsPage() {
  const el = $('#view-docs');
  if (!$('#docsSearch', el)) {
    el.innerHTML = `<div class="page">
      <div class="page-head"><h1>Documents</h1><label class="search" style="width:300px;background:#fff">${ic('search')}<input id="docsSearch" placeholder="Rechercher un document" autocomplete="off"></label></div>
      <div id="docsGroups"><div class="note">Chargement…</div></div>
    </div>`;
    $('#docsSearch', el).oninput = () => renderDocsGroups();
  }
  try { S.allDocs = (await api('/api/docs/all')).groups; } catch (e) { S.allDocs = []; toast(e.message); }
  try { S.plans = (await api('/api/plans')).plans; } catch { S.plans = []; }
  renderDocsGroups();
}
function renderDocsGroups() {
  const box = $('#docsGroups'); if (!box) return;
  const q = ($('#docsSearch')?.value || '').toLowerCase().trim();
  const groups = (S.allDocs || []).map(g => {
    const s = g.sessionId && byId(g.sessionId);
    const title = s ? s.title : 'Nouvelle session (pas encore envoyée)';
    const docs = q ? g.docs.filter(d => (d.name + ' ' + title).toLowerCase().includes(q)) : g.docs;
    return { ...g, s, title, docs, last: Math.max(...g.docs.map(d => d.mtime)) };
  }).filter(g => g.docs.length).sort((a, b) => b.last - a.last);
  const plans = (S.plans || []).filter(p => !q || (p.title + ' ' + p.name).toLowerCase().includes(q));
  const plansCard = plans.length ? `<div class="card docs-group"><div class="card-head"><div><span class="group-t">Plans de Claude</span><div class="note" style="margin:2px 0 0">Les plans écrits en mode plan · ${plans.length}</div></div></div>
    <div class="docs-list">${plans.slice(0, q ? 100 : 8).map(p => `<div class="doc"><span class="doc-ic">${ic('file')}<small>PLAN</small></span><a class="doc-txt" data-file="${esc(p.path)}"><span class="doc-n">${esc(p.title)}</span><span class="doc-m">${fmtSize(p.size)} · ${ago(p.mtime)}</span></a></div>`).join('')}</div></div>` : '';
  if (!groups.length && !plansCard) {
    box.innerHTML = `<div class="card empty-docs">${PILO.replace('class="pilo"', 'class="pilo big-pilo"')}<h2>${q ? 'Aucun document trouvé' : 'Pas encore de documents'}</h2>
      <p class="note" style="max-width:520px;margin:8px auto 0">Dans une conversation, clique <b>Documents</b> (ou glisse un fichier dans la page) pour ranger tes briefs, captures et PDF avec elle. Tu les retrouves tous ici.</p></div>`;
    return;
  }
  box.innerHTML = plansCard + groups.map(g => `<div class="card docs-group">
    <div class="card-head">
      <div style="min-width:0">${g.s ? `<a class="group-t" data-open="${g.s.id}">${esc(g.title)}</a>` : `<span class="group-t">${esc(g.title)}</span>`}
      <div class="note" style="margin:2px 0 0">${g.s ? esc(g.s.scratch ? 'Sans dossier' : g.s.folder) + ' · ' : ''}${g.docs.length} document${g.docs.length > 1 ? 's' : ''}</div></div>
      ${g.s ? `<button class="btn btn-sm" data-open="${g.s.id}">Ouvrir la conversation</button>` : ''}
    </div>
    <div class="docs-list">${g.docs.map(d => docRowHTML(g.key, d)).join('')}</div>
  </div>`).join('');
}


const IMG_RE = /\.(png|jpe?g|gif|webp|avif|bmp|heic)$/i;
// ================== Visionneuse de fichiers ==================
const VIEW_KIND = ext => /^(html?|svg)$/.test(ext) ? 'page' : ext === 'pdf' ? 'pdf' : /^(png|jpe?g|gif|webp|avif|ico|bmp)$/.test(ext) ? 'image'
  : /^(mp4|webm|mov|m4v)$/.test(ext) ? 'video' : /^(mp3|m4a|wav|ogg)$/.test(ext) ? 'audio' : /^(md|markdown)$/.test(ext) ? 'md'
  : /^(txt|csv|tsv|log|json|js|mjs|ts|tsx|jsx|css|py|sh|zsh|yml|yaml|toml|xml|sql|rb|go|rs|java|kt|swift|c|cpp|h|php|ini|srt|vtt)$/.test(ext) ? 'text' : 'other';
const extOf = p => (String(p).split(/[\\/]/).pop().match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
function viewUrl(p) {
  const clean = String(p).replace(/\\/g, '/').replace(/^\/+/, '');
  return `/view/${window.PILOT_VIEW}/` + clean.split('/').map(encodeURIComponent).join('/');
}
// Chemin écrit par Claude (absolu, ~/…, ou relatif au dossier de la conversation) → chemin absolu
function resolvePath(p) {
  p = String(p || '').trim().replace(/^file:\/\//, '');
  try { p = decodeURI(p); } catch {}
  if (p.startsWith('~/') || p.startsWith('~\\')) return window.PILOT_HOME + p.slice(1);
  if (p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)) return p;
  const s = S.current && byId(S.current);
  const cwd = s?.cwd || S.draftCwd;
  return cwd ? cwd.replace(/[\\/]$/, '') + '/' + p.replace(/^\.\//, '') : null;
}
// Un chemin complet peut contenir des espaces (« /Users/moi/Mon dossier/photo.png »), un nom seul non
const looksLikeFile = c => !/^https?:/.test(c) && (/^(~[\\/]|\/|[A-Za-z]:[\\/])[^<>"'`|*?\n]+\.[a-z0-9]{1,6}$/i.test(c)
  || /^(\.\/)?[^\s<>"'`|*?]+\.[a-z0-9]{1,6}$/i.test(c) && /[\\/]|\.(html?|pdf|md|png|jpe?g|gif|svg|webp|csv|txt|mp4|mov|mp3|wav|docx?|xlsx?|pptx?|json|zip)$/i.test(c));

// ----- Fichiers cités par Claude : montrés sous sa réponse (images et vidéos en grand, le reste en vignette) -----
// S.found : ce que le serveur a trouvé pour chaque fichier (chemin réel, ou false s'il est introuvable)
const SHOW_RE = /\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mov|m4v|mp3|m4a|wav|ogg|pdf|docx?|xlsx?|pptx?)$/i;
const docsCtx = () => ({ key: currentDocsKey(), cwd: (S.current && byId(S.current)?.cwd) || S.draftCwd || '' });
// Un dossier de l'ordinateur (« ~/Downloads/Vidéos/V37 »), pas une commande ni une adresse du genre /api/truc
const looksLikeFolder = c => /^(~|\/Users\/[^/]+|\/home\/[^/]+|\/Volumes|(\/private)?\/tmp|[A-Za-z]:)[\\/][^<>"|*?\n…]+$/.test(c);
const isPath = c => looksLikeFile(c) || looksLikeFolder(c);
function citedFiles(text) {
  const out = new Set(), src = String(text || '').replace(/```[\s\S]*?```/g, '');
  for (const re of [/\]\(<?((?:[^()\n<>]|\([^()\n]*\))+)>?\)/g, /`([^`\n]+)`/g, /(?:^|[\s(«"])((?:~[\\/]|\/|[A-Za-z]:[\\/])[^\s`"<>|*?]+)/g])
    for (const m of src.matchAll(re)) { const p = m[1].trim().replace(/[.,;:)]+$/, ''); if (SHOW_RE.test(p) ? looksLikeFile(p) : looksLikeFolder(p) && !looksLikeFile(p)) out.add(p); }
  return [...out].slice(0, 12);
}
function citedHTML(text) {
  const { key } = docsCtx(), seen = new Set();
  let media = '', chips = '';
  for (const p of citedFiles(text)) {
    const hit = S.found.get(key + '|' + p);
    if (hit === undefined) { wantFiles(p); continue; }
    if (!hit || seen.has(hit)) continue; seen.add(hit);
    if (hit.endsWith('|dir')) { const d = hit.slice(0, -4); chips += `<button class="file-chip" data-file="${esc(d)}"><span class="doc-ic">${ic('folder')}</span><span>${esc(d.split(/[\\/]/).pop())}</span><b>Voir le dossier</b></button>`; continue; }
    const name = esc(hit.split(/[\\/]/).pop()), kind = VIEW_KIND(extOf(hit)), f = esc(hit);
    if (kind === 'image' || extOf(hit) === 'svg') media += `<figure class="shot"><img src="${viewUrl(hit)}" alt="${name}" data-file="${f}" title="Cliquer pour agrandir"><figcaption>${name}</figcaption></figure>`;
    else if (kind === 'video') media += `<figure class="shot"><video src="${viewUrl(hit)}" controls preload="metadata"></video><figcaption>${name}</figcaption></figure>`;
    else if (kind === 'audio') media += `<audio class="shot-audio" src="${viewUrl(hit)}" controls preload="metadata"></audio>`;
    else chips += `<button class="file-chip" data-file="${f}"><span class="doc-ic">${ic('file')}<small>${esc(extOf(hit).slice(0, 4).toUpperCase())}</small></span><span>${name}</span><b>Voir</b></button>`;
  }
  return (media ? `<div class="shots">${media}</div>` : '') + (chips ? `<div class="files-row" style="margin-top:8px">${chips}</div>` : '');
}
// Les demandes d'un même affichage partent ensemble
function wantFiles(p) {
  const { key, cwd } = docsCtx(), id = key + '|' + p;
  S.found.set(id, null);
  const q = wantFiles.q = wantFiles.q || { key, cwd, paths: [] };
  if (q.key !== key) { S.found.delete(id); return; }
  q.paths.push(p);
  clearTimeout(wantFiles.t);
  wantFiles.t = setTimeout(async () => {
    wantFiles.q = null;
    try {
      const { files } = await api('/api/locate', { paths: q.paths, key: q.key, cwd: q.cwd });
      q.paths.forEach((x, i) => S.found.set(q.key + '|' + x, files[i]?.dir ? files[i].show && files[i].path + '|dir' : files[i]?.path || false));
      if (files.some(f => f.path)) renderMsgs();
    } catch { q.paths.forEach(x => S.found.delete(q.key + '|' + x)); }
  }, 30);
}
// Dossier cité par Claude : ses vidéos et images, lisibles sur place ; le reste en boutons
function openFolder(hit) {
  closeViewer();
  const box = document.createElement('div'); box.className = 'viewer-back'; box.id = 'viewer'; box.dataset.dir = hit.path;
  const shots = [], chips = [];
  for (const f of hit.dir) {
    const n = esc(f.name), kind = VIEW_KIND(extOf(f.path)), src = viewUrl(f.path);
    if (kind === 'video') shots.push(`<figure class="shot"><video data-src="${src}" controls preload="metadata"></video><figcaption title="${n}">${n}</figcaption></figure>`);
    else if (kind === 'image') shots.push(`<figure class="shot"><img src="${src}" loading="lazy" alt="${n}" data-file="${esc(f.path)}"><figcaption title="${n}">${n}</figcaption></figure>`);
    else chips.push(`<button class="file-chip" data-file="${esc(f.path)}"><span class="doc-ic">${ic('file')}<small>${esc(extOf(f.path).slice(0, 4).toUpperCase())}</small></span><span>${n}</span></button>`);
  }
  box.innerHTML = `<div class="viewer"><div class="viewer-head"><span class="doc-ic">${ic('folder')}</span>
      <div class="viewer-t"><div class="doc-n">${esc(hit.path.split(/[\\/]/).pop())}</div><div class="doc-m">${esc(hit.path.replace(window.PILOT_HOME, '~'))}</div></div>
      <button class="btn btn-sm" data-vact="app">${ic('folder')} Ouvrir dans ${window.PILOT_OS === 'win' ? 'l’Explorateur' : 'le Finder'}</button>
      <button class="icon-btn" data-vact="close" title="Fermer (Échap)">${ic('x')}</button></div>
    <div class="viewer-body kind-dir">${chips.length ? `<div class="files-row">${chips.join('')}</div>` : ''}${shots.length ? `<div class="shots">${shots.join('')}</div>` : ''}${hit.dir.length ? '' : '<div class="viewer-msg">Aucun fichier à afficher dans ce dossier.</div>'}</div></div>`;
  document.body.appendChild(box);
  // chaque vidéo se charge quand elle arrive à l'écran
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.src = e.target.dataset.src; io.unobserve(e.target); } }), { root: $('.viewer-body', box), rootMargin: '200px' });
  $$('video', box).forEach(v => io.observe(v));
  box.addEventListener('click', e => {
    const a = e.target.closest('[data-vact]')?.dataset.vact;
    if (e.target === box || a === 'close') closeViewer();
    if (a === 'app') api('/api/open-file', { path: hit.path }).catch(err => toast(err.message));
  });
}
async function openViewer(p, opt = {}) {
  // le serveur retrouve le fichier ; s'il est hors de la conversation, il en met une copie dans ses Documents
  const ctx = docsCtx();
  let file = '', hit = null;
  if (opt.text == null) {
    try { hit = (await api('/api/locate', { paths: [p], ...ctx, open: true })).files[0]; }
    catch {} // serveur pas encore redémarré après une mise à jour : on tente l'adresse telle quelle
    file = hit?.path || resolvePath(p) || String(p);
    if (hit?.dir) return openFolder(hit);
    if (hit?.path) S.found.set(ctx.key + '|' + p, hit.path);
    if (hit?.copied) { toast('Copié dans les Documents de la conversation'); loadDocs(ctx.key).then(() => { renderDocsBtn(); renderMsgs(); }, () => {}); }
  }
  const name = opt.name || file.split(/[\\/]/).pop(), ext = opt.text != null ? 'md' : extOf(file), kind = VIEW_KIND(ext), url = file ? viewUrl(file) : '';
  closeViewer();
  const box = document.createElement('div');
  box.className = 'viewer-back'; box.id = 'viewer';
  box.innerHTML = `<div class="viewer">
    <div class="viewer-head">
      <span class="doc-ic">${ic('file')}<small>${esc(ext.slice(0, 4).toUpperCase())}</small></span>
      <div class="viewer-t"><div class="doc-n">${esc(name)}</div><div class="doc-m">${esc(opt.sub || file.replace(window.PILOT_HOME, '~'))}</div></div>
      ${file ? `<button class="btn btn-sm btn-primary" data-vact="dl" title="Copier dans ton dossier Téléchargements">${ic('download')} Télécharger</button>` : ''}
      ${file && /^(md|text|page)$/.test(kind) && ext !== 'htm' ? `<button class="btn btn-sm" data-vact="edit" title="Modifier ce document">${ic('pencil')} Modifier</button>` : ''}
      <button class="btn btn-sm" data-vact="full" title="Plein écran (F)">${ic('expand')} Plein écran</button>
      ${file ? `<a class="btn btn-sm" href="${url}" target="_blank" rel="noopener">${ic('external')} Nouvel onglet</a>
      <button class="btn btn-sm" data-vact="app">Ouvrir avec l’app</button>
      <button class="btn btn-sm" data-vact="reveal">${ic('folder')} ${window.PILOT_OS === 'win' ? 'Explorateur' : 'Finder'}</button>` : ''}
      ${opt.from ? '<button class="btn btn-sm" data-vact="back">Retour au dossier</button>' : ''}
      <button class="icon-btn" data-vact="close" title="Fermer (Échap)">${ic('x')}</button>
    </div>
    <div class="viewer-body kind-${kind}"><div class="note" style="padding:30px;text-align:center">Chargement…</div></div>
  </div>`;
  document.body.appendChild(box);
  box.addEventListener('click', e => {
    if (e.target === box) return closeViewer();
    const a = e.target.closest('[data-vact]'); if (!a) return;
    if (a.dataset.vact === 'close') closeViewer();
    if (a.dataset.vact === 'back') openViewer(opt.from);
    if (a.dataset.vact === 'full') toggleFull();
    if (a.dataset.vact === 'dl') downloadFile(file);
    if (a.dataset.vact === 'edit') editDoc(file, $('.viewer-body', box), () => openViewer(p, opt));
    if (a.dataset.vact === 'app') api('/api/open-file', { path: file }).then(() => toast('Ouverture…'), err => toast(err.message));
    if (a.dataset.vact === 'reveal') api('/api/reveal-file', { path: file }).catch(err => toast(err.message));
  });
  const body = $('.viewer-body', box);
  if (opt.text != null) { body.innerHTML = `<div class="md-view">${md(opt.text)}</div>`; return; }
  // vérifier que le fichier est accessible avant d'afficher
  let r; try { r = await fetch(url, { method: kind === 'text' || kind === 'md' ? 'GET' : 'HEAD' }); } catch {}
  if (!r || !r.ok) { $$('.viewer-head [data-vact]:not([data-vact="close"]), .viewer-head a', box).forEach(x => x.remove()); body.innerHTML = `<div class="viewer-msg">${ic('file')}<b>${hit?.outside ? 'Fichier protégé' : 'Ce fichier n’existe plus'}</b>${hit?.outside ? 'Il est dans un dossier privé du système, Pilot ne l’ouvre pas.' : 'Il a été déplacé, renommé ou effacé. Demande à Claude de le remettre dans les Documents de la conversation.'}<button class="btn btn-primary" data-docreveal="${esc(ctx.key)}" style="margin-top:14px">${ic('folder')} Ouvrir le dossier de la conversation</button></div>`; return; }
  // Les pages sont isolées par le serveur (en-tête « sandbox ») : elles ne peuvent pas toucher au tableau de bord.
  if (kind === 'page' || kind === 'pdf') body.innerHTML = `<iframe src="${url}" title="${esc(name)}"></iframe>`;
  else if (kind === 'image') body.innerHTML = `<img src="${url}" alt="${esc(name)}">`;
  else if (kind === 'video') body.innerHTML = `<video src="${url}" controls autoplay></video>`;
  else if (kind === 'audio') body.innerHTML = `<audio src="${url}" controls autoplay></audio>`;
  else if (kind === 'md' || kind === 'text') {
    const text = await r.text();
    const big = text.length > 2e6;
    body.innerHTML = kind === 'md' && !big ? `<div class="md-view">${md(text)}</div>` : `<pre class="text-view">${esc(big ? text.slice(0, 2e6) + '\n…' : text)}</pre>`;
  } else body.innerHTML = `<div class="viewer-msg">${ic('file')}<b>Aperçu impossible pour ce type de fichier</b>Ouvre-le avec l’application prévue (Word, Excel, Keynote…).<button class="btn btn-primary" data-vact="app" style="margin-top:14px">Ouvrir avec l’app</button></div>`;
}
// Modifier un document : le texte brut dans une grande zone, puis Enregistrer (ou Annuler)
async function editDoc(file, body, reopen) {
  let text; try { const r = await fetch(viewUrl(file)); if (!r.ok) throw 0; text = await r.text(); } catch { toast('Impossible de lire ce fichier'); return; }
  body.className = 'viewer-body kind-edit';
  body.innerHTML = `<div class="doc-edit"><textarea spellcheck="true"></textarea>
    <div class="doc-edit-bar"><span class="note">Modifie le texte, puis enregistre.</span><button class="btn btn-sm" data-ed="cancel">Annuler</button><button class="btn btn-sm btn-primary" data-ed="save">${ic('check')} Enregistrer</button></div></div>`;
  const ta = $('textarea', body); ta.value = text; ta.focus();
  $('[data-ed="cancel"]', body).onclick = reopen;
  $('[data-ed="save"]', body).onclick = async () => {
    try { await api('/api/save-file', { path: file, text: ta.value }); toast('Document enregistré'); reopen(); }
    catch (e) { toast(e.message); }
  };
}
async function downloadFile(p) {
  try { const j = await api('/api/download-file', { path: p }); toast(`Enregistré dans Téléchargements : ${j.name}`); }
  catch (e) { toast(e.message); }
}
function closeViewer() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); $('#viewer')?.remove(); }
// Plein écran : la visionneuse prend toute la fenêtre, et tout l'écran si le navigateur le permet
function toggleFull() {
  const v = $('#viewer'); if (!v) return;
  const on = !v.classList.contains('full');
  v.classList.toggle('full', on);
  if (on && v.requestFullscreen) v.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) $('#viewer')?.classList.remove('full'); });
// Fichiers écrits par Claude dans un groupe d'étapes : affichés en clair, cliquables
function filesRowHTML(group) {
  const seen = new Set(), files = [];
  for (const m of group) if ((m.name === 'Write' || m.name === 'NotebookEdit') && m.file && !seen.has(m.file)) { seen.add(m.file); files.push(m.file); }
  const plans = group.filter(m => m.plan).map(m => `<button class="file-chip" data-plan="${S.planTexts.push(m.plan) - 1}"><span class="doc-ic">${ic('file')}<small>PLAN</small></span><span>Plan de Claude</span><b>Lire</b></button>`).join('');
  if (!files.length) return plans ? `<div class="msg files-row">${plans}</div>` : '';
  return `<div class="msg files-row">${plans}${files.slice(0, 12).map(f => `<button class="file-chip" data-file="${esc(f)}" title="${esc(f)}"><span class="doc-ic">${ic('file')}<small>${esc(extOf(f).slice(0, 4).toUpperCase())}</small></span><span>${esc(f.split(/[\\/]/).pop())}</span><b>Voir</b></button>`).join('')}</div>`;
}

// ================== Comment ça marche ==================
function renderInfo() {
  const el = $('#view-info');
  const arrow = `<span class="flow-arrow">${ic('arrow')}</span>`;
  const node = (n, icon, title, text, cls = '') => `<div class="node ${cls}"><span class="node-ic">${n ? `<b>${n}</b>` : ic(icon)}</span><div class="node-t">${title}</div><div class="node-x">${text}</div></div>`;
  const sec = (n, title, sub, body) => `<div class="card info-sec"><div class="info-head"><span class="info-n">${n}</span><div><h2>${title}</h2><p class="note" style="margin:4px 0 0">${sub}</p></div></div>${body}</div>`;
  const [rm, re] = route(S.state.profile, 'bug');
  el.innerHTML = `<div class="page">
    <div class="page-head"><h1>Comment ça marche</h1></div>
    <div class="card hero-info">
      <div class="hero-pilo">${PILO}</div>
      <div><h2 style="font-size:22px">Claude Pilot en une phrase</h2>
      <p class="lead">Un tableau de bord qui tourne <b>sur ton ordinateur</b> : il retrouve toutes tes conversations Claude Code, choisit <b>le bon modèle</b> pour chaque tâche et te montre <b>où part ton quota</b>.</p></div>
    </div>

    ${sec(1, 'Le chemin d’un message', 'Ce qui se passe quand tu cliques sur « Envoyer ».', `
      <div class="flow">
        ${node('', 'chat', 'Toi', 'Tu décris ta tâche, en français, comme à un collègue.')}${arrow}
        ${node('', 'tune', 'Claude Pilot', 'Choisit le modèle et l’effort, et ajoute le cadrage si tu l’as coché.', 'hl')}${arrow}
        ${node('', 'terminal', 'Claude Code', 'Travaille dans ton dossier : lit, cherche, modifie tes fichiers.')}${arrow}
        ${node('', 'star', 'Claude', 'Le modèle d’Anthropic réfléchit et répond.')}
      </div>
      <div class="flow-back">${ic('check')} Les étapes et la réponse s’affichent en direct. La conversation est enregistrée par Claude Code : tu la retrouves aussi dans l’app Claude.</div>`)}

    ${sec(2, 'D’où viennent les informations', 'Claude Pilot ne fait que lire ce qui est déjà sur ton ordinateur.', `
      <div class="sources">
        <div class="srcs">
          ${node('', 'chat', 'Tes conversations', 'Les fichiers que Claude Code écrit à chaque échange (dossier .claude).')}
          ${node('', 'star', 'L’app Claude', 'Titres, conversations épinglées, et tes limites 5 h / semaine.')}
          ${node('', 'folder', 'Tes fichiers CLAUDE.md', 'Les consignes que Claude relit à chaque message.')}
        </div>
        <span class="flow-arrow">${ic('arrow')}</span>
        <div class="node hl big">${PILO}<div class="node-t">Claude Pilot</div><div class="node-x">Rassemble tout dans une seule page.</div></div>
      </div>
      <div class="flow-back">${ic('check')} Rien ne sort de ton ordinateur : la page n’est accessible que depuis cet ordinateur.</div>`)}

    ${sec(3, 'Le routeur : le bon modèle pour chaque tâche', 'Inutile de sortir le plus gros modèle pour changer une couleur.', `
      <div class="flow">
        ${node(1, '', 'Ta demande', '« Corrige le bug du formulaire de connexion »')}${arrow}
        ${node(2, '', 'Type de tâche', 'Détecté automatiquement : <b>Corriger un bug</b>')}${arrow}
        ${node(3, '', 'Ton profil', '<b>' + esc(PROFILES.find(p => p.id === S.state.profile).label) + '</b> (à changer dans Réglages)')}${arrow}
        ${node(4, '', 'Le réglage', `<b>${MODEL_NAMES[rm]}</b> · effort ${EFFORTS[re].toLowerCase()}`, 'hl')}
      </div>
      <div class="models">
        <div class="model"><b>Haiku</b><span>Rapide et léger : petites modifs, questions.</span><i style="width:25%"></i></div>
        <div class="model"><b>Sonnet</b><span>L’écriture : posts, mails, scripts, contenu.</span><i style="width:55%"></i></div>
        <div class="model"><b>Opus</b><span>Tout le développement : bugs, fonctionnalités, analyse, architecture.</span><i style="width:100%"></i></div>
        <div class="note" style="margin:4px 0 0">La barre donne une idée du coût par message. L’<b>effort</b> règle combien Claude réfléchit avant de répondre.</div>
      </div>`)}

    ${sec(4, 'Pourquoi les longues conversations coûtent cher', 'À chaque message, Claude relit toute la conversation depuis le début.', `
      <div class="ctx-demo">
        ${[1, 2, 3, 4, 5].map(i => `<div class="ctx-col"><i style="height:${18 * i}%"></i><span>Message ${i}</span></div>`).join('')}
        <span class="flow-arrow">${ic('arrow')}</span>
        <div class="ctx-col good"><i style="height:22%"></i><span>Après « Compacter »</span></div>
      </div>
      <ul class="tips" style="margin-top:14px">
        <li><b>Compacter</b> (/compact) : Claude résume la conversation et garde l’essentiel. Les messages suivants coûtent beaucoup moins.</li>
        <li><b>Repartir à neuf</b> : pour un nouveau sujet, ouvre une nouvelle session plutôt que de continuer l’ancienne.</li>
        <li>Claude Pilot te prévient quand une conversation devient lourde, en haut de la conversation.</li>
      </ul>`)}

    ${sec(5, 'Pendant que Claude travaille', 'Tu vois en direct ce qu’il fait, étape par étape.', `
      <div class="grid2">
        <div class="demo">
          <div class="demo-t">Son plan</div>
          <div class="plan-item done"><span class="dot done">${ic('check')}</span>Trouver le formulaire</div>
          <div class="plan-item now"><span class="dot now">2</span>Corriger la validation</div>
          <div class="plan-item todo"><span class="dot">3</span>Tester la connexion</div>
        </div>
        <div class="demo">
          <div class="demo-t">Ses actions</div>
          <ol class="steps-list" style="display:block;padding:0">
            <li class="step"><span class="dot done">${ic('check')}</span><div class="step-txt"><div class="step-lab">Cherche <b>loginForm</b></div></div></li>
            <li class="step"><span class="dot done">${ic('check')}</span><div class="step-txt"><div class="step-lab">Lit <b>login.js</b></div></div></li>
            <li class="step"><span class="dot now"><span class="spin"></span></span><div class="step-txt"><div class="step-lab">Modifie <b>login.js</b></div></div></li>
          </ol>
        </div>
      </div>
      <p class="note" style="margin:12px 0 0">Une fois fini, les étapes se replient en une ligne (« 6 étapes ») : clique dessus pour les revoir.</p>`)}

    ${sec(6, 'Tes documents, rangés avec chaque conversation', 'Briefs, captures, PDF, exports : plus besoin de les chercher partout.', `
      <div class="flow">
        ${node(1, '', 'Tu ajoutes un fichier', 'Bouton <b>Documents</b> d’une conversation, trombone, ou glisser-déposer.')}${arrow}
        ${node(2, '', 'Claude en ajoute aussi', 'Quand il produit un document important (rapport, script, export…), il le range lui-même ici.')}${arrow}
        ${node(3, '', 'Claude peut le lire', 'Joins-le à un message : Claude l’ouvre si c’est utile.')}${arrow}
        ${node(4, '', 'Tu le retrouves', 'Page <b>Documents</b> : tous tes fichiers, classés par conversation.', 'hl')}
      </div>
      <p class="note" style="margin:12px 0 0">À la différence des fichiers CLAUDE.md, ces documents ne sont pas renvoyés à chaque message : Claude ne les lit que quand tu les joins.</p>
      <div class="flow-back">${ic('file')} Clique sur un document, ou sur un fichier créé par Claude dans la conversation, pour l’afficher directement : page HTML, PDF, image, vidéo, texte… Les fichiers Word ou Excel s’ouvrent dans leur application.</div>`)}

    ${sec(7, 'Les pages', 'Tout est accessible depuis la barre de gauche.', `
      <div class="pages">
        <div class="pg">${ic('home')}<b>Accueil</b><span>Lancer une nouvelle tâche et reprendre une conversation récente.</span></div>
        <div class="pg">${ic('chat')}<b>Conversation</b><span>Discuter avec Claude, voir ses étapes, renommer, épingler, compacter.</span></div>
        <div class="pg">${ic('file')}<b>Documents</b><span>Tous les fichiers rangés avec tes conversations, avec une recherche.</span></div>
        <div class="pg">${ic('chart')}<b>Suivi</b><span>Tes limites dans le temps et ce que consomme chaque dossier et chaque modèle.</span></div>
        <div class="pg">${ic('sliders')}<b>Réglages</b><span>Ton profil, le tableau du routeur et le poids de tes fichiers CLAUDE.md.</span></div>
      </div>`)}

    ${sec(8, 'Les limites 5 h et semaine', 'Les deux compteurs en haut de l’accueil.', `
      <div class="grid2">
        <div class="demo"><div class="demo-t">Limite 5 h</div><div class="meter"><i style="width:26%"></i></div><p class="note" style="margin:8px 0 0">Ce que tu as utilisé sur les 5 dernières heures. Elle se libère au fil du temps.</p></div>
        <div class="demo"><div class="demo-t">Limite semaine</div><div class="meter"><i style="width:10%;background:var(--ink-2)"></i></div><p class="note" style="margin:8px 0 0">Ton total de la semaine. Ces chiffres sont relevés par l’app Claude elle-même.</p></div>
      </div>`)}
  </div>`;
}

// ================== Renommer ==================
function startRename(id, el) {
  const s = byId(id); if (!s || !el) return;
  const input = document.createElement('input');
  input.className = 'rename-input'; input.value = s.title; input.maxLength = 140;
  el.replaceWith(input); input.focus(); input.select();
  let done = false;
  const finish = async save => {
    if (done) return; done = true; renderSide.h = null;
    const t = input.value.trim();
    if (save && t && t !== s.title) {
      try { await api('/api/rename', { id, title: t }); s.title = t; toast('Conversation renommée'); } catch (e) { toast(e.message); }
    }
    input.replaceWith(el);
    renderSide(); if (S.view === 'session') renderSessionHead(); if (S.view === 'home') renderHomeData();
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') finish(false); });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', e => e.stopPropagation());
}

// ================== Évènements globaux ==================
document.addEventListener('click', e => {
  if (!e.target.closest('.ctx-wrap')) $('#ctxPop')?.classList.add('hidden');
  if (e.target.closest('.rename-input')) return;
  const qk = e.target.closest('[data-quick]'); if (qk) { setQuick(qk.dataset.quick); return; }
  const qd = e.target.closest('[data-qdel]'); if (qd) { const l = S.live.get(S.current || 'draft'); l?.queue?.splice(+qd.dataset.qdel, 1); renderQueue(); return; }
  const pl = e.target.closest('[data-plan]'); if (pl) { openViewer('', { text: S.planTexts[+pl.dataset.plan] || '', name: 'Plan de Claude', sub: 'Proposé en mode plan' }); return; }
  const vw = e.target.closest('[data-file]'); if (vw) { e.preventDefault(); const from = vw.closest('#viewer')?.dataset.dir; openViewer(vw.dataset.file, from ? { from } : {}); return; }
  if (e.target.closest('[data-login]')) { api('/api/login', {}).then(() => toast('Une fenêtre s’ouvre : suis les étapes pour te reconnecter'), err => toast(err.message)); return; }
  const cp = e.target.closest('[data-copy]'); if (cp) { copy(cp.dataset.copy); return; }
  const pin = e.target.closest('[data-pin]'); if (pin) { e.stopPropagation(); togglePin(pin.dataset.pin); return; }
  if (e.target.closest('[data-act="docs"]')) { S.docsOpen = !S.docsOpen; renderDocsPanel(); return; }
  if (e.target.closest('[data-act="closedocs"]')) { S.docsOpen = false; renderDocsPanel(); return; }
  const at = e.target.closest('[data-attach]'); if (at) { toggleAttach(at.dataset.attach); return; }
  const ua = e.target.closest('[data-unattach]'); if (ua) { S.attach.splice(+ua.dataset.unattach, 1); renderAttach(); renderDocsPanel(); return; }
  const dd = e.target.closest('[data-docdel]'); if (dd) { deleteDoc(dd.dataset.docdel, dd.dataset.name); return; }
  const dl = e.target.closest('[data-docdl]'); if (dl) { downloadFile(dl.dataset.docdl); return; }
  const dr = e.target.closest('[data-docreveal]'); if (dr) { api('/api/docs/reveal', { key: dr.dataset.docreveal, name: dr.dataset.name || '' }).catch(err => toast(err.message)); return; }
  const rn = e.target.closest('[data-rename]'); if (rn) { e.stopPropagation(); const box = rn.closest('[data-open], .s-head'); startRename(rn.dataset.rename, $('.conv-title, .t', box)); return; }
  const st = e.target.closest('.steps-head'); if (st) { const g = st.parentElement; g.classList.toggle('open'); const k = g.dataset.steps; g.classList.contains('open') ? S.openSteps.add(k) : S.openSteps.delete(k); return; }
  if (e.target.closest('[data-more]')) { S.sideMax = (S.sideMax || 25) + 50; renderSide(); return; }
  const tf = e.target.closest('[data-togglefolders]'); if (tf) { S.showFolders = !S.showFolders; renderSide(); return; }
  const nw = e.target.closest('[data-newin]'); if (nw) { newSession(nw.dataset.newin); return; }
  const op = e.target.closest('[data-open]'); if (op) { openSession(op.dataset.open); return; }
  const fd = e.target.closest('[data-folder]'); if (fd) { const k = fd.dataset.folder; S.openFolders.has(k) ? S.openFolders.delete(k) : S.openFolders.add(k); renderSide(); return; }
  const nv = e.target.closest('.nav-item'); if (nv?.dataset.view) { show(nv.dataset.view); return; }
});
document.addEventListener('dblclick', e => {
  const c = e.target.closest('.conv[data-open]'); if (c) startRename(c.dataset.open, $('.conv-title', c));
});
$('#newSessionBtn').onclick = () => newSession();
// glisser-déposer des fichiers dans une conversation
let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragenter', e => { if (S.view !== 'session' || !hasFiles(e)) return; dragDepth++; $('#dropOverlay')?.classList.remove('hidden'); });
document.addEventListener('dragleave', e => { if (S.view !== 'session' || !hasFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $('#dropOverlay')?.classList.add('hidden'); } });
document.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener('drop', e => {
  if (!hasFiles(e)) return; e.preventDefault(); dragDepth = 0; $('#dropOverlay')?.classList.add('hidden');
  if (S.view !== 'session') { toast('Ouvre une conversation pour y ranger des documents'); return; }
  S.docsOpen = true; uploadFiles([...e.dataTransfer.files], { attach: true });
});
$('#search').addEventListener('input', e => { S.search = e.target.value.trim(); renderSide(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#viewer')) { closeViewer(); return; }
  if ((e.key === 'f' || e.key === 'F') && $('#viewer') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { toggleFull(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#search').focus(); }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); newSession(); }
});

async function attachRuns() {
  try {
    const { runs } = await api('/api/runs');
    for (const r of runs) if (r.sessionId && !S.live.get(r.sessionId)?.running && ![...S.live.values()].some(l => l.runId === r.runId)) { const auto = r.prompt?.startsWith(AUTO_SAVE.slice(0, 70)) ? 'save' : r.prompt?.startsWith(AUTO_COMPACT.slice(0, 40)) ? 'compact' : undefined, live = { running: true, thinking: true, auto, from: 0, startedAt: r.startedAt, cwd: r.cwd, items: r.prompt ? [{ role: 'user', text: r.prompt.replace(SCOPE_TEXT, '') }] : [], runId: r.runId, sessionId: r.sessionId }; S.live.set(r.sessionId, live); follow(live, r.sessionId); }
  } catch {}
}
(async function init() {
  hydrateIcons();
  $('.brand').insertAdjacentHTML('afterbegin', PILO);
  try { S.state = { ...S.state, ...(await api('/api/state')) }; } catch {}
  S.composer.scope = S.state.profile !== 'qualite';
  await Promise.all([loadSessions(), loadSync()]);
  show('home');
  // reprendre l'affichage des runs encore actifs (ex. après rechargement de la page)
  await attachRuns();
  // page rechargée parce que Claude Pilot a redémarré : on revient où tu étais, avec ton texte
  try {
    const back = JSON.parse(sessionStorage.getItem('pilot-back') || 'null'); sessionStorage.removeItem('pilot-back');
    if (back?.id && byId(back.id)) await openSession(back.id);
    if (back?.text && $('#prompt')) { $('#prompt').value = back.text; autoGrow($('#prompt')); }
  } catch {}
  setInterval(() => { if (document.visibilityState === 'visible') loadSessions(); }, 6000);
})();
