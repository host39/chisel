# Assistant Access

Chisel serves stateless MCP over Streamable HTTP at `POST /mcp`. Use a trusted client that supports JSON responses and attaching an Authorization header. Connect only over HTTPS outside local development.

## Authentication

The pinned RSAuth version verifies a normal session on each request. A session has the account's permissions across the API. Only use a trusted client under your control with a dedicated session. Keep the bearer value in the client's secret store and out of prompts and logs. End that session when finished. Do not send an administrator session to a third-party service. Scoped personal access tokens require a later RSAuth version.

The local development bypass applies to MCP too. Never expose a bypass server to the network. A request carrying an Origin header must match an explicit entry in `CORS_ALLOWED_ORIGINS`.

## Review Workflow

Start with `initialize`, then send `notifications/initialized` and request `tools/list`. Request the `room-review` prompt through `prompts/get` for the [full workflow](../../apps/api/workflows/room-review.md).

- `list_homes` and `inspect_home` return private home names, project notes and saved designs for this account.
- `render_room` returns the fixed-camera PNG for the chosen option, zero-based room number and camera direction.
- `compare_room` returns the parent and selected option as two PNGs, in that order. Both viewing tools default to `source: "plain"`. Set `source: "saved"` to read existing photographs without starting a generation. If a photograph is missing, request the plain view.
- `edit_room` accepts a validated change from the assistant and queues a proposal. Review its arguments in Chisel before accepting it as a new option. It cannot replace an existing option or delete a home.

These tools make no outbound model calls. The connected client can receive sensitive details and images through the tool results. Review its data handling before connecting.
