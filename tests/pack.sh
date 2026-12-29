#!/bin/sh
# Playable zip of a release build: sh tests/pack.sh <dist dir> <name>   ->  releases/<name>.zip
set -e
t=$(mktemp -d); mkdir -p "$t/$2" releases
cp -r "$1" "$t/$2/dist"; cp serve.mjs "$t/$2/"
cat > "$t/$2/HOW-TO-RUN.txt" <<TXT
Aetherfall - $2
1. Unzip this folder.
2. Install Node.js (nodejs.org) if you do not have it.
3. In this folder run:   node serve.mjs
4. Open the address it prints in Chrome.
Phone: upload everything inside dist/ to any HTTPS static host (Netlify drop works) and open it in landscape.
Do not double-click index.html: music needs a web server.
TXT
out="$PWD/releases/$2.zip"; rm -f "$out"; (cd "$t" && zip -qr "$out" "$2"); rm -rf "$t"; ls -lh "$out"
