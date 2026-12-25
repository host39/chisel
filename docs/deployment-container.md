# Container Deployment

The [API image](../apps/api/Dockerfile) runs a static Rust server as UID and GID `10001`. The `scratch` image contains only `/server` and a CA bundle. It needs PostgreSQL and an external reverse proxy for HTTPS. Serve the web bundle separately.

## Build and Run

Build from the repository root after reviewing the embedded SQL in `packages/database/migrations/`.

```bash
docker build -f apps/api/Dockerfile -t chisel-api .
```

Create the PostgreSQL database first. Store the [API environment](./env.md) outside the repository, for example in a protected `/etc/chisel/api.env` file. Set `ENVIRONMENT=production`, keep authentication enabled, set [`AUTH_PUBLIC_URL`](./env.md#enable-password-sign-in) to the HTTPS address of the proxy and supply `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`. Use a hostname reachable from the container. PostgreSQL TLS verification defaults to on in production. For a private CA, mount its certificate read-only and set `DB_SSL_ROOT_CERT` to the path inside the container.

For a reverse proxy running on the host, publish the HTTP port on loopback.

```bash
docker run -d --name chisel-api --read-only \
  --env-file /etc/chisel/api.env \
  -p 127.0.0.1:3000:3000 chisel-api
curl --fail http://127.0.0.1:3000/health/ready
```

Run the probe once the server logs `api.server.listening`. Terminate TLS at the proxy and forward requests to `http://127.0.0.1:3000`. For a proxy in Docker, use a shared private network and forward to `http://chisel-api:3000` without publishing the port. Keep the API off the public network.

The server closes a connection that has not sent its request headers within 10 seconds, holds at most 1,024 connections at once (more wait to be accepted), and answers `408` with `REQUEST_TIMEOUT` when a request, including reading its body, takes longer than 30 seconds (`Limits` in `apps/api/src/helpers/serve.rs`, `REQUEST_TIMEOUT` in `packages/middleware/src/deadline.rs`). Change those values for long uploads or busy servers; the proxy's own timeouts should not be shorter.

## Migrations

By default (`AUTO_MIGRATE=true`), startup applies pending [migrations](./adr/002-database-migrations-and-seed.md) under a PostgreSQL advisory lock before binding the HTTP port. The database account needs schema migration privileges. Back up persistent data before upgrading. Startup never seeds data or changes roles.

To use an API account without schema privileges, run a one-off command with separate migration credentials before starting each release.

```bash
docker run --rm --read-only --env-file /etc/chisel/migrate.env chisel-api migrate
```

This invokes `/server migrate` and exits. Supply the same database and environment settings as the API with a user allowed to apply SQL. For a [reporting login](./env.md#reporting-login), supply `DB_READONLY_PASSWORD` only to this command. Grant a separate API login explicit `CONNECT` first because enabling reporting revokes public connection access on the configured database.

Set `AUTO_MIGRATE=false` in the API environment and grant the runtime user `SELECT` on `_sqlx_migrations` alongside its application permissions. This mode requires an exact match between successful migration records and the embedded versions and checksums. Even an empty starter needs the history table created by the manual command. Missing history, a mismatch or a database failure stops startup before the server listens.

## Health Checks

Probe the server from the host or proxy. The runtime image has no shell or HTTP client.

| Probe | Path |
| --- | --- |
| Liveness | `GET /health` |
| Readiness | `GET /health/ready` returns `503` if PostgreSQL becomes unreachable after startup |

On `SIGTERM` the server stops accepting connections, gives in-flight requests 8 seconds to finish, drops the rest and closes the pool. `docker stop` kills a container after 10 seconds, so raise its `--time` together with `Limits::shutdown` in `apps/api/src/helpers/serve.rs`.

## Web App

```bash
pnpm install --frozen-lockfile
make tools wasm
PUBLIC_API_URL=https://api.example.com pnpm --filter @chisel/web build
```

With no `PUBLIC_API_URL`, serve the web bundle and the API from the same HTTPS origin. Forward `/api/*` to the API and remove the `/api` prefix. For example, `/api/auth/setup` must reach the server as `/auth/setup`. Handle the API prefix before your static site fallback. The [Android app](android.md#connect-to-your-server) takes an API origin and sends requests at its root. If you also use Android or a [connected assistant](product/assistant.md), give the API an HTTPS hostname of its own and build the web app with that `PUBLIC_API_URL`. All clients have to use the one address in `AUTH_PUBLIC_URL`, or they cannot sign in.

`make tools` installs the WebAssembly target and `wasm-bindgen` for the encryption code. Serve `apps/web/dist` from a static host with a fallback to `index.html` for client-side routes. [pwa.md](pwa.md#serving-it) has the headers that the installed web app needs. Add the web origin (`https://app.example.com`) to the API's `CORS_ALLOWED_ORIGINS`.
