#!/usr/bin/env bash
# Assembles freebuff-sites-build/ (manifest + worker + assets) from the repo.
# Run from anywhere: bash server/build.sh
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="$root/freebuff-sites-build"

rm -rf "$out/assets"
mkdir -p "$out/assets"

cp "$root/index.html" "$root/app.js" "$root/styles.css" "$out/assets/"
cp "$root/server/gate.html" "$out/assets/gate.html"
cp -R "$root/assets/." "$out/assets/assets/"
cp "$root/server/worker.js" "$out/worker.js"

cat > "$out/manifest.json" <<'JSON'
{
  "entrypoint": "worker.js",
  "compatibilityDate": "2026-10-01",
  "compatibilityFlags": [],
  "modules": [
    {
      "name": "worker.js",
      "type": "esm",
      "path": "worker.js"
    }
  ],
  "assetsDirectory": "assets",
  "spa": false
}
JSON

echo "built $out"
find "$out/assets" -type f | wc -l
