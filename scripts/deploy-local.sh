#!/bin/sh
# テスト→ビルド→ローカル版（index.html・server.py・起動ファイル・README）を配置先のフォルダへコピーする。
# 配置先は引数か、リポジトリ直下の .local-deploy-path（git 管理外）に1行で書く。data/ には触らない。
set -e
cd "$(dirname "$0")/.."
DEST="${1:-$(cat .local-deploy-path 2>/dev/null || true)}"
if [ -z "$DEST" ]; then echo "配置先を引数で渡すか .local-deploy-path に書いてください" >&2; exit 1; fi
npm test
npm run build
mkdir -p "$DEST/data"
cp dist/index.html "$DEST/index.html"
cp local/server.py local/README.md "local/起動.bat" "local/起動.command" "$DEST/"
chmod +x "$DEST/起動.command"
echo "deployed to: $DEST"
