# ADR-005: Authentication With rsauth

## Status

Accepted

## Context

Chisel needs a verified account identity for each person's homes, plans and photos. The starter could bypass authentication locally or reject tokens. It had no sign-in flow or session store.

## Decision

Use [RSAuth](https://github.com/atb00ker/rsauth) for authentication and account administration. Chisel enables OPAQUE password sign-in and bearer sessions. The client handles the password locally. The server stores hashes of session tokens. RSAuth owns lockout, rate limits, roles, registration and revocation. Chisel checks which records the authenticated caller may access.

Pin the Rust facade to a release tag, or to a commit (`rev`) until there is a release. Use the same revision for the web contracts. Follow the [integration guide](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/integration.md) for the pinned revision and see [server configuration](../env.md#authentication) for setup.

### Integration Rules

- **Migrations.** Startup and manual migration commands run `rsauth::migrate` before application migrations. With `AUTO_MIGRATE=false`, startup verifies both schemas without changing them ([ADR-002](./002-database-migrations-and-seed.md)).
- **Users.** Encrypted application records reference `auth.vaults (user_id)` with cascading deletion. RSAuth owns the accounts and vaults.
- **Routes and guard.** The API mounts the provider's router for `/auth` and `/admin`. Its guard protects Chisel's application routes and reloads the account on every request. Disabled accounts and revoked sessions lose access immediately. Health checks remain public.
- **Request bodies.** The guard reads the whole body and checks the session again before a handler runs. A route that takes more than 2 MB needs its own guard with `DefaultBodyLimit` outside it (`apps/api/src/routes/mod.rs`).
- **Clients.** Every client makes its sign-in for the address it sends requests to, from its own configuration and never from an answer of the server. The web app keeps the device token of a sign-in for each server and username, also after signing out.
- **Caller.** The adapter in `packages/middleware` maps the verified caller to `Extension<UserId>` for handlers. The guard returns provider errors directly. Core and domain code stay independent of RSAuth ([ADR-001](./001-domain-driven-design.md)).
- **Local development.** Run the same first-owner setup as a deployed server, using a disposable database and disposable credentials.
- **Web app.** Use `@rsauth/contracts` for types, Zod schemas, paths and error codes ([ADR-004](./004-contracts-and-type-sharing.md)). Keep provider DTOs out of Chisel's contracts.
- **Tests.** Use the provider's `testing` feature for real services, routers and guards with in-memory fakes. Keep PostgreSQL tests behind `#[ignore]`.

## Consequences

- Provider upgrades deliver shared security fixes. Follow the [upgrade notes](https://github.com/atb00ker/rsauth/blob/main/CHANGELOG.md) and review the [dependency policy](../../deny.toml) when changing revisions.
- The database holds an extra `auth` schema with its own migration history. Operators must preserve the OPAQUE setup and back up `AUTH_ENCRYPTION_KEY` separately from the database.
- Additional sign-in methods belong in RSAuth. Enabling Microsoft, OpenID Connect or SMTP can introduce a C compiler requirement for aws-lc-rs.

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Authentication built in each project | Duplicates security-sensitive code and requires separate fixes in every project |
| A hosted identity provider only, with no local accounts | Self-hosted deployments need local accounts. RSAuth also supports external identity providers |
| Other Rust auth crates | Chisel would have to integrate sign-in, sessions, lockout, roles and administration with its Rust stack and shared web contracts |
| Wrap rsauth in a `TokenVerifier` adapter behind the template's `auth` middleware | Keeps a second guard, loses rsauth's routes and role checks, and adds code that only forwards calls |

## References

- [rsauth README](https://github.com/atb00ker/rsauth/blob/main/README.md)
- [rsauth integration guide](https://github.com/atb00ker/rsauth/blob/main/docs/integration.md)
- [rsauth ADRs](https://github.com/atb00ker/rsauth/blob/main/docs/adr/README.md)
- [ADR-001: Domain-Driven Design and Clean Architecture](./001-domain-driven-design.md)
- [ADR-002: Database Migrations and Local Seed](./002-database-migrations-and-seed.md)
- [ADR-004: Contracts and Type Sharing](./004-contracts-and-type-sharing.md)
