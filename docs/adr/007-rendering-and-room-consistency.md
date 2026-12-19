# ADR-007: Rendering and Room Consistency

## Status

Proposed (recommended default from the #3 research; the owner may still change it)

## Context

The requirements ask for photorealistic or otherwise convincing previews on phones and larger screens, rendered by a deployed server, with the room recognizable across variations so a person can judge what changed. The rendering approach is open; Three.js was an example, not a decision.

Three ways to make the picture exist, each with a known weakness.

- **Real-time 3D in the browser** (Three.js, Babylon.js). Perfectly consistent and interactive, and since January 2026 WebGPU is in every major browser (Safari 26 on macOS and iOS included), so Three.js's `WebGPURenderer` with its automatic WebGL 2 fallback is usable in production. But real-time lighting on a phone looks like a game, not a photo.
- **Offline path tracing on the server** (Blender Cycles headless). Physically based light and materials, and still perfectly consistent, but convincing results need good materials and furniture assets that a generated home does not have, and each frame costs seconds to minutes of GPU time.
- **Generative image models** (2026 examples: GPT Image 2.x, the FLUX.2 family, Google's Nano Banana line, Qwen-Image-Edit-2511, Seedream). The most photographic results with the least asset work, and they now keep untouched regions much better than in 2025, but on their own they still drift: a window moves, a cabinet changes shape.

## Decision

### Two Tiers From One Home Model

- **Live view (client).** The home model ([ADR-006](./006-home-model-and-floor-plan-intake.md)) is built into a glTF scene and shown with Three.js `WebGPURenderer` (WebGL 2 fallback), PBR materials, image-based lighting and baked or probe-based indirect light. It is for orientation: which room, which wall, where the camera stands, and a quick look at a change. It is the same code in the browser and the Tauri shells.
- **Photo view (server).** For the picture a person decides on, the server renders the scene from a saved camera and then runs a **geometry-conditioned image pass**:
  1. A headless render of the same scene writes the beauty pass plus control passes: depth, normals, per-object and per-surface masks, and line art. It needs no GPU for a few frames; the renderer is chosen in #6 (the Three.js scene in a headless browser is the simplest start).
  2. An image model from the person's AI connections ([ADR-009](./009-ai-edit-loop-and-providers.md)) gets the beauty pass and is asked to make it photographic without moving anything, with the requested materials, colors and reference images as extra inputs. Models that accept control images also get the depth and line passes.
  3. The result is checked against the control passes (edges and masks should still line up); a failed check retries or falls back to the plain render.

### How Variations Stay Recognizable

- Each design keeps fixed **cameras** per room; variations are always rendered from the same camera, so A and B line up pixel for pixel.
- A change is **local**: the edit operation names the elements it touched, and those elements give a mask from the home model (no segmentation model needed). The image model gets the previous approved photo and the mask when its API takes one; either way, the server composites the result back **only inside the mask** with a feathered edge, so nothing outside the change can move, whatever model the person uses. A wall paint change repaints that wall, not the room.
- A full regeneration happens only when the person asks for a new look or the camera changes; then a "base photo" is made once and later edits inpaint on it.
- The comparison view shows A and B side by side and as a slider over the same frame, with the changed region outlined.

### AI Connections

- Chisel is provider agnostic, like the owner's Copilot app: it forwards requests to the person's own AI connections and runs no model, no Python and needs no GPU (details in [ADR-009](./009-ai-edit-loop-and-providers.md)).
- The photo pass uses whichever connected model the person marks as able to edit images. Two request shapes cover the common providers and self-hosted servers: the OpenAI Images edit request (image, optional mask, prompt) and chat completions that return images (for example OpenRouter and Gemini). Which shapes ship first is settled in #6.
- Model choice and its license are the person's. Chisel records the requested and served model with every photo so a result can be reproduced or compared.

- Geometry (room shape, wall positions, openings, camera) is as accurate as the home model; the photo pass must not change it, and the check enforces that loosely.
- Colors, textures and light are **approximate**. A paint color on screen depends on the display, the generated light and the model's taste; Chisel labels paint and material swatches as approximations and never as a color match.
- Small objects, text on objects and reflections are where generated photos fail most; they get regenerated or rendered plainly.
- The standing note stays visible: a visual approximation, not a guarantee of dimensions, fit, color or code compliance.

### Validation Spike

Before #4 and #5 start building, one spike (#12) follows the "What to validate" scenario in the requirements: one floor plan, one reference photo of a sink, one room recreated, the sink placed, two wall treatments, compared on a phone and a laptop. It records per step the time, the cost per photo for at least two different image models, and whether three people recognize the room across the two versions. The numbers update this ADR.

## Consequences

### Positive

- Photographic results without building a large asset library first.
- Variations line up exactly, so a person sees only what changed.
- Works with any image model the person connects, and without one (live view and plain render).

### Negative

- Two render paths to maintain (client real-time and server photo).
- Every photo costs the person model time or API money, so photos are made on request, not for every chat turn.
- The image model can still invent details inside the mask; the check catches gross errors only, and quality varies with the model the person picks.

### Neutral

- A pure path-traced photo stays available as a debug and fallback output.

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Generative image models alone | Room drifts between edits and views; no shared geometry for placing objects |
| Real-time 3D alone | Not convincing enough to decide on finishes, especially on phones |
| Path tracing alone | Needs high-quality assets and materials for every object; slow per frame |
| Gaussian splats or world models (World Labs Marble with Spark) as the room | Beautiful for walkthroughs, but no editable walls or surfaces; revisit for [ADR-010](./010-walkthrough-and-immersive-navigation.md) |
| Unreal or Unity pixel streaming | Heavy server, per-viewer GPU, poor fit for a self-hosted home server |

## References

- WebGPU in all major browsers: <https://web.dev/blog/webgpu-supported-major-browsers>
- Copilot provider connections (the pattern ADR-009 follows): <https://github.com/host39/copilot#adding-providers>
- 2026 edit model comparisons (vendor blogs, unverified): <https://fuser.studio/articles/best-ai-image-editing-models>, <https://www.melter.ai/articles/best-ai-image-editing-models-2026>
