#!/usr/bin/env bash
# Builds the release zip: dist/netflix-pip-<version>.zip, holding only the
# files Chrome needs (no README, scripts or git files). The version comes
# from manifest.json.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json | head -1)
out="dist/netflix-pip-${version}.zip"

mkdir -p dist
rm -f "$out"
zip -r -q "$out" manifest.json background.js assets content options popup shared LICENSE \
  -x '*.DS_Store'
echo "Built $out"
