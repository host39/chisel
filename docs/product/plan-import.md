# Checking a Floor Plan

Open a home and choose **Import SVG** for a supported vector drawing. The browser reads the geometry locally. Only the resulting layout is saved. To use a JPEG or PNG, upload it as the floor plan. If the server has a vision connection, review its provider and model, then choose **Read My Plan**. This sends the floor plan to that connection. A reference image stays separate.

## Supported Drawings

The first vector reader handles one level of rectangular rooms. Use continuous, horizontal or vertical SVG `line` elements for wall centerlines. Place one `text` label inside each room. All coordinates must be numbers in one shared coordinate system. Transforms, embedded images and paths are unsupported. For a complex drawing, use a screenshot and a configured vision connection.

Overlay a shorter line on the wall for a door or window. Mark it with `data-kind="door"` or `data-kind="window"`. Set `data-mm-per-unit` on the root SVG to give real millimetres per drawing unit. Otherwise Chisel estimates scale from an 800 mm door, or assumes one millimetre per unit if there is no door.

## Reviewing the Result

Switch between **Plan** and **3D**. Select a room by name to check dimensions and openings. Drag the 3D view to rotate and pinch or scroll to zoom. The plan view works without WebGL. Each import saves another option so you can return to an earlier reading.

Check the highlighted rooms and any questions against the original. A model can miss rooms, labels or openings even if the walls fit together. The preview approximates layout and scale. Never rely on it for construction or ordering.
