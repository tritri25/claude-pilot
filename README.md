<p align="center"><img src="assets/icon.png" width="120" alt=""></p>

# Claude Pilot

Un tableau de bord pour piloter **Claude Code** sans gaspiller ton quota. Il tourne sur ton ordinateur, sur Mac et sur Windows.

- **Toutes tes conversations** Claude Code au même endroit : récentes, épinglées (y compris celles épinglées dans l'app Claude), classées par dossier, renommables.
- **Discuter avec Claude** directement depuis le tableau de bord, en voyant ses étapes en direct : son plan, les fichiers qu'il lit et ceux qu'il modifie.
- **Des documents rangés avec chaque conversation** : briefs, captures, PDF… Tu les ajoutes par glisser-déposer, tu les joins à un message pour que Claude les lise, et tu les retrouves tous dans la page Documents.
- **Tu vois qui travaille** : dans le menu, une conversation passe en orange pendant que Claude travaille et en vert quand il a fini.
- **Écrire pendant que Claude travaille** : ton message attend son tour, ou part tout de suite avec « Envoyer maintenant ».
- **Modèle en un clic** : Haiku, Sonnet ou Opus directement dans la zone de saisie.
- **Parler à Claude** : bouton micro pour dicter ta demande au lieu de la taper.
- **Une visionneuse intégrée** : pages HTML, PDF, images, vidéos, Markdown et textes s'affichent directement, en plein écran si tu veux, y compris les plans de Claude et tes fichiers CLAUDE.md. Les fichiers créés par Claude sont cliquables dans la conversation.
- **Le bon modèle pour chaque tâche** : tu décris ta demande, Claude Pilot choisit le modèle et l'effort selon ton profil (Économie, Équilibré, Qualité). Tout le développement passe par Opus, l'écriture par Sonnet, les petites tâches par Haiku.
- **Tes limites et ta consommation** : limite 5 h, limite semaine, consommation par dossier et par modèle.
- **Les bons réflexes** : alerte quand une conversation devient lourde, bouton « Compacter », analyse du poids de tes fichiers CLAUDE.md.
- Une page **« Comment ça marche »** qui explique tout avec des schémas.

## Avant de commencer

1. **Claude Code** installé et connecté à ton compte ([claude.com/claude-code](https://claude.com/claude-code)). Pour vérifier, ouvre un terminal, tape `claude`, puis `/login` si besoin.
2. **Node.js 18 ou plus récent** (gratuit) : [nodejs.org](https://nodejs.org/fr/download), version LTS.

## Installation sur Mac

1. Télécharge `Claude-Pilot-Mac.zip` depuis la page [Releases](../../releases) et double-clique-le pour le décompresser.
2. Glisse **Claude Pilot** dans ton dossier **Applications**.
3. Ouvre-le. Le tableau de bord s'ouvre dans ton navigateur.

> **macOS bloque l'ouverture ?** L'app n'est pas signée par Apple. Va dans **Réglages Système → Confidentialité et sécurité**, descends jusqu'au message sur Claude Pilot et clique **Ouvrir quand même**. Tu n'auras à le faire qu'une fois.

Claude Pilot tourne ensuite en arrière-plan. Relancer l'app rouvre simplement la page. Pour l'arrêter : **Réglages → Arrêter Claude Pilot**.

## Installation sur Windows

1. Télécharge `Claude-Pilot-Windows.zip` depuis la page [Releases](../../releases). Fais un clic droit, puis **Extraire tout**, par exemple dans Documents.
2. Dans le dossier, double-clique **Creer un raccourci sur le Bureau.cmd**. Tu n'as à le faire qu'une fois.
3. Ouvre **Claude Pilot** depuis le Bureau. Il tourne en arrière-plan, sans fenêtre à garder ouverte. Pour l’arrêter : **Réglages → Arrêter**.

> **« Windows a protégé votre ordinateur » ?** Clique **Informations complémentaires**, puis **Exécuter quand même**.

## Lancer depuis le code

```bash
git clone <ce dépôt> claude-pilot
cd claude-pilot
npm start
```

Puis ouvre http://localhost:4747.

Pour fabriquer les paquets Mac et Windows (sur un Mac) : `npm run build`. Les fichiers sont créés dans `dist/`.

## D'où viennent les chiffres

| Information | Source | Fiabilité |
|---|---|---|
| Limites 5 h et semaine | relevés écrits par l'app Claude | mesuré |
| Consommation par session | coût équivalent API écrit par Claude Code dans chaque conversation | mesuré |
| Poids des CLAUDE.md | longueur du texte | estimé |

Avec un abonnement, la « consommation » n'est pas une facture : c'est la part de ton quota utilisée.

## Confidentialité

Tout reste sur ton ordinateur. Claude Pilot lit les fichiers que Claude Code et l'app Claude enregistrent déjà, et n'envoie rien ailleurs. Le serveur n'accepte que les connexions venant de ton propre ordinateur (`localhost`), et chaque page reçoit un jeton secret : un autre site ouvert dans ton navigateur ne peut pas piloter Claude à ta place.

Les préférences de Claude Pilot (épingles, titres, cache) et tes documents (sous-dossier `documents`) sont rangés dans :
- Mac : `~/Library/Application Support/Claude Pilot`
- Windows : `%APPDATA%\Claude Pilot`

---

Projet indépendant, non affilié à Anthropic. Claude et Claude Code sont des marques d'Anthropic.
