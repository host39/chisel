# Environment Variables

`make setup` creates missing environment files from the samples. For the API it also uses OpenSSL and the server's OPAQUE generator to create a private setup token, an encryption key and a persistent OPAQUE setup. Keep the resulting file private. Running setup again leaves the file and its secrets untouched.

| App | Sample | Target |
| --- | --- | --- |
| API | `apps/api/.env.sample` | `apps/api/.env.local` |
| Web | `apps/web/.env.example` | `apps/web/.env.local` |

Rust binaries read their settings from the process environment. The API also reads an optional AI configuration file. `scripts/with-env.sh <file> <command>` loads a file first (variables already set in the shell win), which is how `make dev`, `make migrate`, `make seed`, and the [Postgres tests](../CLAUDE.md#local-checks) use `apps/api/.env.local`.

Invalid or missing variables stop the process with a dotted key and every offending name, for example `api.config.env.invalid ENVIRONMENT, PORT`.

## API (`apps/api/.env.local`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `ENVIRONMENT` | Yes | none | `local`, `development`, `staging`, or `production` |
| `HOST` | No | `127.0.0.1` | Bind address (`0.0.0.0` in containers) |
| `PORT` | No | `3000` | HTTP port |
| `LOG_LEVEL` | No | `info` | `debug`, `info`, `warn`, or `error` |
| `CHISEL_AI_CONFIG` | No | unset | Path to the private [AI connections file](#ai-connections) on the server |
| `CORS_ALLOWED_ORIGINS` | No | none | Comma-separated origins browsers may call from, each exactly as the browser sends it: scheme, host, and a port unless it is the default (`https://app.example.com`, `tauri://localhost`). No wildcards, paths, trailing slashes, or default ports (`:443` for `https`); an entry in another form stops the server at startup. `http://localhost` and `http://127.0.0.1` on any port are always allowed in `local` |
| `AUTO_MIGRATE` | No | `true` | Apply pending migrations before listening. `false` requires [manually applied migrations](./deployment-container.md#migrations) and only verifies their history |
| `DB_HOST` | Yes | none | Postgres host |
| `DB_PORT` | Yes | none | Postgres port |
| `DB_NAME` | Yes | none | Postgres database name |
| `DB_USER` | Yes | none | Postgres username |
| `DB_PASSWORD` | Yes | none | Postgres password (inject from your secret store outside `local`) |
| `DB_SSL` | No | off for `local`, on elsewhere | `true` or `false`; overrides the default |
| `DB_SSL_ROOT_CERT` | No | bundled Mozilla roots | PEM file with the CA that signed the server certificate (for example a cloud provider bundle) |
| `DB_READONLY_USER` | No | `<DB_NAME>_readonly` | Optional [reporting login](#reporting-login) override for manual migrations. Requires `DB_READONLY_PASSWORD` |
| `DB_READONLY_PASSWORD` | No | none | Enables reporting grants and removes public connection access on this database. Omit both settings to skip |

With SSL on, connections use `verify-full`: the certificate must chain to a trusted root and match `DB_HOST`.

## AI Connections

Leave `CHISEL_AI_CONFIG` unset or supply a file containing `{}` to disable AI. Each role is optional. To enable one, set `CHISEL_AI_CONFIG` to a JSON file such as `/etc/chisel/ai.json` in the server's environment. Keep the file outside the repository and data backups. In Docker, mount it read-only at that path and allow the server user to read it. Restart the API after changing the file or its credentials.

Replace the example host, display name and model IDs with those for your service. Supply the actual key through the server environment using a secret manager.

```json
{
  "chat": {
    "provider": "Example AI",
    "model": "design-assistant",
    "endpoint": "https://ai.example.com/v1/chat/completions",
    "protocol": "openai-chat",
    "apiKeyEnv": "CHISEL_CHAT_KEY"
  },
  "vision": {
    "provider": "Example AI",
    "model": "plan-reader",
    "endpoint": "https://ai.example.com/v1/messages",
    "protocol": "anthropic-messages",
    "apiKeyEnv": "CHISEL_VISION_KEY"
  },
  "image": {
    "provider": "Example AI",
    "model": "room-editor",
    "endpoint": "https://ai.example.com/v1/images/edits",
    "protocol": "openai-images",
    "apiKeyEnv": "CHISEL_IMAGE_KEY"
  }
}
```

| Role | Supported protocols | Intended use |
| --- | --- | --- |
| `chat` | `openai-chat`, `anthropic-messages` | Conversation and editing tools |
| `vision` | `openai-chat`, `anthropic-messages` | Floor plans and reference photos |
| `image` | `openai-images`, `openai-chat` | Image editing or chat responses with image output |

The file must fit within 64 KiB. Use only the fields above. Keep each provider name and model ID within 200 bytes.

Use a complete HTTPS request URL for `endpoint` without credentials, a query string or a fragment. HTTP is allowed only on loopback. In a container, loopback refers to the container itself. Set `apiKeyEnv` to the **name** of a server environment variable, or omit it for a service that accepts requests without a key. Keep secrets out of the JSON, URLs, public names, client builds, logs and backups.

An unreadable file, invalid configuration or missing referenced key prevents startup. Check the file mount, the protocol for each role and the named variables in the server process. Restart after correcting the problem.

Each chat or vision call can take up to 60 seconds. The API allows 90 seconds to read or correct a plan and 150 seconds for an edit that can include both reference identification and a design proposal. Each image call can take 120 seconds within a 150-second API deadline. Allow these [timeouts at the reverse proxy](./deployment-container.md#build-and-run). The API requests up to 8,192 output tokens using `max_completion_tokens` for OpenAI Chat and `max_tokens` for Anthropic Messages, including any thinking budget. Choose a compatible endpoint and model.

### Verify the Configuration

Use the protected `GET /ai/capabilities` route to see which roles the server has configured. Use the same signed-in session as the rest of the app, including in local development. With only the example vision role enabled, the response is

```json
{
  "data": {
    "chat": null,
    "vision": { "provider": "Example AI", "model": "plan-reader" },
    "image": null
  }
}
```

The provider display name and model ID are public to clients with access. Use accurate names so people know who receives their data before uploading a plan or photo. A null role hides the corresponding actions. This endpoint reports configuration only.

### Room Photos

Select a room, choose **Take A Photo Here** and pick a direction. The plain picture uses a fixed camera and needs no AI service. **Make AI Photo** appears when the image role is configured. The text beside it names the recipient and shows the maximum request count before anything is sent. Each missing earlier option may need a separate paid request to establish a consistent comparison. Leaving the page stops subsequent requests. A provider may still finish or charge for an in-flight call.

The first request sends a plain render. Later requests send the previous AI photo, the new render, a change mask, the edited object's type, side and color, and its selected reference crop when applicable. Crops may contain sensitive details. The device selects the reference from the unlocked account. The server validates the crop bounds. A missing reference prevents generation. Unchanged views reuse the prior photograph. Project notes and floor plans are excluded from image requests.

| Protocol | Endpoint and response |
| --- | --- |
| `openai-images` | Use an image edits endpoint supporting multipart PNG input, multiple images and an alpha mask. It must return a 1024 × 1024 image in `data[0].b64_json`. The server centers the 960 × 720 frame with black margins and removes them after editing. |
| `openai-chat` | Use an image-capable chat completions endpoint supporting image and text modalities. Return a 4∶3 PNG or JPEG as an inline data URL in the first message's images or content array. For edits, white marks the editable area of the last image. |

The image provider has 120 seconds to respond within the server’s 150-second photo request deadline. Responses are limited to 16 MiB. Remote image URLs are never fetched. The server rejects malformed images, unsuitable dimensions and obvious shifts against the plain guide. This edge check is heuristic. It can miss small changes or reject a plausible picture. A failed check leaves the plain render available. Accepted variations blend inward along the mask edge and preserve all outside pixels. Seams, reflections, small details and colors may be inaccurate.

The device encrypts each saved PNG and seals its provider, requested model and reported model when available before saving them in PostgreSQL. **Show Saved Photo** retrieves it without a model call, including after a provider change. Removing a reference alone keeps existing generated views. Deleting a project removes its views. Backup retention still applies.

## Migrate and Seed Binaries

Startup applies the RSAuth schema before Chisel migrations. With `AUTO_MIGRATE=false`, startup checks both migration histories without changing either schema. Resolve missing migrations with `server migrate`. Investigate changed checksums or a newer schema before starting an older binary.

The local `migrate` binary and `server migrate` apply migrations even when `AUTO_MIGRATE=false`. Only these manual commands read the optional `DB_READONLY_*` settings. Avoid passing those credentials to the running API.

The manual commands and `seed` use the database connection settings above. Only `seed` reads `SEED_*` variables.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `ENVIRONMENT` | Yes | none | `seed` refuses to run in `production` |
| `LOG_LEVEL` | No | `info` | Log level |
| `SEED_DIR` | No | `packages/database/seed` | Root folder that holds seed folders |
| `SEED_SKIP_IF_POPULATED` | No | none | `1` enables `SEED_SKIP_QUERY` |
| `SEED_SKIP_QUERY` | No | none | SQL returning one boolean; `true` skips seed |

## Authentication

Chisel uses [RSAuth](./adr/005-authentication-with-rsauth.md) for password sign-in and bearer sessions. Every environment requires sign-in. On a fresh local installation, open `apps/api/.env.local` privately and enter its `AUTH_SETUP_TOKEN` in the web app to register the first owner. The setup command never prints the token.

**Pre-1.0 upgrade.** The encrypted-only baseline requires a fresh PostgreSQL database. There is no in-place conversion or automatic removal of old data. Keep the previous database, compatible application version and matching secrets separately if you need continued access. Old databases and backups may contain readable content. For a new installation, move the previous environment file to secure backup storage, configure an empty database, and remove retired `AUTH_DISABLED` and `AUTH_VAULT` settings from your environment. Do not reuse a fresh setup with an existing account database.

### Enable Password Sign-In

1. For a deployment, run `server generate-auth-setup` once in a private environment, directing stdout into your secret manager. The command uses RSAuth's OPAQUE setup generator. For a source checkout, use `cargo run --quiet -p chisel-api --bin server -- generate-auth-setup`.
2. Inject that value as `AUTH_OPAQUE_SETUP`, set `AUTH_PUBLIC_URL` to the address clients send API requests to, set `AUTH_ENCRYPTION_KEY` to the output of `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`, and supply a separate, random `AUTH_SETUP_TOKEN` through the server environment. Protect these secrets from logs and source control. Keep the same OPAQUE setup on all instances and across restarts. Store a recovery copy separately from database backups. Replacing it without [RSAuth's rotation procedure](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/integration.md#rotate-the-setup) can lock people out.
3. Start the server behind HTTPS and check `GET /auth/setup`. When `needsSetup` is true, use an RSAuth-compatible client and the setup token to register the first administrator through `/auth/opaque/register/start` and `/auth/opaque/register/finish`. The client performs the password exchange locally. Only the protocol messages go to the server. Each finish carries a proof made for `AUTH_PUBLIC_URL`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `AUTH_METHODS` | `password` | Password sign-in is the method included in this build |
| `AUTH_PUBLIC_URL` | Required | The one origin that every client sends API requests to, such as `https://api.example.com`, without a path. When the web app and the API share an origin, it is the address people open. `http://` works for loopback addresses only. Every sign-in is made for this address, so nobody can sign in at another one, `http://127.0.0.1:3000` instead of `http://localhost:3000` included |
| `AUTH_OPAQUE_SETUP` | Required | Persistent server setup for password sign-in |
| `AUTH_ENCRYPTION_KEY` | Required | 32 random bytes as base64url. Protects display names and server-held vault key copies. Losing it can lose access to entire accounts. Keep a copy apart from database backups |
| `AUTH_ENCRYPTION_KEY_PREVIOUS` | During replacement | Previous 32-byte base64url key. All writers must use the new key for writes. Keep both keys configured until [server resealing](./deployment-container.md#replace-the-server-encryption-key) finishes for every database and application using the old key |
| `AUTH_SETUP_TOKEN` | Required | First administrator registration, at least 16 characters without whitespace. Chisel requires an explicit value to avoid logging a generated secret |
| `AUTH_REGISTRATION` | `off` | Subsequent sign-ups can be disabled, `pending` for administrator approval, or `open` |
| `AUTH_LOCKOUT_MAX_MINUTES` | `60` | The longest lock after wrong passwords. A browser that signed in before has a lock of its own |
| `AUTH_TRUSTED_PROXIES` | Empty | Comma-separated IP addresses or CIDRs of [trusted reverse proxies](./deployment-container.md#client-addresses). Without this, sign-ins behind a proxy share one address limit |

The server refuses to start with an `AUTH_*` variable that it does not use, such as a setting of another sign-in method, and names it.

Sign in through the provider's `/auth/opaque/login/start` and `/auth/opaque/login/finish` routes. Send the session token in `Authorization: Bearer <token>` for protected requests. `POST /auth/logout` revokes the current session. RSAuth checks the session and account on each request. See the [provider reference](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/reference.md) for session lifetimes, account administration and access limits.

Chisel serves `/`, `/health` and `/health/ready` publicly. With the docs feature in `local`, `/doc` and `/ui` are also public ([OpenAPI](./openapi.md)). RSAuth manages its own public setup and sign-in endpoints and protects its account and administrator routes.

## Web (`apps/web/.env.local`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PUBLIC_API_URL` | No | `/api` in production, `http://localhost:3000` in development | Base URL for API requests from the browser (inlined at build time) |

### First Sign-In

Open Chisel and use the server setup token to create the first owner. Choose a username and a password of at least 12 characters. The password stays on the client during registration and login. The web client can [resume an active sign-in](./adr/012-end-to-end-encryption.md) after a reload in the same tab. If tab storage is unavailable, sign in again after reloading. Sign Out asks the server to revoke the session. Use HTTPS for the web app and its API outside local development.

### End-to-End Encryption

The client encrypts every home, option, photo and saved view before upload. The database keeps ciphertext alongside identifiers, record types, versions, timestamps and key IDs. A vault reset deletes that vault’s records. Deleting the account also deletes them.

- By default a server slot lets RSAuth open the account for a new sign-in or an authorized job such as a connected assistant. The database alone cannot open the records.
- In device-only mode the server cannot open the current vault for those jobs. A person who loses all independent unlock and recovery methods cannot recover that data through an administrator. A switch cannot erase content already seen by a server or retained in backups.
- AI features send the requested photo or layout and relevant notes in readable form to the API and configured provider. These handlers keep no database copy. Disable request and response body logging at the proxy and review the provider's retention policy.
- Serve the web app over HTTPS and allow WebAssembly in a Content-Security-Policy with `script-src 'self' 'wasm-unsafe-eval'`.

### Private Images

Images are stored as encrypted files. Local processing may retain embedded metadata, including locations. Remove sensitive metadata and visible identifiers before importing. Uploading alone sends nothing to an AI provider. For an explicit AI request the server normalizes JPEG and PNG inputs in memory before forwarding them.

Budget database and backup space for these images. Removing a home deletes its images in the same transaction. Existing backups retain their own copies until the backup retention period ends.

### CI Downloads

Open a successful **Code quality** run in GitHub Actions. Jobs retain their build outputs for 14 days. Choose a run that built the component you need, or run the workflow manually to build both components from one commit.

- Extract **chisel-web** and serve the directory containing `index.html` at the site root. The default bundle uses `/api` on the same origin. Forward that prefix to the API and strip `/api` before passing each request upstream. To host the API on a separate origin, set `PUBLIC_API_URL` when you build the web client and allow the web origin in `CORS_ALLOWED_ORIGINS`.
- Unzip **chisel-linux-x86_64** and unpack its tarball to preserve executable permissions. Run `./server migrate` with the database environment configured, then `./server`. These binaries target the Linux runner environment.

These downloads contain no server configuration, passwords or database contents. The workflow does not publish releases or deploy applications.

## Reporting Login

Omit both reporting settings to leave roles and connection permissions unchanged. To enable the reporting login for a manual migration, set `DB_READONLY_PASSWORD` to a unique secret. With `DB_NAME=chisel`, the default login is `chisel_readonly`. To override it, set `DB_READONLY_USER` to an unused name dedicated to this database. Names are case-sensitive. For this operation, use database and login names of up to 63 ASCII letters, digits or underscores, starting with a letter or underscore. Avoid the reserved names `public`, `none`, the `pg_` prefix and the migration login. The default suffix needs nine bytes. For a database name longer than 54 bytes, choose a shorter explicit login.

**Before the first run**, check which accounts rely on `PUBLIC` for `CONNECT`. Grant each separate runtime, maintenance or monitoring login explicit access first. For example, a database owner can run `GRANT CONNECT ON DATABASE chisel TO chisel_api` for an existing API account. The migration keeps named grants, explicitly grants the migration and reporting logins access, then revokes `CONNECT` from `PUBLIC` on the configured database. Existing sessions stay connected. Verify with a new connection. Run the command with an account that can administer the database, roles and registered objects. PostgreSQL may separately warn that a database owner lacks permission to revoke access to `pg_sleep` or `pg_terminate_backend`. Ask the cluster administrator to review those function grants.

Cross-database isolation requires every application database in the cluster to restrict connections to named roles. Apply that policy separately on each database. PostgreSQL generally lets everyone connect to a new database through `PUBLIC`. Chisel does not change other databases. Review their connection policies separately, including the maintenance database.

A database-specific role comment identifies the login Chisel created. Keep it intact. If migration reports `database.readonly.unsafe-role`, inspect existing privileges and choose a fresh login. The command refuses to adopt unrelated logins or rotate a role with ownership, elevated attributes, unsafe memberships or privileges in another database. The grants and password change share a transaction. Schema migrations may already have completed if this step fails.
