#!/usr/bin/env bash
# Called only from smoke.sh on its fresh, disposable emulator.
set -euo pipefail
umask 077
work="$(mktemp -d "${RUNNER_TEMP:?}/chisel-session.XXXXXXXX")"
folder=apps/apk/test/session
database=""
api=""
proxy=""
cleanup() {
    if [[ -n "$proxy" ]]; then kill "$proxy" 2>/dev/null || true; fi
    if [[ -n "$api" ]]; then kill "$api" 2>/dev/null || true; fi
    if [[ -n "$database" ]]; then docker rm -f -v "$database" >/dev/null; fi
    rm -rf "$work"
}
trap cleanup EXIT

bash "$folder/build.sh" "$work"
adb install "$work/session.apk"

# Isolate migrations and accounts from the developer's environment and all other CI jobs.
database="$(docker run --rm --detach -p 127.0.0.1::5432 \
    -e POSTGRES_DB=chisel -e POSTGRES_PASSWORD=postgres \
    postgres:18.6@sha256:e3d24f6906d0760bf4da0dae872415391ededefad23fd471c47dc53b0ddf3c42)"
port="$(docker port "$database" 5432/tcp)"
for attempt in {1..60}; do
    if docker exec "$database" pg_isready -h 127.0.0.1 -U postgres -d chisel >/dev/null; then break; fi
    sleep 1
done
server="${CARGO_TARGET_DIR:-target}/debug/server"
setup="$(openssl rand -hex 32)"
env -i ENVIRONMENT=local HOST=127.0.0.1 PORT=39185 \
    DB_HOST=127.0.0.1 DB_PORT="${port##*:}" DB_NAME=chisel DB_USER=postgres DB_PASSWORD=postgres \
    AUTH_PUBLIC_URL=https://10.0.2.2:8443 CORS_ALLOWED_ORIGINS=https://appassets.androidplatform.net \
    AUTH_REGISTRATION=open AUTH_SETUP_TOKEN="$setup" AUTH_OPAQUE_SETUP="$("$server" generate-auth-setup)" \
    AUTH_ENCRYPTION_KEY="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')" \
    "$server" >/dev/null 2>&1 &
api=$!
curl -fs --retry 30 --retry-connrefused --retry-delay 1 http://127.0.0.1:39185/health/ready >/dev/null
kill -0 "$api"

first="$(openssl rand -hex 24)"
second="$(openssl rand -hex 24)"
FIRST="$first" SECOND="$second" AUTH_SETUP_TOKEN="$setup" node "$folder/fixture.mjs" "$work" &
proxy=$!
for attempt in {1..60}; do
    kill -0 "$proxy"
    if [[ -f "$work/ready" ]]; then break; fi
    sleep 1
done
test -f "$work/ready"

# Accept only fixed instrumentation messages, even if the activity crashes.
result="$(timeout 300 adb shell am instrument -w -r -e first "$first" -e second "$second" \
    app.host39.chisel.sessiontest/.SessionTest)"
if ! grep -Fxq 'INSTRUMENTATION_RESULT: chisel=passed' <<<"$result"; then
    grep -E '^INSTRUMENTATION_RESULT: chisel=failed at [a-z ]+$' <<<"$result" || true
    if [[ -s "$work/checked" ]]; then echo "The emulator revalidated a session."; fi
    echo "The WebView reload check failed." >&2
    exit 1
fi
# Both restores revalidate the session without asking for the data key again.
test ! -f "$work/opened"
test "$(cat "$work/checked")" = 2
echo 'Both Android accounts reopened their own homes and stayed signed out after logout.'
