# Container Deployment

The [API image](../apps/api/Dockerfile) runs a static Rust server as UID and GID `10001`. The `scratch` image contains only `/server` and a CA bundle. It needs PostgreSQL and an external reverse proxy for HTTPS. Serve the web bundle separately.

## Build and Run

Build from the repository root after reviewing the embedded SQL in `packages/database/migrations/`.

```bash
docker build -f apps/api/Dockerfile -t chisel-api .
```

Create an empty PostgreSQL database first. Read the [pre-1.0 upgrade note](./env.md#authentication) before upgrading an earlier installation. Store the [API environment](./env.md) outside the repository, for example in a protected `/etc/chisel/api.env` file. Set `ENVIRONMENT=production`, supply the [required authentication secrets](./env.md#enable-password-sign-in), set [`AUTH_PUBLIC_URL`](./env.md#enable-password-sign-in) to the HTTPS address of the proxy and supply `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`. Use a hostname reachable from the container. PostgreSQL TLS verification defaults to on in production. For a private CA, mount its certificate read-only and set `DB_SSL_ROOT_CERT` to the path inside the container.

For a reverse proxy running on the host, publish the HTTP port on loopback.

```bash
docker run -d --name chisel-api --read-only \
  --env-file /etc/chisel/api.env \
  -p 127.0.0.1:3000:3000 chisel-api
curl --fail http://127.0.0.1:3000/health/ready
```

Run the probe once the server logs `api.server.listening`. Terminate TLS at the proxy and forward requests to `http://127.0.0.1:3000`. For a proxy in Docker, use a shared private network and forward to `http://chisel-api:3000` without publishing the port. Keep the API off the public network.

The server closes connections that take longer than 10 seconds to send request headers. It handles up to 1,024 concurrent connections. Ordinary requests have 30 seconds including the upload. Reading and correcting a plan have 90 seconds. Edits and photo generation have 150 seconds. Allow at least these intervals at the proxy. The API returns `408 REQUEST_TIMEOUT` when a request exceeds its deadline. See [server limits](../apps/api/src/helpers/serve.rs) and [request deadlines](../apps/api/src/helpers/request_deadline.rs).

## Client Addresses

Set `AUTH_TRUSTED_PROXIES` to the immediate proxy’s IP address **as seen by Chisel**. For example, use `AUTH_TRUSTED_PROXIES=192.0.2.10` if that is the proxy’s private source address on the API network. A host proxy connecting through a published Docker port may appear as the bridge gateway. Verify the address in your deployment. Restrict access so only the proxy can reach the API over that path. Never trust a shared client network.

At the public edge, **overwrite** `X-Forwarded-For` with the actual client address on every request. For a single Nginx proxy terminating HTTPS directly, put this directive in the location forwarding to Chisel.

```nginx
proxy_set_header X-Forwarded-For $remote_addr;
```

With multiple controlled proxies, list each trusted hop and preserve only the chain established by the edge. Restart the API after changing the environment. Without a trusted proxy address or a reliable client header, sign-in failures from multiple visitors count against the proxy’s single rate limit. Leave the setting empty for a direct connection without a proxy. Outside local development the API warns when the setting is empty.

## Migrations

By default (`AUTO_MIGRATE=true`), startup applies pending [migrations](./adr/002-database-migrations-and-seed.md) under a PostgreSQL advisory lock before binding the HTTP port. The database account needs schema migration privileges. Back up persistent data before upgrading. Startup never seeds data or changes roles.

To use an API account without schema privileges, run a one-off command with separate migration credentials before starting each release.

```bash
docker run --rm --read-only --env-file /etc/chisel/migrate.env chisel-api migrate
```

This invokes `/server migrate` and exits. Supply the same database and environment settings as the API with a user allowed to apply SQL. For a [reporting login](./env.md#reporting-login), supply `DB_READONLY_PASSWORD` only to this command. Grant a separate API login explicit `CONNECT` first because enabling reporting revokes public connection access on the configured database.

Set `AUTO_MIGRATE=false` in the API environment and grant the runtime user `SELECT` on `_sqlx_migrations` alongside its application permissions. This mode requires an exact match between successful migration records and the embedded versions and checksums. Even an empty starter needs the history table created by the manual command. Missing history, a mismatch or a database failure stops startup before the server listens.

## Replace the Server Encryption Key

[RSAuth](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/integration.md#replace-the-key) protects display names and the server’s copies of account keys with `AUTH_ENCRYPTION_KEY`. Replacing it leaves home records, device-only access, passwords and `AUTH_OPAQUE_SETUP` unchanged. Replacement cannot undo earlier disclosure.

1. Back up the database. Keep protected recovery copies of the keys separately for as long as any backup needs them. Confirm the target database, current schema and key pair before starting.
2. Stop writers that still use the old key. On every instance move its value to `AUTH_ENCRYPTION_KEY_PREVIOUS` and set `AUTH_ENCRYPTION_KEY` to a [fresh key](./env.md#enable-password-sign-in). Restart with this same pair everywhere. Never return to writing with the old key during the change.
3. Run `server reseal` once per database with the same pair and database settings. Use a protected environment file and a database login that can read and update RSAuth’s tables. Use the same network and TLS certificate mounts as the API. The command needs no HTTP listener and runs alongside the updated API.

   ```bash
   docker run --rm --read-only --env-file /etc/chisel/api.env chisel-api reseal
   ```

4. Each pass reports counts for `resealed`, `unreadable` and `remaining`. Busy rows get up to five passes. If the command exits unsuccessfully or any values remain, keep both keys. For unreadable values confirm the original keys and backups before proceeding. For busy rows wait for other writes to finish and run it again. The command skips values already under the new key.
5. Only after every application and database using the old key has succeeded with `remaining=0`, remove `AUTH_ENCRYPTION_KEY_PREVIOUS` from the running configuration and restart all instances. Verify a fresh sign-in and open a saved home on a server-enabled account.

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
