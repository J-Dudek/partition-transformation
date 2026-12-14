#!/usr/bin/env bash
# Regénère les guides PDF du musicien et de l'administrateur dans docs/guides/out.
# Usage : docs/guides/generer.sh [filtre]
#   filtre : ne refait que les captures dont le nom le contient (a06, m1…) ; les autres sont gardées.
set -euo pipefail

GUIDES="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$GUIDES/../.." && pwd)"
DATA="$GUIDES/data"
PORT="${PORT:-4300}"
export APP="http://127.0.0.1:$PORT"

# python du worker : music21, Verovio, cairosvg et le pipeline de gravure
worker_python() { uv run --project "$ROOT/worker" --quiet python "$@"; }

cd "$GUIDES"
[ -d node_modules ] || npm ci --no-audit --no-fund
[ -d "$ROOT/web/node_modules" ] || (cd "$ROOT/web" && npm ci --no-audit --no-fund)

echo "1. Partition de démonstration (domaine public), gravée par le worker"
worker_python make_score.py "$DATA"
worker_python make_original.py "$DATA"
node measures.cjs "$DATA"
pdftoppm -r 160 -png "$DATA/original-portrait.pdf" "$DATA/a5-portrait-hd"
pdftoppm -r 160 -png "$DATA/original-landscape.pdf" "$DATA/a5-landscape-hd"

echo "2. Captures de l'interface, sur une maquette de l'API (mock.cjs)"
(cd "$ROOT/web" && exec ./node_modules/.bin/ng serve --port "$PORT" --host 127.0.0.1 >"$GUIDES/serve.log" 2>&1) &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null || true' EXIT
until curl -sf "$APP" >/dev/null; do
  kill -0 "$SERVER" 2>/dev/null || { cat "$GUIDES/serve.log"; exit 1; }
  sleep 2
done
mkdir -p shots
node shots.cjs "${1:-}"

echo "3. Mise en page, impression et assemblage"
node build.cjs
worker_python merge.py out
