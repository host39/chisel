# Environment Variables

`make setup` copies the samples when the targets are missing:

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
| `AUTH_DISABLED` | No | `true` for `local`, else `false` | `true` accepts every request (`NoopTokenVerifier`); `false` uses the configured `TokenVerifier`. Refused outside `local` |
| `CORS_ALLOWED_ORIGINS` | No | none | Comma-separated origins browsers may call from, each exactly as the browser sends it: scheme, host, and a port unless it is the default (`https://app.example.com`, `tauri://localhost`). No wildcards, paths, or trailing slashes; an entry in another form stops the server at startup. `http://localhost` and `http://127.0.0.1` on any port are always allowed in `local` |
| `AUTO_MIGRATE` | No | `true` | Apply pending migrations before listening. `false` requires [manually applied migrations](./deployment-container.md#migrations) and only verifies their history |
| `DB_HOST` | Yes | none | Postgres host |
| `DB_PORT` | Yes | none | Postgres port |
| `DB_NAME` | Yes | none | Postgres database name |
| `DB_USER` | Yes | none | Postgres username |
| `DB_PASSWORD` | Yes | none | Postgres password (inject from your secret store outside `local`) |
| `DB_SSL` | No | off for `local`, on elsewhere | `true` or `false`; overrides the default |
| `DB_SSL_ROOT_CERT` | No | bundled Mozilla roots | PEM file with the CA that signed the server certificate (for example a cloud provider bundle) |
| `DB_READONLY_USER` | No | none | Set to `readonly` for `make migrate` or `server migrate` to manage the role |
| `DB_READONLY_PASSWORD` | No | none | Set together with `DB_READONLY_USER`. Omit both to skip role management |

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

### Verify the Configuration

Use the protected `GET /ai/capabilities` route to see which roles the server has configured. For a local API with authentication disabled, run `curl --fail http://localhost:3000/ai/capabilities`. With only the example vision role enabled, the response is

```json
{
  "data": {
    "chat": null,
    "vision": { "provider": "Example AI", "model": "plan-reader" },
    "image": null
  }
}
```

The provider display name and model ID are public to clients with access. Use accurate names so people know who receives their data before uploading a plan or photo. A null role hides the corresponding actions. This endpoint reports configuration only. Provider requests for plan reading, edits and rendering are tracked in #4, #5 and #6.

## Migrate and Seed Binaries

The local `migrate` binary and `server migrate` apply migrations even when `AUTO_MIGRATE=false`. Only these manual commands use the optional `DB_READONLY_*` pair. Avoid passing those credentials to the running API.

The manual commands and `seed` use the database connection settings above. Only `seed` reads `SEED_*` variables.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `ENVIRONMENT` | Yes | none | `seed` refuses to run in `production` |
| `LOG_LEVEL` | No | `info` | Log level |
| `SEED_DIR` | No | `packages/database/seed` | Root folder that holds seed folders |
| `SEED_SKIP_IF_POPULATED` | No | none | `1` enables `SEED_SKIP_QUERY` |
| `SEED_SKIP_QUERY` | No | none | SQL returning one boolean; `true` skips seed |

## Authentication

| `AUTH_DISABLED` | Behavior |
| --- | --- |
| `true` (default for `local`, refused elsewhere) | `NoopTokenVerifier`: every route passes; the caller is `dev-user` |
| `false` | `RejectingTokenVerifier` placeholder: returns `401` until you wire a real provider |

For applications that need sign-in, follow [ADR-005](./adr/005-authentication-with-rsauth.md) to integrate rsauth.

Public routes (no token required): `/`, `/health`, `/health/ready`. In `local`, `/doc` and `/ui` are open too; elsewhere they do not exist ([OpenAPI](./openapi.md)).

## Web (`apps/web/.env.local`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PUBLIC_API_URL` | No | `http://localhost:3000` | Base URL for API requests from the browser (inlined at build time) |
