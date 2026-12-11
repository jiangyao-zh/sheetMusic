#!/usr/bin/env bash
# 将 uni-app 构建产物中的静态资源补齐，避免打包漏拷 static
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

CANDIDATES=(
  "$ROOT/unpackage/dist/build/app-plus"
  "$ROOT/unpackage/dist/build/app"
  "$ROOT/dist/build/app-plus"
  "$ROOT/dist/build/app"
)

SRC=""
for d in "${CANDIDATES[@]}"; do
  if [[ -d "$d" ]]; then
    SRC="$d"
    break
  fi
done

"$ROOT/scripts/ensure-static-assets.sh"

if [[ -z "$SRC" ]]; then
  echo "未找到 uni-app 构建产物。"
  echo "请先用 HBuilderX「发行 → 原生 App-本地打包」或 CLI 构建 App，"
  echo "产物目录之一应为: unpackage/dist/build/app-plus"
  exit 1
fi

mkdir -p "$SRC/static/gif"
cp -a "$ROOT/static/gif/." "$SRC/static/gif/"
cp -a "$ROOT/static/freesound.mp3" "$SRC/static/freesound.mp3"

echo "已同步静态资源 → $SRC/static"
ls -la "$SRC/static/gif"
