# ADR-008: Reference Image Placement

## Status

Proposed (recommended default from the #3 research; the owner may still change it)

## Context

A person adds a photo and asks to place something specific from it ("this sink, in the guest bathroom, under the window"). The requirements want the result to capture "this sink here" better than a generic object in an arbitrary room: the right object, the right room, a plausible scale and placement.

Three pieces are needed: find the object in the photo, give it a size and a shape the home model can hold, and make it look like the photo in the final picture.

Chisel is provider agnostic and runs no model itself ([ADR-009](./009-ai-edit-loop-and-providers.md)), so each piece must work through the AI roles configured on the server: vision chat models (which can name an object and give its bounding box) and image models (which take extra reference images and keep their look). Specialist tools exist (promptable segmentation such as SAM 3, single-image to 3D such as TRELLIS.2), but they have no common provider API, so Chisel does not depend on them.

## Decision

### Pipeline

1. **Identify.** The configured vision model reads the request and the photo, names the object ("undermount sink, white ceramic") and returns its bounding box. If the photo holds several candidates, the person picks one by tapping, not drawing. The crop of that box is kept as the reference cutout.
2. **Size.** The size comes from, in order: dimensions the person states, dimensions in a product page or label the person pasted, then a category prior (a table of typical sizes per object category, for example a bathroom sink basin 500 to 600 mm wide) refined by a vision language model's estimate. The chosen size and its source are shown, and the person can correct it in chat.
3. **Shape.** A parametric proxy of the category (a basin for a sink, a cylinder for a lamp, a box for a cabinet) is built in plain code at the size from step 2, with the photo's dominant colors for the live view. The proxy fixes position, scale, shadow and occlusion; it does not need to look like the photo.
4. **Place.** The assistant places the object with a typed edit operation ([ADR-009](./009-ai-edit-loop-and-providers.md)): target room, anchor (floor, wall, counter, ceiling), offset and rotation. Placement rules in plain code keep it out of walls and doors, on its support surface and at a plausible height for its category (a sink rim about 850 mm). If the room or spot is ambiguous, the assistant asks.
5. **Look.** The photo pass ([ADR-007](./007-rendering-and-room-consistency.md)) inpaints the object's mask with the reference cutout as an extra image input, so the final picture keeps the photo's material and details while the proxy fixes where it sits and how big it is.

### Later

- If image to 3D becomes reachable through a common provider API, a generated mesh can replace the parametric proxy for better silhouettes and AR ([ADR-010](./010-walkthrough-and-immersive-navigation.md)). Until then Chisel bundles no such model.

### Accuracy Limits

- Scale is right when a person gives a dimension and plausible otherwise; it is never stated as exact.
- The proxy is only a stand-in shape; the photo view carries the look. It is good enough for placement and shadows, not for fit checks.
- Shiny, transparent and very thin objects (glass shelves, chrome taps, pendant wires) are the weakest cases for image models.
- A product photo with a studio background works much better than a photo of a cluttered showroom.

### Controlled placement check (issue #12, December 20, 2026)

The reference was the manufacturer's [three-quarter view of a white drop-in basin](https://www.kohler.com/en/products/bathroom-sinks/shop-bathroom-sinks/cimarron-drop-in-bathroom-sink-with-8-widespread-faucet-holes-2351-8). The [dimension sheet, page 3](https://techcomm.kohler.com/techcomm/pdf/K-2351-8_spec_US-CA_Kohler_en.pdf) gives a width of 576 mm, depth of 454 mm and height of 194 mm.

The test used those dimensions as explicit inputs. The measured proxy bounds matched each axis to the nearest millimetre. The window midpoint from the plan set the horizontal placement on the bathroom counter. This checks unit conversion and placement with known dimensions. An illustrative 550 mm width prior would undersize this basin by 26 mm (4.5%).

The photographic pass kept a white drop-in basin beneath the window and three faucet positions. Its rim and bowl are approximate.

### Blind visual estimate (December 21, 2026)

A fresh AI reviewer received only the 1200 × 1200 reference image and a request for the visible rim bounds and physical dimensions. It assumed 203 mm between the outer faucet holes. The estimate was 560 ± 40 mm wide and 420 ± 45 mm deep. Compared with the published dimensions, the point estimates were low by 16 mm (2.8%) and 34 mm (7.5%). The ranges are the reviewer's judgments. A different faucet spacing would change the scale.

An AI reviewer who already knew the published dimensions marked the rim separately. The fresh reviewer had no access to that annotation. Both reported the same rectangle from (349, 484) inclusive to (852, 756) exclusive, measured from the top left and excluding the cast shadow. That gives an intersection over union of 1.00 for this one image. Both reviewers used the same model family. Their agreement provides no independent ground truth or measure of general detection accuracy.

This exercise used visual inspection outside Chisel. A blinded run through a configured vision service and independent human annotation are still needed to evaluate the production path. Ask for a measured dimension before relying on scale.

### Projected Width Check

In the second server-preview trial, the wooden vanity under the basin covered 125 of 960 columns in the plain view at row 520. In the first generated view it covered 233 of 1,448 columns at row 782. The measurements use the dark wood against the light wall near the middle of the cabinet. The apparent width grew by about 24% relative to the frame, even though the window and basin stayed in the expected area. This measures a projection change. It cannot determine the physical width of the sink. Keep measured inputs in the underlying option and verify fit independently.

## Consequences

### Positive

- "This sink here" becomes a real object in the home model with a room, a position and a size, so later edits and other camera views keep it.
- The final picture still looks like the reference, not a generic sink.

### Negative

- A category size table and a set of parametric proxies have to be written and kept.
- The live view shows a stand-in shape, not the real object, until a photo is made.

### Neutral

- Works with any vision and image model the person connects.

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Paste the object into the picture with an image model only | No size or position in the home model; the object drifts or disappears in the next view |
| Retrieve a similar model from a furniture catalog | Loses "this exact sink"; catalogs with open licenses are small. Kept as a fallback idea |
| Ask the person to measure and draw the object | Against the no-drawing promise |
| Bundle SAM 3 and an image to 3D model on the server | The operator supplies vision and image services, so Chisel needs no GPU |

## References

- Single-image to 3D tools in 2026 (secondary guide): <https://builderai.tools/blog/single-image-to-3d-model-pipeline-2026>
- Unravel, an interactive 3D scene from a single image: [arXiv 2610.16146](https://arxiv.org/pdf/2610.16146)
