<!-- markdownlint-disable MD033 MD041 -->

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo/svg/chisel-icon-on-dark.svg" />
  <img src="docs/brand/logo/svg/chisel-icon.svg" width="88" height="88" alt="" />
</picture>

# Chisel

[![Status](https://img.shields.io/badge/status-in_development-blue)](https://github.com/host39/chisel/issues)

</div>

See how your own home could look before you spend money on the interior. Start from a floor plan, add reference photos, and ask the design assistant for changes to colours, finishes, fixtures and furniture.

## Status

The web client and [Android debug app](docs/android.md) share homes, plans and saved options on the same server. Start with a [supported floor plan](docs/product/plan-import.md), turn the home in 3D, take room photos from fixed cameras and compare options side by side. Check dimensions and fixture fit separately.

Operators can [configure model access](docs/env.md#ai-connections) to enable plan reading, reference photos in chat and proposed edits. Each change shows in the home before you save it as an option. You can also use a trusted [MCP client](docs/product/assistant.md) when your server can open your data, or the [Copilot plugin](docs/copilot.md) on your device in either access mode.

## Try an Example

Choose **Try Bengaluru 4 BHK** in **Your Homes** to create your own copy of the [four-bedroom apartment](examples/bengaluru/README.md). Explore both balconies and compare two saved living room finishes without configuring AI.

For offline comparisons, open the [four-room study](examples/room-study/README.md). The [walkthrough experiment](docs/research/walkthrough/README.md) also runs independently of the server.

## Docs

- [Idea](docs/product/idea.md), [requirements](docs/product/requirements.md) and [coverage](docs/product/coverage.md)
- [Architecture decisions](docs/adr/README.md)
- [Data on the server](docs/server-data.md), with every stored field and what encryption covers

## Brand

Logos, icons, colours and usage rules are in [docs/brand](docs/brand/README.md).

## Local Development

Use Rust stable with Clippy and rustfmt, Node.js 22, pnpm 10, Make, and Docker Compose. Use a disposable local database for setup and integration tests.

```sh
make tools
make setup
make dev
```

`make tools` installs the WebAssembly target and the `wasm-bindgen` CLI once. Open <http://localhost:4000> and check the API status. The server listens on port 3000. Run `make check` for workspace checks and `bash scripts/test-bruno.sh` for HTTP tests. See [configuration](docs/env.md) and [container deployment](docs/deployment-container.md).

## Package Map

| Path | Package | Responsibility |
| --- | --- | --- |
| `apps/api` | `chisel-api` | axum HTTP server, composition root, OpenAPI routes and manual migration command |
| `apps/apk` | `app.host39.chisel` | Android WebView host, camera and file selection |
| `apps/web` | `@chisel/web` | Rsbuild and React Router SPA |
| `packages/core` | `chisel-core` | Domain entities, services, ports, shared errors and types |
| `packages/render` | `chisel-render` | Room pictures, change masks and photo cleaning, on the server and on the device |
| `packages/wasm` | `chisel-wasm` + `@chisel/wasm` | Shared workspace rules and `chisel-render` as WebAssembly |
| `packages/database` | `chisel-database` | Postgres pool, env, migrations, seed, sqlx repositories |
| `packages/middleware` | `chisel-middleware` | CORS, auth guard (real authentication: rsauth, [ADR-005](./docs/adr/005-authentication-with-rsauth.md)), error handler, request id, request logger |
| `packages/logger` | `chisel-logger` | tracing subscriber (readable locally, JSON elsewhere) |
| `packages/contracts` | `chisel-contracts` + `@chisel/contracts` | Shared DTOs: OpenAPI schemas, TypeScript bindings, Zod schemas |

The starter comes from [RustInit](https://github.com/atb00ker/template-rust-init/tree/d6311ffaa2dc4f1e46340d722030b6bace021ab8). Its [license and required notice](LICENSE) accompany the imported code.

## License

[MIT](LICENSE). See [BRANDING.md](BRANDING.md) for logo and icon reuse, including in forks.
