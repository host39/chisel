# ADR-006: Home Model and Floor Plan Intake

## Status

Proposed (recommended default from the #3 research; the owner may still change it)

## Context

Chisel starts from a floor plan and must produce a 3D home the person recognizes: the same rooms, the same relationships, the same basic layout ([requirements](../product/requirements.md)). Every later edit (a wall color, a sink from a photo, a new artwork) must land in the right room and keep the rest of the room as it was. The product has no manual editor; AI owns every edit.

Two families of approach exist.

- **Pixels as the source of truth.** Generate a room picture from the plan with an image model and keep editing that picture. This looks photorealistic quickly, but the model has no memory of the room: walls move, windows appear, and two views of the same room disagree.
- **A structured model as the source of truth.** Read the plan into walls, openings, rooms and objects with real units, build geometry from it, and derive every picture from that model.

Floor plan reading itself has moved in 2026. Fine-tuned vision language models such as FloorplanVLM report about 92.5% external-wall IoU on their FPBench-2K benchmark, while zero-shot frontier models get the topology right but the coordinates coarse (one 2026 study scores 0.81 at a 5% tolerance but 0.47 at 1.5%). Classic segmentation pipelines (CubiCasa5k-trained models, YOLO detectors) work on clean renders, but the common weights are trained on CubiCasa5k, which is non-commercial (CC BY-NC-SA 4.0), and Ultralytics YOLO is AGPL-3.0. Vector PDFs from architects can be read exactly, without a model.

## Decision

### Home Model as the Single Source of Truth

- Chisel keeps one structured **home model** per option (a saved look of the home, see [ADR-009](./009-ai-edit-loop-and-providers.md)): levels, walls (centerline, thickness, height), openings (doors, windows, with sill and head heights), rooms (polygon, name, type, floor and ceiling), fixed fixtures, furniture and decorations (placed objects), surface finishes (per wall face, floor, ceiling), lights and cameras. All lengths are in millimetres, all angles in degrees.
- Every picture, every 3D view and every AI edit is derived from or applied to this model. A rendered image is an output, never an input to the next edit.
- Every element carries **provenance and confidence**: where it came from (plan vector, plan raster, a person's answer, an AI edit, a default) and how sure the reader was. The confidence drives the uncertainty display below.
- The model is an immutable document per option (JSON on the wire, rows in Postgres on the server; schema owned by the domain layer). Edits are typed operations on it (see [ADR-009](./009-ai-edit-loop-and-providers.md)).

### Floor Plan Intake

- **Inputs.** Vector PDF or SVG, raster image (photo or scan of a plan, a screenshot from a listing), and, later, a room scan export (for example an Apple RoomPlan USDZ) when a person has one. Hand sketches are accepted as raster input and will usually land at low confidence.
- **Pipeline.**
  1. Vector input: read the paths and text directly; no model.
  2. Raster input: a vision model from the person's own AI connections ([ADR-009](./009-ai-edit-loop-and-providers.md)) reads walls, openings and room polygons into a strict JSON schema. Chisel runs no model itself; a better plan reader arrives by choosing a better model.
  3. A vision language model reads room names and dimension strings ("3.40 x 4.10", "11'2\"") and sets the scale. Without any dimension the scale comes from a standard interior door width (about 800 mm), and the scale is marked low confidence.
  4. Geometry cleanup in plain code: snap near-parallel walls, close gaps, merge duplicates, find room polygons from the wall graph, and check that each opening sits in a wall.
- **Uncertainty is shown, never hidden.** Elements below the confidence threshold are drawn differently (hatched or outlined) in the plan and the 3D view, and the intake ends with a short list of questions in plain language ("Is this a door or an opening?", "Which room is the kitchen?", "How long is this wall?"). The person answers by chat or by tapping a choice; there is still no drawing tool. A room with an unresolved critical question (unknown function, a missing wall) is not offered for photo rendering until it is answered or the person accepts the guess.
- **Defaults** where the plan is silent: ceiling height 2.7 m, wall thickness 100 mm inside and 200 mm outside, door height 2.1 m, window sill 0.9 m, all marked as defaults so the person can correct them in chat.
- **One level first.** Multi-level homes and stairs are a later issue.

### Accuracy Limits

- Expect the room topology to be right for typical apartment plans and wrong or uncertain for unusual ones (curved walls, split levels, open plans without labels).
- Dimensions are as good as the plan's own dimension strings; without them, expect errors of 5 to 15% in room size.
- Chisel shows a standing note that the model is a visual approximation, not a measured survey, and never states dimensions as guaranteed.

## Consequences

### Positive

- Room identity and layout stay stable across every edit and every view, which is the main thing the requirements ask for.
- Edits are small, reviewable diffs of a document, so options, undo and comparison come cheap.
- Plan reading improves as the person picks better models, without a change to Chisel.

### Negative

- A structured model needs a geometry layer (wall graph, room polygons, opening cuts) that the pixel approach does not.
- Odd plans need questions to the person, which adds a step before the first picture.

### Neutral

- The same home model feeds the live 3D view and the photo render ([ADR-007](./007-rendering-and-room-consistency.md)).

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Pixels as the source of truth (generate and re-edit room pictures) | Rooms drift between edits and views; no way to keep the layout or place an object in "this room" reliably |
| Bundle a CubiCasa5k-trained segmentation model | Chisel runs no model of its own; also, the weights are non-commercial and the common detector is AGPL-3.0 |
| Industry formats (IFC, full BIM) as the home model | Far more detail than a visual preview needs; Chisel is explicitly not a construction tool. IFC or glTF stay export formats |
| Let the person draw or trace the plan | The product promise is no drawing tools |

## References

- [Product requirements](../product/requirements.md) and [idea](../product/idea.md)
- FloorplanVLM and FPBench-2K: [arXiv 2602.06507](https://arxiv.org/abs/2602.06507)
- Floor plan vectorization readout study: [arXiv 2608.25608](https://arxiv.org/pdf/2608.25608) (date and figures not yet verified)
- archbuildai (YOLO plus vision language model, license notes): <https://github.com/nathanclearman/archbuildai>
- CubiCasa5k dataset license: CC BY-NC-SA 4.0
