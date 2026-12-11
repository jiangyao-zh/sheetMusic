#!/usr/bin/env bash
# 确认详情页静态资源存在，供打包前检查
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

required=(
  "static/gif/xrk.png"
  "static/gif/jiepai.png"
  "static/freesound.mp3"
)

missing=0
for f in "${required[@]}"; do
  if [[ ! -f "$ROOT/$f" ]]; then
    echo "缺少静态资源: $f"
    missing=1
  else
    echo "✓ $f ($(wc -c < "$ROOT/$f") bytes)"
  fi
done

if [[ "$missing" -ne 0 ]]; then
  echo "请补齐上述静态资源后再打包。"
  exit 1
fi

echo "静态资源齐全，uni-app 打包时会随 static/ 一并打入。"
