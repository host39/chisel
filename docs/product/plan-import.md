# Checking a Floor Plan

Choose **Start A New Home** and add your floor plan. The browser reads a supported SVG drawing locally and saves only the resulting layout. For scans, listing screenshots and printed plans, choose an image. When a vision model is available, check the provider name and choose **Read My Plan** to send that image. Reference photos stay separate. **Replace Plan** on the check page takes another drawing or image.

## Single-Page PDFs

Choose an unlocked, single-page PDF up to 12 MiB. The browser uses a bundled PDF.js worker to render a JPEG with a 2,800-pixel long edge. Only the JPEG is uploaded. Annotations, interactive forms, unusual fonts and embedded images over 16 megapixels may be missing. Check the uploaded page before sending it for vision analysis. If it looks incomplete, upload a screenshot instead. A PDF follows the image-reading workflow.

## Vector Drawings

Use one level of rectangular rooms. Draw wall centerlines with horizontal and vertical SVG lines, stroked rectangles, polylines, polygons or straight paths using `M`, `L`, `H`, `V` and `Z`, including relative commands. Adjacent collinear segments can meet at a junction. Group translation, scaling and quarter turns work when the resulting walls follow the axes. Keep all coordinates numeric and place one text label inside each room.

Mark openings with short segments on a wall or across gaps using `data-kind="door"`, `data-kind="window"` or `data-kind="passage"`. Mark decorative groups with `data-kind="ignore"`. Curves, external assets, stylesheets and reused symbols require a screenshot. The reader accepts up to 2 MiB, 2,000 elements, 1,500 segments and 32 wall coordinates per axis.

Set `data-mm-per-unit` on the root SVG to specify real millimetres per drawing unit. Otherwise the reader estimates scale from separate dimension labels inside rooms such as `3.2 m × 4 m` or `10'6" x 12'0"`. It uses consistent dimensions first, then an 800 mm door. With neither, it tries millimetres or a typical 3 m room width. Estimates always require review.

## Reviewing the Result

A new reading opens **Let’s Check Your Plan**. Compare the 3D home with your drawing. Drag to rotate and pinch or scroll to zoom. A device without WebGL shows a flat plan instead. Rooms the reader is unsure about are hatched and numbered. Each number matches a note with one question.

Readings support up to 60 rectangular rooms. An image model can miss rooms, labels or openings even if the walls fit together. The server can join wall edges within 25 mm and mirror an opening onto the opposite face of a shared wall. These adjustments add a review question. Overlapping rooms, contradictory shared openings and dimensions outside supported bounds fail validation.

- **What is this room?** Tap a suggestion or type a name. This makes no model call.
- **How wide is this room?** Appears while the scale is a guess. Keep the width or choose **Type The Length**, for example `4.65 m` or `465 cm`. The whole home scales with it, without a model call.
- **Any other question.** **Keep As Read** accepts the reading. **Type An Answer** sends your answer to the named model with the layout, the questions and your earlier answers. Vision also receives the original plan image when it is still available. A replacement image is never substituted. Chat can review the layout without an image.
- **Anything Else To Fix?** Describe another mistake in your own words and choose **Show The Correction**.

**Build My Home** saves the checked layout as a new option that remembers the original reading. **Keep My Guesses** saves it with the remaining assumptions and makes no model call. **Skip For Now** opens the home as it was read, and the numbered rooms stay marked. Unsaved answers are lost if you leave the page.

To correct a home later, choose **See All** beside the options, then **Correct The Plan**. A corrected layout starts a fresh comparison history. Earlier options keep their designs.

Every preview approximates layout and scale. Never rely on it for construction or ordering.
