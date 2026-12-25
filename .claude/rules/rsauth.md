---
paths:
  - "packages/middleware/src/auth.rs"
  - "apps/api/src/helpers/bootstrap.rs"
  - "apps/api/src/routes/mod.rs"
  - "packages/database/src/operations/migrate/mod.rs"
  - "**/*auth*"
  - "**/*session*"
  - "**/*password*"
---

# RSAuth Integration

For account features, follow [DotMCP security](https://github.com/atb00ker/dotmcp/blob/main/development/rules/SECURITY.md) and the [RSAuth integration guide](https://github.com/atb00ker/rsauth/blob/main/docs/integration.md).

[ADR-005](../../docs/adr/005-authentication-with-rsauth.md) defines the integration boundary. Mount application routes behind the provider guard in `apps/api/src/routes/mod.rs`. Use `Extension<UserId>` for the caller. Keep the provider adapter in `packages/middleware` and provider types out of `packages/core`. Reference `auth.users (id)` for account relationships. Every client that proves a password sends `serverProof`, made for the origin it sends requests to, which has to be `AUTH_PUBLIC_URL`. The web app never logs the `device` token of a sign-in. The local `dev-user` bypass is only available in `ENVIRONMENT=local`.
