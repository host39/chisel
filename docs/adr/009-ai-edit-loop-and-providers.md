# ADR-009: AI Edit Loop, Options, and Model Providers

## Status

File configuration and retention follow #17 and #14. The edit loop and options remain proposed from #3.

## Context

AI owns every edit: the person chats, adds photos, and the assistant changes the design. The requirements ask for in-app chat with server-configured AI, photo uploads, MCP access for outside assistants, and skills, workflows and project context that make edits accurate and reproducible (#5, #6). Earlier ADRs make the home model the source of truth ([ADR-006](./006-home-model-and-floor-plan-intake.md)) and derive every picture from it ([ADR-007](./007-rendering-and-room-consistency.md)).

The research question here is only how an assistant edits the home model reliably; building the chat, MCP server and project management is #5 and #6.

## Decision

### Typed Edit Operations

- The assistant never writes pictures or free-form model JSON. It calls typed operations, for example `set_finish(surface, material)`, `place_object(asset, room, anchor, offset, rotation)`, `move_object`, `remove_object`, `set_light`, `add_camera`, `answer_question(question, choice)`.
- The server validates each operation against the home model (the room exists, the object fits, the surface is a wall face) and answers with a short plain description of what changed and what it could not do.
- The same operations are the in-app chat tools and the MCP tools, so an outside assistant and the in-app one have the same powers. MCP adds read tools: list rooms, describe a room, render a room, compare two options.

### Options and Comparison

- Every accepted chat turn that changes the model makes a new immutable **option** with its operations, its parent and its photos. Options are named by letter (Option A, Option B, and so on) and are never called versions in the product. Undo is moving back to a parent; branches are allowed, so any option can start a new line of options.
- Comparison of two options of the same room from the same camera is a core screen (#13), because the requirements' validation ends with the person choosing between two treatments.

### Project Context

- Each design holds context the assistant always reads: the home summary (rooms, sizes), the person's stated preferences, the open questions from intake, and the last few options.
- Shipped skills describe how to do common edits well (paint a room, swap a floor, place a fixture from a photo, light a room for evening), in plain text the assistant reads, versioned with the app.

### Materials

- Finishes come from a material library: CC0 PBR sets (ambientCG, Poly Haven) bundled or fetched by the server, plus colors by value. A request for a material the library lacks is filled by a generated texture, marked as generated.
- Paint brand colors are stored as a name and a value only, labeled as an approximation.

### AI Connections and Privacy

The server operator assigns each role in a [private JSON file](../env.md#ai-connections) for the whole instance (#17). This supersedes the earlier proposal for per-person provider settings. Chisel forwards requests to compatible services. The server requires neither a bundled model nor a GPU.

- **Chat** receives conversation text and project context for tool calls.
- **Vision** reads floor plans and reference photos.
- **Image** receives render inputs, including any relevant reference crops, for the photo pass.

The protected `GET /ai/capabilities` response identifies the configured provider and model for each role. Clients hide actions that depend on missing roles. The live view and plain render remain usable without an image model. Only the operator can change the connections.

Before upload, name each receiving provider and model and explain what data it gets. For example, identifying a sink sends the reference photo to vision, while rendering it may send a crop to the image service. Keep API keys in the server environment and out of client responses, logs and backups. Deleting a design removes its uploaded plans, photos and crops (#14). Keep copies out of logs and caches.

## Consequences

### Positive

- Edits are checkable, reproducible and reversible, and every tool an outside assistant uses is the same one the app uses.
- Operators can replace a compatible service by changing the file and restarting the server.

### Negative

- Every new kind of edit needs a new operation and its validation.
- Everyone on an instance shares the same model choices and their quality limits.

### Neutral

- Prompt quality lives in versioned skill text, so it can be tested like code.

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Let the model rewrite the whole home model JSON | Easy to break, hard to validate, no clear diff for the person |
| Image-only editing chat | Rejected in ADR-006 and ADR-007 (drift) |
| A built-in default provider or bundled models | The operator selects compatible services for the instance |

## References

- [Product requirements](../product/requirements.md)
- ambientCG (CC0 materials): <https://ambientcg.com>
- Poly Haven (CC0 materials and HDRIs): <https://polyhaven.com>
