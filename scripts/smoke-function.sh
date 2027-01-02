#!/usr/bin/env bash
# =====================================================================
# FLOVA | Test a server function on production before anyone uses it
#
#   scripts/smoke-function.sh <function>            deploy <function>-smoke from this checkout
#   scripts/smoke-function.sh <function> --delete   remove <function>-smoke when the test is done
#   add --dry-run to see what would happen, --yes to skip the typed confirmation
#
# <function>-smoke runs beside the live function with the same secrets, database and limits, but the app
# never calls it. Point only your own phone at it (flova-phone-debug skill: smoke-redirect.js), test,
# then deploy the real function and delete the smoke copy.
# Helps reliability (a staging step for edge functions); costs one extra deploy per change.
# =====================================================================
set -euo pipefail

PROJECT_REF="msjzkylvafuwlkkujxpv"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FUNCTIONS="$ROOT/backend/supabase/functions"

fn="${1:-}"; shift || true
delete=0; dry=0; yes=0
for a in "$@"; do
  case "$a" in
    --delete) delete=1 ;;
    --dry-run) dry=1 ;;
    --yes) yes=1 ;;
    *) echo "Unknown option: $a" >&2; exit 2 ;;
  esac
done

if [[ -z "$fn" || "$fn" == -* ]]; then
  echo "Usage: scripts/smoke-function.sh <function> [--delete] [--dry-run] [--yes]" >&2; exit 2
fi
if [[ "$fn" == _* || "$fn" == *-smoke || ! -f "$FUNCTIONS/$fn/index.ts" ]]; then
  echo "No server function named '$fn' in backend/supabase/functions." >&2; exit 2
fi
smoke="$fn-smoke"

confirm() {
  [[ $yes -eq 1 || $dry -eq 1 ]] && return 0
  read -r -p "$1 Type '$smoke' to go ahead: " typed
  [[ "$typed" == "$smoke" ]] || { echo "Stopped. Nothing changed."; exit 1; }
}

if [[ $delete -eq 1 ]]; then
  echo "Remove the test function $smoke from production ($PROJECT_REF). The live $fn is not touched."
  confirm "Remove it?"
  [[ $dry -eq 1 ]] && { echo "[dry run] npx supabase functions delete $smoke"; exit 0; }
  npx supabase functions delete "$smoke" --project-ref "$PROJECT_REF" --workdir "$ROOT/backend" --yes
  exit 0
fi

# Deploy from a throwaway copy of the functions folder, so the repository never holds a *-smoke folder.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/supabase/functions"
cp -r "$FUNCTIONS/$fn" "$work/supabase/functions/$smoke"
[[ -d "$FUNCTIONS/_shared" ]] && cp -r "$FUNCTIONS/_shared" "$work/supabase/functions/_shared"
for f in deno.d.ts tsconfig.json; do [[ -f "$FUNCTIONS/$f" ]] && cp "$FUNCTIONS/$f" "$work/supabase/functions/$f"; done

changes="$(git -C "$ROOT" status --short -- "backend/supabase/functions/$fn" "backend/supabase/functions/_shared")"
echo "Deploy $smoke to production ($PROJECT_REF) from this checkout ($(git -C "$ROOT" rev-parse --short HEAD))."
[[ -n "$changes" ]] && echo "Includes changes not yet committed:" && echo "$changes"
echo "Users keep the live $fn; only a phone pointed at $smoke uses this copy."
confirm "Deploy it?"
if [[ $dry -eq 1 ]]; then
  echo "[dry run] would deploy these files:"; (cd "$work/supabase/functions" && find . -type f | sort)
  exit 0
fi
npx supabase functions deploy "$smoke" --project-ref "$PROJECT_REF" --use-api --workdir "$work" --yes
echo "Deployed $smoke. When the test is done: scripts/smoke-function.sh $fn --delete"
