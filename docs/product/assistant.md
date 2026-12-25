# Assistant Access

Connect a trusted local MCP client to the Chisel account whose homes you want to review. The optional stdio bridge signs in to the existing API and handles the session in memory. You never need to copy a bearer token. The bridge makes no model calls. Your client can send tool results to its own model provider, including private notes and images. Check its data policy and tool approvals first.

The hosted connector opens saved records only when your [data access setting](../adr/012-end-to-end-encryption.md) allows the server to open them. For **Only my devices**, use the [Chisel plugin for Copilot](../copilot.md) on your device. That plugin also works when the server can open your data.

## Build the local bridge

Use a Chisel server with [password sign-in](../env.md#enable-password-sign-in) enabled. Create the account through Chisel first. Use a non-administrator account where possible. From a trusted checkout with the repository's Node 22 and pnpm versions, run these commands before providing any credentials.

```sh
pnpm install --frozen-lockfile
pnpm --filter @chisel/web build:assistant
```

The standalone program is `apps/web/assistant/dist/chisel-mcp.cjs`. Rebuild after updating the checkout. Alternatively, extract the `chisel-mcp` artifact from the matching trusted Code Quality run and use its absolute path below. The bridge uses the same RSAuth contracts and OPAQUE password exchange as the web app. It requires a password-only account. Device enrollment and second factors are outside its scope.

## Example with Codex CLI and 1Password

1. Save your Chisel login as the item `Chisel` in the `Private` vault. Enable [1Password CLI desktop integration](https://developer.1password.com/docs/cli/app-integration/) so that `op run` can resolve field references without prompting on the MCP input stream. Ensure `node` and `op` are on the trusted client's PATH.
2. Add the following entry to your personal `~/.codex/config.toml`. Replace the absolute path and API origin, and adjust vault and item names as needed. Keep the references in place of actual field values.

```toml
[mcp_servers.chisel]
command = "op"
args = ["run", "--", "node", "/absolute/path/to/chisel/apps/web/assistant/dist/chisel-mcp.cjs"]
startup_timeout_sec = 30

[mcp_servers.chisel.env]
CHISEL_MCP_URL = "https://chisel.example.org"
CHISEL_MCP_USERNAME = "op://Private/Chisel/username"
CHISEL_MCP_PASSWORD = "op://Private/Chisel/password"
```

Run `codex mcp get chisel` to check the configuration. Restart Codex, authorize the 1Password request and use `/mcp` to verify that Chisel offers five tools. Try `list_homes` first. Use `codex mcp remove chisel` to remove this entry when finished.

For another trusted stdio client, launch `node` with the absolute program path as its only argument. Have its secret manager inject the same variables into that child process. Keep passwords out of command arguments, configuration files, shell history, debug traces and prompts. Use the API origin alone, without a path such as `/mcp`. HTTPS is required except for HTTP on `127.0.0.1`, `[::1]` or `localhost` (mapped to IPv4 loopback). Redirects are rejected.

A sign-in is made for the `AUTH_PUBLIC_URL` of the server. When the bridge reaches the API at another address, such as `http://127.0.0.1:3000` on the server itself, set `CHISEL_MCP_PUBLIC_URL` to the public one.

## Session lifetime

Each process signs in separately. The session has the account's full API permissions. The bridge forwards only MCP messages to `POST /mcp` and keeps the session out of standard output and logs. It attempts sign-out on input closure, SIGINT, SIGTERM and SIGHUP. If the process is killed or sign-out fails, revoke the session through [RSAuth session management](https://github.com/atb00ker/rsauth/blob/869c17af48f82d5482ba1bfd1139449cb515ccf0/docs/reference.md). Restart the connection after expiration. Chisel leaves RSAuth's scoped access tokens off, and the bridge does not take one.

Chisel also serves stateless Streamable HTTP directly to trusted clients supporting JSON responses and an Authorization header. A request carrying an Origin header must match an explicit entry in `CORS_ALLOWED_ORIGINS`. Each hosted tool job opens the key for the authenticated account and releases it after the job. The server runs one job at a time, with a 15-second deadline, up to 256 records and up to 2 MiB of sealed record text per job. A photographic comparison can additionally load two bounded saved images.

## Review Workflow

Start with `initialize`, then send `notifications/initialized` and request `tools/list`. Request the `room-review` prompt through `prompts/get` for the [full workflow](../../apps/api/workflows/room-review.md).

- `list_homes` and `inspect_home` return private home names, project notes and saved designs for this account.
- `render_room` returns the fixed-camera PNG for the chosen option, zero-based room number and camera direction.
- `compare_room` returns the parent and selected option as two PNGs, in that order. Both viewing tools default to `source: "plain"`. Set `source: "saved"` to read existing photographs without starting a generation. If a photograph is missing, request the plain view.
- `edit_room` accepts a validated change from the assistant and queues a proposal. Review its arguments in Chisel before accepting it as a new option. It cannot replace an existing option or delete a home.
