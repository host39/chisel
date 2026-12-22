# Requirement Coverage

Maps each requirement in [requirements.md](./requirements.md) to the issue that delivers it, a decision, or an explicit deferral. The [web client](../../README.md) and [Android app](../android.md) share a server. Track remaining work in the linked issues.

| Requirement | Covered by |
| --- | --- |
| Floor plan to a coherent, recognizable 3D home | #4; approach in [ADR-006](../adr/006-home-model-and-floor-plan-intake.md) |
| Show uncertainty instead of inventing layout | #4; confidence, hatching and intake questions in ADR-006 |
| Place a specific object from a photo in a named room at plausible scale | #5; pipeline in [ADR-008](../adr/008-reference-image-placement.md) |
| Chat edits for colors, wall patterns, artwork, fixtures, decorations | #5; typed operations in [ADR-009](../adr/009-ai-edit-loop-and-providers.md) |
| Room stays recognizable across variations | #5; fixed cameras and masked edits in [ADR-007](../adr/007-rendering-and-room-consistency.md) |
| Photo and text input inside the product | #5, #7, #8, #9 |
| Deployed server for high-quality rendering and project management | #6; two render tiers in ADR-007 |
| MCP for remote AI control | #6; same operations as in-app chat in ADR-009 |
| Server-configured AI roles and recipient disclosures | #17, #14 and [server configuration](../env.md#ai-connections) |
| In-app chat and photo uploads using available roles | #5, #6, #7 and #8, with provider protocols in ADR-009 |
| Skills, workflows and project context for accurate edits | #6; project context and skills in ADR-009 |
| AI owns edits; no manual editor or drawing tools | Decision in ADR-006 to ADR-009 (intake questions are answered by chat or taps) |
| Realistic previews in desktop and mobile browsers | #7 |
| Good phone apps on Android and iOS | #8, #9 (#9 waits for the owner) |
| No standalone desktop app | Decision; the browser covers desktop (#7) |
| Walkthrough and optional AR or VR after core review, no hardware prerequisite | #10; decision in [ADR-010](../adr/010-walkthrough-and-immersive-navigation.md) |
| Rendering approach researched before building; Three.js only an example | #3; ADR-006 to ADR-009 |
| State that the preview is an approximation, not a guarantee of dimensions, fit, color or code compliance | Accuracy limits in ADR-006 to ADR-008; standing note in the client issues #7 to #9 |
| Validate with one plan, one photo, one fixture, two wall treatments, on phone and large screen | Spike #12; the choosing screen is #13 |
| Encrypt an account so that only its devices read the homes | #55; decision in [ADR-012](../adr/012-end-to-end-encryption.md) |
| Send data only to the disclosed AI providers and delete uploads with their design | #14, #6 and ADR-009 |

## Deferred or Out of Scope

- Multi-level homes and stairs: deferred until single-level homes work (ADR-006).
- Construction specifications, measured surveys, code compliance: out of scope by the requirements.
- Full-room AR overlay on the real home and native AR apps: not planned (ADR-010).
