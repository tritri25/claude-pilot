# Claude Pilot

Tableau de bord local pour piloter Claude Code sans gaspiller son quota. Interface en français, pour un utilisateur non technicien.

## Règles à toujours suivre
- **Chaque modification est publiée sans demander** : augmenter `version` dans `package.json`, puis `npm run release -- "Version X.Y.Z : résumé"` (commit, push, release GitHub avec les zips Mac + Windows), puis réinstaller l'app dans `/Applications`, et copier `dist/*.zip` dans `~/Downloads`.
- **Si cette conversation tourne depuis Claude Pilot** (voir `/api/runs` sur le port 4747) : ne jamais arrêter le serveur. Remplacer le `.app` sur place (copie sous `.Claude Pilot.new.app`, puis renommage) et demander à l'utilisateur de redémarrer (Réglages → Arrêter, puis rouvrir l'app).
- Tester sur le **port 4848** avec un `PILOT_DATA` temporaire, jamais sur les vraies données.
- Vérifier `git status` avant de modifier : d'autres sessions travaillent parfois sur le dépôt.
- Toujours garder Mac **et** Windows.
- Opus pour le développement, la recherche et l'usage du navigateur.
- Style : neutre (inspiré de Digifox), accent violet `#7C3AED`, mascotte Pilo. Uniquement l'essentiel à l'écran.

## Structure
- `server.mjs` : serveur Node sans dépendance, uniquement sur localhost:4747. Lance `claude -p --output-format stream-json` et renvoie le flux au navigateur (SSE). Sécurité : jeton `x-pilot-token`, vérification de l'origine et du Host.
- `public/` : front en JavaScript « vanilla » (`app.js`, `styles.css`, `index.html`).
- `scripts/build.mjs` (app Mac `.app` + lanceur Windows) et `scripts/release.mjs`.
- Données : `PILOT_DATA`, sinon `data/` s'il existe, sinon `~/Library/Application Support/Claude Pilot` (Windows : `%APPDATA%\Claude Pilot`).
- Dossier d’une conversation : celui où elle a été lancée (`setCwd` dans `scanTranscript`), jamais le dernier où Claude est passé (`cd /tmp/…`, souvent supprimé ensuite) ; la reprise n’est possible que depuis le premier.
- Claude Code : le binaire fourni par l'app Claude (`~/Library/Application Support/Claude/claude-code/<version>/…`), recherché à chaque lancement car l'app Claude efface les anciennes versions.

## Fonctionnalités clés
Routeur modèle/effort par type de tâche (Réglages), étapes de Claude en direct, file d'attente des messages, Stop (arrêt forcé), dictée vocale, Documents par conversation (Claude y range ses fichiers importants), visionneuse + téléchargement, épingles, renommage, page « Comment ça marche », compactage automatique (Essentiel.md puis /compact au-delà du seuil réglé).

Fichiers cités par Claude : `locateFile` (serveur) les retrouve ou les copie dans les Documents (jamais depuis un dossier caché ou système), `citedHTML` (page) affiche images et vidéos sous la réponse. Dossiers cités : `locateDir` (serveur) et `openFolder` (page, bouton « Voir le dossier ») ; un dossier hors des conversations n’est lisible qu’après un clic (`opened`, jusqu’à l’arrêt de Pilot), jamais s’il est caché ou système (`isPrivate`). Textes à envoyer : jamais de « > » en début de ligne (consigne dans `DOCS_PROMPT`, et `noQuote` les retire à l’affichage et à la copie). Défilement : `stick` / `bindScroll`, et `patchMsgs` ne remplace que les blocs modifiés. Windows : `scripts/launch.mjs` lance le serveur en arrière-plan et le relance s'il plante. Journal : `pilot.log` dans le dossier de données.

Plusieurs ordinateurs (Réglages) : `syncTick` / `syncSend` passent par un dossier synchronisé (Google Drive) `Claude Pilot/{machines,envoi}` ; chaque demande est chiffrée (AES-GCM, clé tirée du code commun) et ne s’exécute qu’une fois.

Consignes en route : Claude est lancé avec `--input-format stream-json`, l’entrée reste ouverte et `/api/run/<id>/say` y ajoute un message sans interrompre le travail (`run.waiting` = pas encore lus). La file d’attente ne sert plus que pour les commandes `/…`. Tant qu’un travail tourne en arrière-plan (`run.bg`, événement `background_tasks_changed`), l’entrée n’est pas fermée après la réponse (`settle`) : la fermer coupait ce travail et bloquait les messages suivants. Aucun bouton n’interrompt Claude, à part Stop.

Dictée : la reconnaissance du navigateur donne un brouillon en direct ; si `whisper-cli` et un modèle `ggml-*.bin` sont présents (`<données>/voix`, ou Homebrew pour le programme), `/api/dictation` retranscrit l’enregistrement en local à la fin (`finishDictation`) et remplace le brouillon, sauf s’il a été corrigé à la main. Vocabulaire à reconnaître : `VOICE_WORDS`. Sans Whisper, la dictée du navigateur reste seule. À l’envoi, le message s’affiche aussitôt avec le brouillon et part à Claude dès la version précise prête (`later`, `prev.pending` garde l’ordre) : ne jamais faire attendre l’utilisateur. Un texte affiché ne doit jamais disparaître : Chrome abandonne parfois la phrase en cours (`forgot` la garde), et `texts` conserve le texte non envoyé de chaque conversation quand l’écran change. Animations : `wave` (barres du micro), `voiceText` (mots qui apparaissent, via une copie posée sur la zone de saisie), `playFx` (bulle qui monte à l’envoi, texte qui se corrige) ; toutes coupées si l’ordinateur demande moins d’animations. Le service vocal de l’app Claude n’est pas ouvert aux autres logiciels.

Compactage automatique : la page décide avec la taille en direct (`run.ctx` → `live.ctx`), jamais avec l’historique relu, en retard d’un message (cause des doubles compactages). Si Claude se compacte seul pendant le rangement, Pilot ne relance pas `/compact`. Rien n’en est affiché (`hide` côté page et dans `readMessages`, `hidden(live)` pour la carte).
