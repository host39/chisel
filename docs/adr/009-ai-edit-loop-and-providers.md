# ADR-009: AI Edit Loop, Options, and Model Providers

## Status

Proposed (recommended default from the #3 research; the owner may still change it)

## Context

AI owns every edit: the person chats, adds photos, and the assistant changes the design. The requirements ask for in-app chat with a configurable AI, photo uploads, MCP access for outside assistants, and skills, workflows and project context that make edits accurate and reproducible (#5, #6). Earlier ADRs make the home model the source of truth ([ADR-006](./006-home-model-and-floor-plan-intake.md)) and derive every picture from it ([ADR-007](./007-rendering-and-room-consistency.md)).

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

### AI Connections

- Chisel is **provider agnostic** and follows the owner's Copilot app: the server only forwards requests to AI providers and never runs a model, so it needs no GPU and no Python, and the person uses whichever AI they want.
- Each person adds their own connections in Settings: OpenAI, Anthropic, Gemini (Google's OpenAI-compatible endpoint), OpenRouter, Ollama, and any OpenAI-compatible or Anthropic-compatible server or gateway (vLLM, LM Studio, LiteLLM). API keys and custom headers are sealed at rest. A connection lists its models; the person turns on the ones they want.
- Each model has capability switches filled from the provider's metadata or set by hand: vision, tools, image output, and image edit with a mask. Chisel adds no provider list of its own.
- The person picks a model per job from their enabled models: the chat and plan-reading model (vision and tools), and the image model for the photo view (image output). With no image model, Chisel still works with the live view and the plain render.
- Floor plans and photos of a home are personal data. They go only to the connections the person chose; the settings page says which model gets which data. Retention (decided in #14): deleting a design deletes its uploaded plans and photos with it, and Chisel keeps no copies of them in logs or caches.

## Consequences

### Positive

- Edits are checkable, reproducible and reversible, and every tool an outside assistant uses is the same one the app uses.
- Swapping a model for a better one is a setting, not a code change, and any provider works.

### Negative

- Every new kind of edit needs a new operation and its validation.
- Results depend on the models the person picks; a weak image model gives weak photos.

### Neutral

- Prompt quality lives in versioned skill text, so it can be tested like code.

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Let the model rewrite the whole home model JSON | Easy to break, hard to validate, no clear diff for the person |
| Image-only editing chat | Rejected in ADR-006 and ADR-007 (drift) |
| A built-in default provider or bundled models | The person chooses their AI; Chisel stays a forwarder like Copilot |

## References

- [Product requirements](../product/requirements.md)
- ambientCG (CC0 materials): <https://ambientcg.com>
- Poly Haven (CC0 materials and HDRIs): <https://polyhaven.com>
- Copilot provider connections: <https://github.com/host39/copilot#adding-providers>
