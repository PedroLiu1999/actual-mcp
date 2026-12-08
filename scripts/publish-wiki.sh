#!/usr/bin/env bash
set -euo pipefail

WIKI_REPO_URL="${WIKI_REPO_URL:-https://github.com/PedroLiu1999/actual-mcp.wiki.git}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
WIKI_SRC="${REPO_ROOT}/wiki"

if [[ ! -d "${WIKI_SRC}" ]]; then
  echo "Error: wiki/ directory not found at ${WIKI_SRC}" >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

echo "Cloning GitHub Wiki repository (${WIKI_REPO_URL})..."
if ! git clone "${WIKI_REPO_URL}" "${TMP_DIR}/wiki" 2>/dev/null; then
  cat <<'EOF'

GitHub Wiki repository does not exist yet (or is not initialized).

To initialize it in 1 click:
  1. Open https://github.com/PedroLiu1999/actual-mcp/wiki in your browser.
  2. Click "Create the first page" and click "Save Page".
  3. Re-run this script: ./scripts/publish-wiki.sh

EOF
  exit 1
fi

cd "${TMP_DIR}/wiki"

# Sync markdown files from wiki/
find . -maxdepth 1 -name '*.md' -delete
cp "${WIKI_SRC}"/*.md ./

if git status --porcelain | grep -q .; then
  git add .
  git commit -m "docs: sync wiki pages from main repository"
  git push origin HEAD
  echo "Wiki published successfully!"
else
  echo "Wiki is already up to date. Nothing to commit."
fi
