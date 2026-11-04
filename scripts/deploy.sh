#!/bin/sh
# テスト→ビルド→dist/index.html を gh-pages ブランチへ push（GitHub Pages が配信）
set -e
cd "$(dirname "$0")/.."
npm test
npm run build
tmp=$(mktemp -d)
git worktree add -q --detach "$tmp"
cp dist/index.html "$tmp/index.html"
touch "$tmp/.nojekyll"
(
  cd "$tmp"
  git checkout -q --orphan gh-pages
  git rm -q -r --cached . >/dev/null 2>&1 || true
  git add index.html .nojekyll
  git -c core.hooksPath=/dev/null commit -q -m "deploy $(date '+%Y-%m-%d %H:%M')"
  git push -q -f origin gh-pages
)
git worktree remove -f "$tmp"
echo "deployed: https://tapielly.github.io/interview-coding-editor/"
