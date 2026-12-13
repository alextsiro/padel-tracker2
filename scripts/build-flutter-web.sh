#!/usr/bin/env bash
# Build Flutter web and sync into public/app for Next.js (/app rewrite).
# Usage: ./scripts/build-flutter-web.sh
#        npm run flutter:build
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FLUTTER_DIR="$ROOT/padel_tracker_flutter"
OUT_DIR="$ROOT/public/app"
BASE_HREF="/app/"

if ! command -v flutter >/dev/null 2>&1; then
  echo "error: flutter not found in PATH" >&2
  exit 1
fi

if [[ ! -d "$FLUTTER_DIR" ]]; then
  echo "error: Flutter project missing at $FLUTTER_DIR" >&2
  exit 1
fi

echo "==> flutter pub get"
cd "$FLUTTER_DIR"
flutter pub get

echo "==> flutter build web --release --base-href $BASE_HREF"
flutter build web --release --base-href "$BASE_HREF"

BUILD_WEB="$FLUTTER_DIR/build/web"
if [[ ! -f "$BUILD_WEB/index.html" ]]; then
  echo "error: build missing index.html at $BUILD_WEB" >&2
  exit 1
fi

echo "==> replace $OUT_DIR"
rm -rf "$OUT_DIR"
mkdir -p "$(dirname "$OUT_DIR")"
cp -R "$BUILD_WEB" "$OUT_DIR"

# Drop source maps from committed static output (smaller, no source leak)
find "$OUT_DIR" -name '*.map' -type f -delete 2>/dev/null || true

echo "==> done"
echo "    output: $OUT_DIR"
echo "    served at: /app/"
echo ""
echo "Commit public/app/ when ready so deploy picks up latest Flutter web."
