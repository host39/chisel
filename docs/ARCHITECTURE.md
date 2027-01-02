# Chisel Architecture

## Model and Entry Points

The web workspace and Android client share the account and home model. The import layer turns supported vector plans into local draft geometry and exposes uncertainty before saving. Keep plan and photo originals independent of inferred walls, room assignments, placements and appearance. Canonical project state uses stable IDs so alternatives and revisions refer to the same rooms and objects.

The rendering layer reads the model for camera views and walkthroughs. Store appearance and placement in the model so several views preserve the same underlying changes. Treat derived image output and thumbnails as regenerable artifacts. The bundled example exercises the workspace without needing model credentials.

## Server and Optional Assistance

The Rust server uses PostgreSQL for identities and encrypted project records and shared RSAuth for authentication and vault access. Plan and photo data are subject to the same vault policy as other private project material. The optional model service consumes only the selected account's project context and references for a bounded requested change. Validate the returned proposal against the model and present it for approval. Persist only an accepted change against a still-current revision. A failed provider, stale proposal or canceled render must leave the current project usable. MCP delegates through the same account and approval boundaries.

## Data Boundaries

The account vault may permit server access for background work or limit keys to unlocked devices. The server still sees operation metadata and the request material sent for processing. Explain provider exposure at the action. Remove owned files and derived artifacts through the project lifecycle. Include database state and service settings in an operator backup, with the appropriate recovery material held separately.

## Verification

Run the no-model example and an authenticated import-to-render workflow. Simulate failed provider output, stale acceptance, changed room geometry, isolated account access and opening earlier alternatives. Inspect web and Android presentation and the effect of deleting uploaded assets.

See [Features](FEATURE.md) for precise behavior and [the companion document](IDEA.md) for its context.
