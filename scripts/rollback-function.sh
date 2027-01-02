#!/usr/bin/env bash
# =====================================================================
# Flova | Put a server function back exactly as it was at a release or commit
#
#   scripts/rollback-function.sh <function> <git ref>     e.g. speak-tts v2.11.3   or   speak-tts 2c10b39
#   add --dry-run to see what would be deployed, --yes to skip the typed confirmation
#
# Deploys the function (and the shared helpers it imports) from that ref, not from this checkout, so
# unfinished work here is never shipped by a rollback. The database is not touched: migrations are
# rolled back only from verified snapshots (docs/PRODUCTION_ROLLBACK_PLAN.md).
# Helps reliability (one step back to the last good version); costs nothing until it is used.
# =====================================================================
set -euo pipefail

PROJECT_REF="msjzkylvafuwlkkujxpv"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="backend/supabase/functions"

fn="${1:-}"; ref="${2:-}"; shift 2 || true
dry=0; yes=0
for a in "$@"; do
  case "$a" in
    --dry-run) dry=1 ;;
    --yes) yes=1 ;;
    *) echo "Unknown option: $a" >&2; exit 2 ;;
  esac
done
if [[ -z "$fn" || -z "$ref" || "$fn" == -* || "$ref" == -* ]]; then
  echo "Usage: scripts/rollback-function.sh <function> <git ref> [--dry-run] [--yes]" >&2; exit 2
fi

# Release tags are made on GitHub: fetch them if this checkout does not have the ref yet.
if ! git -C "$ROOT" rev-parse -q --verify "$ref^{commit}" >/dev/null; then
  git -C "$ROOT" fetch --quiet --tags origin || true
fi
commit="$(git -C "$ROOT" rev-parse -q --verify "$ref^{commit}" || true)"
[[ -n "$commit" ]] || { echo "No release or commit named '$ref'." >&2; exit 2; }
git -C "$ROOT" cat-file -e "$commit:$SRC/$fn/index.ts" 2>/dev/null \
  || { echo "'$fn' did not exist at $ref." >&2; exit 2; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/supabase"
git -C "$ROOT" archive "$commit" "$SRC" | tar -x -C "$work/supabase" --strip-components=2 "$SRC"
# Only the function itself and what it may import; never another function.
for d in "$work/supabase/functions"/*/; do
  name="$(basename "$d")"
  [[ "$name" == "$fn" || "$name" == "_shared" ]] || rm -rf "$d"
done

echo "Roll back $fn on production ($PROJECT_REF) to $ref ($(git -C "$ROOT" log -1 --format='%h %ad %s' --date=short "$commit"))."
echo "Every user gets that version at once. The database is not changed."
if [[ $dry -eq 0 && $yes -eq 0 ]]; then
  read -r -p "Type '$fn' to go ahead: " typed
  [[ "$typed" == "$fn" ]] || { echo "Stopped. Nothing changed."; exit 1; }
fi
if [[ $dry -eq 1 ]]; then
  echo "[dry run] would deploy these files:"; (cd "$work/supabase/functions" && find . -type f | sort)
  exit 0
fi
npx supabase functions deploy "$fn" --project-ref "$PROJECT_REF" --use-api --workdir "$work" --yes
echo "Rolled back $fn to $ref. Check it on the phone (flova-phone-debug skill), then fix forward on dev."
