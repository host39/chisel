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

- **Live view (client).** The home model ([ADR-006](./006-home-model-and-floor-plan-intake.md)) is built into a glTF scene and shown with Three.js `WebGPURenderer` (WebGL 2 fallback), PBR materials, image-based lighting and baked or probe-based indirect light. It is for orientation: which room, which wall, where the camera stands, and a quick look at a change. It is the same code in the browser and the [Android WebView](./011-android-client.md).
- **Photo view (server).** For the picture a person decides on, the server renders the scene from a saved camera and then runs a **geometry-conditioned image pass**:
  1. A headless render of the same scene writes the beauty pass plus control passes: depth, normals, per-object and per-surface masks, and line art. It needs no GPU for a few frames; the renderer is chosen in #6 (the Three.js scene in a headless browser is the simplest start).
  2. The configured image model ([ADR-009](./009-ai-edit-loop-and-providers.md)) gets the beauty pass and is asked to make it photographic without moving anything, with the requested materials, colors and reference images as extra inputs. Models that accept control images also get the depth and line passes.
  3. The result is checked against the control passes (edges and masks should still line up); a failed check retries or falls back to the plain render.

### How Variations Stay Recognizable

- Each design keeps fixed **cameras** per room; variations are always rendered from the same camera, so A and B line up pixel for pixel.
- A change is **local**: the edit operation names the elements it touched, and those elements give a mask from the home model (no segmentation model needed). The image model gets the previous approved photo and the mask when its API takes one; either way, the server composites the result back **only inside the mask** with a feathered edge, so nothing outside the change can move, regardless of the configured model. A wall paint change repaints that wall, not the room.
- A full regeneration happens only when the person asks for a new look or the camera changes; then a "base photo" is made once and later edits inpaint on it.
- The comparison view shows A and B side by side and as a slider over the same frame, with the changed region outlined.

### AI Connections

The operator selects the image service in the [server configuration file](../env.md#ai-connections). The photo pass can use an image-edit request with an optional mask or a chat request that returns images. Chisel records the requested and served model with each photo for comparisons. The live view and plain render remain available without an image service.

### Accuracy Limits

- Geometry (room shape, wall positions, openings, camera) is as accurate as the home model; the photo pass must not change it, and the check enforces that loosely.
- Colors, textures and light are **approximate**. A paint color on screen depends on the display, the generated light and the model's taste; Chisel labels paint and material swatches as approximations and never as a color match.
- Small objects, text on objects and reflections are where generated photos fail most; they get regenerated or rendered plainly.
- The standing note stays visible: a visual approximation, not a guarantee of dimensions, fit, color or code compliance.

### Validation Spike

On December 20, 2026 a temporary experiment took a controlled, single-level SVG plan through a bathroom render and two wall finishes. The test used the drawing's supplied 1:10 scale, orthogonal wall lines and known stroke conventions. The reader recovered 4 of 4 room rectangles, 6 of 6 wall centerlines and all 7 openings. Parsing took a median 0.081 ms over 101 warm runs, excluding file I/O. It asked no questions with all labels present and one when the bathroom label was removed. Scans, rotated geometry and unfamiliar drawing conventions remain untested.

The guest bathroom measured 2.6 × 2.9 m between wall centerlines. The [basin](./008-reference-image-placement.md) sat directly below the window. Blender Cycles 4.3.2 rendered the fixed camera at 960 × 768 with two CPU threads and 28 samples. The two renders took 174.8 and 160.9 seconds before denoising. A six-sample wall mask took 1.6 seconds.

A separate image-generation tool received the first render and a product photo. The photographic pass took about 23 seconds and the repaint took 19 seconds. Both outputs measured 1402 × 1122. These are elapsed times from one session. The tool did not report per-image pricing or a model ID.

| Test | Changed pixels outside the effective mask | Mean absolute channel difference outside, 0 to 255 |
| --- | --- | --- |
| Denoised 3D rerender | 504,325 of 534,767 | 1.396 |
| Same render after masked compositing | 0 of 534,767 | 0 |
| Generative repaint with the projected geometry mask as the comparison area | 1,136,454 of 1,140,937 | 6.251 |
| Same repaint after masked compositing | 0 of 1,140,937 | 0 |
| Photographic composite with a source-color refinement near the wall boundary | 0 of 1,104,973 | 0 |

A pixel counted as changed if any RGB channel differed. The effective mask included every nonzero edge pixel. The photographic pass shifted the back wall relative to the 3D frame. A direct resize of the original mask left visible green strips along the repainted wall. An exact outside-mask score can therefore coexist with a visibly incorrect edge. Check registration against the base photo before accepting a localized edit. Fall back to the plain render when the boundaries disagree.

Chromium checks at 390 × 844 and 1440 × 900 covered side-by-side review and the slider. Issue #12 remains open for two configured image models with timings and prices, measured vision detection, physical phone and laptop review, and recognition judgments from three people.

### Check Against the Server Preview

A second trial on December 20 used Chisel’s fixed-camera 960 × 720 CPU preview, the basin photo and an external image tool. The first generation took 22.1 seconds and the terracotta repaint took 16.3 seconds. The tool provided neither a model ID nor pricing. The server’s provider adapters were tested separately against controlled responses.

After resizing both generated frames to 960 × 720, the right wall started at x737 instead of x726 halfway down the frame. The raw repaint shifted at least one channel by more than 12 of 255 in 49,229 of 538,436 pixels outside the geometric mask (9.14%). The first generated frame matched 1,703 of 2,546 sampled guide edges. The second matched 1,644 of 2,958 globally and only 11 of 456 near the requested change. The verifier rejected that repaint. The client retains the plain room when generation fails.

On December 21 a furnished living room tested a denser scene with a trellis wall, checkerboard floor, sofa, framed print, floor lamp, plant and vase. An external image tool took 26.4 seconds to turn the fixed view into a photographic study. After scaling both views to 960 × 720, the server’s unmasked alignment check matched 15,142 of 15,907 sampled guide edges (95.2%). This single pass tests framing. It supplies no provider identity, billing data or evidence of dimensional accuracy.

Keep the plain preview available even when a photograph passes the edge check. The [vanity width check](008-reference-image-placement.md) shows why visual plausibility alone cannot establish scale.

## Consequences

### Positive

- Photographic results without building a large asset library first.
- Variations line up exactly, so a person sees only what changed.
- The operator can change compatible providers without changing the app.

### Negative

- Two render paths to maintain (client real-time and server photo).
- Generate photos on request to limit model time and API charges.
- The image model can still invent details inside the mask; the check catches gross errors only, and quality varies with the configured model.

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
- 2026 edit model comparisons (vendor blogs, unverified): <https://fuser.studio/articles/best-ai-image-editing-models>, <https://www.melter.ai/articles/best-ai-image-editing-models-2026>
