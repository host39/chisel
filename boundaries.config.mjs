// Dependency boundaries between workspace crates, checked by `pnpm boundaries`
// (scripts/boundaries.mjs). Cargo already limits a crate to what its Cargo.toml lists; these
// rules stop the wrong entries from being added there.
//
// `from` is a crate name; `to` lists crates it must not depend on directly (normal or build
// dependencies; dev-dependencies are only compiled for tests and are not checked).
// `only` lists everything a crate may depend on, so a new dependency fails until it is approved.

/** @type {{ forbidden: { name: string, severity: "error" | "warn", comment: string, from: string, to?: string[], only?: string[], optional?: boolean }[] }} */
export default {
  forbidden: [
    {
      name: "core-approved-only",
      severity: "error",
      comment:
        "packages/core may depend on these crates only. Put IO, frameworks and SDKs behind a port in an adapter crate; only the owner approves a new one (DotMCP domain-driven-design skill)",
      from: "chisel-core",
      only: ["async-trait", "serde", "serde_json", "thiserror", "uuid"],
    },
    {
      name: "native-no-apps",
      severity: "error",
      comment:
        "packages/native is shared by the Tauri apps: it must not depend on an app (apps/dca, apps/apk, apps/api)",
      from: "chisel-native",
      to: ["chisel-dca", "chisel-apk", "chisel-api"],
      optional: true,
    },
    {
      name: "core-no-infrastructure",
      severity: "error",
      comment:
        "packages/core must not depend on database, apps, contracts, or HTTP/database/logging implementations",
      from: "chisel-core",
      to: [
        "chisel-api",
        "chisel-contracts",
        "chisel-database",
        "chisel-logger",
        "chisel-middleware",
        "chisel-render",
        "chisel-wasm",
        "axum",
        "hyper",
        "sqlx",
        "tower",
        "tower-http",
        "tracing-subscriber",
        "utoipa",
      ],
    },
    {
      name: "render-stays-pure",
      severity: "error",
      comment:
        "packages/render runs on the server and, as WebAssembly, on the device: it depends on the core and image crates only",
      from: "chisel-render",
      to: [
        "chisel-api",
        "chisel-contracts",
        "chisel-database",
        "chisel-logger",
        "chisel-middleware",
        "axum",
        "reqwest",
        "sqlx",
        "tokio",
      ],
    },
    {
      name: "wasm-no-server",
      severity: "error",
      comment: "packages/wasm runs in the browser: no server crate, database or network",
      from: "chisel-wasm",
      to: [
        "chisel-api",
        "chisel-database",
        "chisel-logger",
        "chisel-middleware",
        "axum",
        "reqwest",
        "sqlx",
        "tokio",
      ],
    },
    {
      name: "database-no-apps",
      severity: "error",
      comment: "packages/database must not depend on apps or HTTP crates",
      from: "chisel-database",
      to: ["chisel-api", "chisel-middleware", "axum", "tower-http", "utoipa"],
    },
    {
      name: "middleware-no-database",
      severity: "error",
      comment: "packages/middleware must not depend on packages/database",
      from: "chisel-middleware",
      to: ["chisel-database", "sqlx"],
    },
    {
      name: "logger-no-database",
      severity: "error",
      comment: "packages/logger must not depend on packages/database",
      from: "chisel-logger",
      to: ["chisel-database", "sqlx"],
    },
    {
      name: "contracts-no-infrastructure",
      severity: "error",
      comment: "packages/contracts must stay transport-agnostic (no database, apps, axum, or sqlx)",
      from: "chisel-contracts",
      to: ["chisel-api", "chisel-database", "axum", "sqlx"],
    },
  ],
};
