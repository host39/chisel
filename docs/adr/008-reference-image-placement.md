# ADR-008: Reference Image Placement

## Status

Proposed (recommended default from the #3 research; the owner may still change it)

## Context

A person adds a photo and asks to place something specific from it ("this sink, in the guest bathroom, under the window"). The requirements want the result to capture "this sink here" better than a generic object in an arbitrary room: the right object, the right room, a plausible scale and placement.

Three pieces are needed: find the object in the photo, give it a size and a shape the home model can hold, and make it look like the photo in the final picture.

In 2026 each piece has usable open tools. Promptable segmentation (Meta's SAM 3) cuts an object out of a photo from a word or a tap. Single-image to 3D models (TRELLIS.2 under MIT, Hunyuan3D 2.x under a Tencent license that excludes the EU, UK and South Korea and caps monthly users, SAM 3D Objects under Meta's SAM License) turn the cutout into a textured mesh in seconds to a minute on a 24 GB GPU. Multi-image edit models take the reference photo as an extra input and keep its look.

## Decision

### Pipeline

1. **Identify.** The assistant reads the request and the photo and names the object ("undermount sink, white ceramic"). SAM 3 (or a hosted equivalent) segments it; if the photo holds several candidates, the person picks one by tapping, not drawing.
2. **Size.** The size comes from, in order: dimensions the person states, dimensions in a product page or label the person pasted, then a category prior (a table of typical sizes per object category, for example a bathroom sink basin 500 to 600 mm wide) refined by a vision language model's estimate. The chosen size and its source are shown, and the person can correct it in chat.
3. **Shape.** An image to 3D model makes a proxy mesh from the cutout. The mesh is scaled to the size from step 2, simplified for the live view and stored as an asset of the design. When generation fails or the license or GPU is unavailable, a parametric stand-in of the category (a box sink, a cylinder lamp) with the photo's dominant colors is used instead.
4. **Place.** The assistant places the object with a typed edit operation ([ADR-009](./009-ai-edit-loop-and-providers.md)): target room, anchor (floor, wall, counter, ceiling), offset and rotation. Placement rules in plain code keep it out of walls and doors, on its support surface and at a plausible height for its category (a sink rim about 850 mm). If the room or spot is ambiguous, the assistant asks.
5. **Look.** The photo pass ([ADR-007](./007-rendering-and-room-consistency.md)) inpaints the object's mask with the reference cutout as an extra image input, so the final picture keeps the photo's material and details while the proxy mesh fixes position, scale, shadow and occlusion.

### Licenses

- Default self-hosted stack: SAM 3 (SAM License), TRELLIS.2 (MIT code and weights; its DINOv3 encoder has its own license to check).
- Hunyuan3D is not in a default install because of its regional exclusions and user cap.
- Hosted image to 3D services are adapters behind the same port.

### Accuracy Limits

- Scale is right when a person gives a dimension and plausible otherwise; it is never stated as exact.
- The proxy mesh is accurate in the visible silhouette and guessed on the hidden sides; it is good enough for placement and shadows, not for fit checks.
- Shiny, transparent and very thin objects (glass shelves, chrome taps, pendant wires) are the weakest cases for both segmentation and 3D generation.
- A product photo with a studio background works much better than a photo of a cluttered showroom.

## Consequences

### Positive

- "This sink here" becomes a real object in the home model with a room, a position and a size, so later edits and other camera views keep it.
- The final picture still looks like the reference, not a generic sink.

### Negative

- Needs a GPU (or hosted services) for segmentation and 3D generation.
- A category size table has to be written and kept.

### Neutral

- Generated meshes can later feed AR "see it in my room" ([ADR-010](./010-walkthrough-and-immersive-navigation.md)).

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Paste the object into the picture with an image model only | No size or position in the home model; the object drifts or disappears in the next view |
| Retrieve a similar model from a furniture catalog | Loses "this exact sink"; catalogs with open licenses are small. Kept as a fallback idea |
| Ask the person to measure and draw the object | Against the no-drawing promise |

## References

- TRELLIS.2, Hunyuan3D and SAM 3D Objects licenses (secondary guide, verify against model cards): <https://builderai.tools/blog/single-image-to-3d-model-pipeline-2026>
- Hunyuan3D 2.1: [arXiv 2506.15442](https://arxiv.org/pdf/2506.15442)
- Unravel, an interactive 3D scene from a single image: [arXiv 2610.16146](https://arxiv.org/pdf/2610.16146)
