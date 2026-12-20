<!-- markdownlint-disable MD033 MD041 -->

<div align="center">

<img src="docs/brand/logo/svg/chisel-icon.svg" width="88" height="88" alt="" />

# Chisel

[![Status](https://img.shields.io/badge/status-in_development-blue)](https://github.com/host39/chisel/issues)

</div>

See how your own home could look before you spend money on the interior. Start from a floor plan, add reference photos, and ask the design assistant for changes to colours, finishes, fixtures and furniture.

## Status

The web client checks connectivity to the API. Operators can [configure AI on the server](docs/env.md#ai-connections) and check which models are available. Follow the [roadmap](https://github.com/host39/chisel/issues) for the design features.

## Docs

- [Idea](docs/product/idea.md), [requirements](docs/product/requirements.md) and [coverage](docs/product/coverage.md)
- [Architecture decisions](docs/adr/README.md)

## Brand

Logos, icons, colours and usage rules are in [docs/brand](docs/brand/README.md).

## Local Development

Use Rust stable with Clippy and rustfmt, Node.js 22, pnpm 10, Make, and Docker Compose. Use a disposable local database for setup and integration tests.

```sh
make setup
make dev
```

Open <http://localhost:4000> and check the API status. The server listens on port 3000. Run `make check` for workspace checks and `bash scripts/test-bruno.sh` for HTTP tests. See [configuration](docs/env.md) and [container deployment](docs/deployment-container.md).

## Package Map

| Path | Package | Responsibility |
| --- | --- | --- |
| `apps/api` | `chisel-api` | axum HTTP server, composition root, OpenAPI routes and manual migration command |
| `apps/web` | `@chisel/web` | Rsbuild and React Router SPA |
| `packages/core` | `chisel-core` | Domain entities, services, ports, shared errors and types |
| `packages/database` | `chisel-database` | Postgres pool, env, migrations, seed, sqlx repositories |
| `packages/middleware` | `chisel-middleware` | CORS, auth guard (real authentication: rsauth, [ADR-005](./docs/adr/005-authentication-with-rsauth.md)), error handler, request id, request logger |
| `packages/logger` | `chisel-logger` | tracing subscriber (readable locally, JSON elsewhere) |
| `packages/contracts` | `chisel-contracts` + `@chisel/contracts` | Shared DTOs: OpenAPI schemas, TypeScript bindings, Zod schemas |

The starter comes from [RustInit](https://github.com/atb00ker/template-rust-init/tree/d6311ffaa2dc4f1e46340d722030b6bace021ab8). Its [license and required notice](LICENSE) accompany the imported code.
