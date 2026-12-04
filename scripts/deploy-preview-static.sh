#!/usr/bin/env bash
# Preview is a disposable static lab, not a production deployment.
set -Eeuo pipefail
cd /opt/bricklab-cloud
TARGET="${1:?expected preview commit}"
[[ "$TARGET" =~ ^[a-f0-9]{40}$ ]]
LAB=/var/www/bricklab-editor-lab
BASE=https://preview.bricklab-3d.ru
exec 9>/run/bricklab-preview-deploy.lock
flock -n 9 || { echo "Another preview deployment is running"; exit 1; }
git fetch --no-tags origin refs/heads/feature/preview-connectivity
test "$(git rev-parse FETCH_HEAD)" = "$TARGET"
test -L "$LAB/current"
OLD=$(readlink -f "$LAB/current")
case "$OLD" in "$LAB"/*) ;; *) echo "Unexpected preview root"; exit 1;; esac
test -d "$OLD"
RELEASE=$(mktemp -d "$LAB/release-${TARGET:0:7}-XXXXXX")
SWAP="$LAB/.switch-$(basename "$RELEASE")"
switched=0
cleanup() {
  local rc=$?
  trap - EXIT
  if (( rc != 0 )); then
    rm -f -- "$SWAP"
    if (( switched )); then
      ln -s "$OLD" "$SWAP"
      mv -Tf "$SWAP" "$LAB/current"
      echo "PREVIEW ROLLED BACK: $OLD"
    fi
    if [[ "$(readlink -f "$LAB/current")" != "$RELEASE" ]]; then rm -rf -- "$RELEASE"; fi
  fi
  exit "$rc"
}
trap cleanup EXIT
git archive "$TARGET" index.html src assets catalog vendor examples | tar -x -C "$RELEASE"
chmod -R a+rX "$RELEASE"
printf '%s\n' "$TARGET" > "$RELEASE/assets/preview-release.txt"
chmod 644 "$RELEASE/assets/preview-release.txt"
for path in index.html src/menu/menu.js src/editor/editor.js src/editor/assembly-lab.js src/editor/assembly-lab-ui.js src/mechanics/cad-solver.js; do
  test -s "$RELEASE/$path"
done
ln -s "$RELEASE" "$SWAP"
mv -Tf "$SWAP" "$LAB/current"
switched=1
for path in index.html src/menu/menu.js src/editor/editor.js src/editor/assembly-lab.js src/editor/assembly-lab-ui.js assets/preview-release.txt; do
  curl -fsS --max-time 30 "$BASE/$path?v=$TARGET" | cmp - "$RELEASE/$path"
done
echo "PREVIEW DEPLOYED: $TARGET"
echo "ROLLBACK: $OLD"
echo "Full application tests intentionally not required for this experimental preview."
