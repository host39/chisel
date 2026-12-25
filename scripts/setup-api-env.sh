#!/usr/bin/env bash
# First local startup and disposable CI runs. Never replace an existing server's secrets.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
dest=apps/api/.env.local
if [[ -f "$dest" ]]; then
  if grep -Eq '^(AUTH_DISABLED|AUTH_VAULT)=' "$dest"; then
    echo "Old authentication settings in $dest. Preserve your secrets and see docs/env.md before upgrading." >&2
    exit 1
  fi
  exit 0
fi

umask 077
directory="$(mktemp -d apps/api/.env.XXXXXXXX)"
temporary="$directory/.env.local"
trap 'rm -f "$temporary"; rmdir "$directory"' EXIT
if [[ -z "${SETUP_API_EXECUTABLE:-}" ]]; then
  cargo build --locked -q -p chisel-api --bin server
  SETUP_API_EXECUTABLE="${CARGO_TARGET_DIR:-target}/debug/server"
fi
setup="$("$SETUP_API_EXECUTABLE" generate-auth-setup)"
key="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"
token="$(openssl rand -hex 32)"
[[ -n "$setup" && -n "$key" && -n "$token" ]]
{
  cat apps/api/.env.sample
  printf '\nAUTH_OPAQUE_SETUP=%s\nAUTH_ENCRYPTION_KEY=%s\nAUTH_SETUP_TOKEN=%s\n' "$setup" "$key" "$token"
} > "$temporary"
ln "$temporary" "$dest"
echo "Local API configured. Use AUTH_SETUP_TOKEN in $dest to register the first owner."
