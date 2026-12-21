# Checking a Floor Plan

Open a home and choose **Import SVG** for a supported drawing. The browser reads the geometry locally. Only the resulting layout is saved. For scans, listing screenshots and printed plans, upload a floor plan image. When a vision model is available, check the provider name and choose **Read My Plan** to send that image. Reference photos stay separate.

## Single-Page PDFs

Choose an unlocked, single-page PDF up to 12 MiB. The browser uses a bundled PDF.js worker to render a JPEG with a 2,800-pixel long edge. Only the JPEG is uploaded. Annotations, interactive forms, unusual fonts and embedded images over 16 megapixels may be missing. Check the uploaded page before sending it for vision analysis. If it looks incomplete, upload a screenshot instead. A PDF follows the image-reading workflow.

## Vector Drawings

Use one level of rectangular rooms. Draw wall centerlines with horizontal and vertical SVG lines, stroked rectangles, polylines, polygons or straight paths using `M`, `L`, `H`, `V` and `Z`, including relative commands. Adjacent collinear segments can meet at a junction. Group translation, scaling and quarter turns work when the resulting walls follow the axes. Keep all coordinates numeric and place one text label inside each room.

Mark openings with short segments on a wall or across gaps using `data-kind="door"`, `data-kind="window"` or `data-kind="passage"`. Mark decorative groups with `data-kind="ignore"`. Curves, external assets, stylesheets and reused symbols require a screenshot. The reader accepts up to 2 MiB, 2,000 elements, 1,500 segments and 32 wall coordinates per axis.

Set `data-mm-per-unit` on the root SVG to specify real millimetres per drawing unit. Otherwise the reader estimates scale from separate dimension labels inside rooms such as `3.2 m × 4 m` or `10'6" x 12'0"`. It uses consistent dimensions first, then an 800 mm door. With neither, it tries millimetres or a typical 3 m room width. Estimates always require review.

## Reviewing the Result

Switch between **Plan** and **3D**. Select a room by name to check dimensions and openings. Drag the 3D view to rotate and pinch or scroll to zoom. The plan view works without WebGL.

Readings support up to 60 rectangular rooms. An image model can miss rooms, labels or openings even if the walls fit together. The server can join wall edges within 25 mm and mirror an opening onto the opposite face of a shared wall. These adjustments add a review question. Overlapping rooms, contradictory shared openings and dimensions outside supported bounds fail validation.

Check unresolved questions, uncertain rooms and estimated scale before editing or generating AI photos. The plain preview remains available. Choose **Accept Approximate Layout** to keep the current assumptions without a model call. To correct a reading, answer in your own words and choose **Preview Correction**. The named model receives the layout, questions and accumulated answers. Vision also receives the original plan image when still available. A replacement image is never substituted. Chat can review the layout without an image.

Review the new diagram, dimensions and openings. Add another clarification, discard the preview or choose **Accept Corrected Layout**. Only acceptance saves a separate layout with the answers and a link to the original option. Unsaved answers are lost if you leave the view. Earlier options retain their uncertainty and designs. For an existing design, select its original plan to start a correction. Changes to a room layout start a fresh comparison history.

Every preview approximates layout and scale. Never rely on it for construction or ordering.
