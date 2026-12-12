#!/bin/zsh
# Double-clique ce fichier pour lancer Claude Pilot depuis le code (sans installer l'app).
cd "$(dirname "$0")"
node server.mjs --open
