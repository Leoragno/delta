#!/bin/sh
# Copia src/ nella radice con un numero di versione nuovo: è questo che fa scattare l'aggiornamento sui dispositivi.
set -e
cd "$(dirname "$0")"
V=$(TZ=Europe/Rome date +%Y.%m.%d-%H%M)
for f in index.html manifest.webmanifest; do cp src/$f $f; done
sed "s/__VERSION__/$V/g" src/shim.js > shim.js
sed "s/__VERSION__/$V/g" src/sw.js > sw.js
echo "$V" > version.txt
echo "Delta $V"
