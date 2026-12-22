# Bengaluru 4 BHK

Open a furnished apartment study with four bedrooms, two balconies and a garden. Compare two wall colours from the same living room camera. The saved pictures and plan work without an AI provider.

![Sage wall in the living and dining room with the garden balcony beyond](./living-b.png)

## Open a Copy

1. On web or Android, open **Your Homes** and choose **Try Bengaluru 4 BHK**. Each tap creates a separate editable home in your account. You can rename it in **Home Details**.
2. In **Living**, choose **Take A Photo Here** and face north. Choose **Compare With B** and use **Slider** or **Side By Side** to compare the ivory wall in Option A with the sage wall in Option B. **Show Plain Pictures** switches to the simpler geometric model.
3. Go back to the home, select **Main balcony** and take a photo facing north. Both options keep the same balcony. Choose **Whole Home** to find the second balcony beside Bedroom 1.
4. To test an edit, select **Living**. If the server has chat configured, try “Give the east wall a muted terracotta finish.” Check the proposal before saving a third option. With vision enabled, select the chair reference and try “Add this chair by the south wall in Living.” Check the disclosed recipients before sending. New model requests may incur charges.
5. Open the same home on another client using the same server and account. Delete the copy from **Home Details** when finished. Starting another copy leaves existing homes unchanged.

## Run on Your Server

Use the API and client from the same checkout. The server embeds the sample at build time. No SQL import, external image host or separate seed command is needed. The database stays empty of samples until someone requests a copy.

For a disposable local development database, follow the [prerequisites](../../README.md#local-development) and run these commands from the repository root.

```sh
make setup
make dev
```

Open <http://localhost:4000>. Local development can bypass authentication, in which case all testers share the local workspace. For a shared server, use [password sign-in](../../docs/env.md#enable-password-sign-in), [container deployment](../../docs/deployment-container.md) and [Android HTTPS setup](../../docs/android.md#connect-to-your-server). The client sends an empty authenticated `POST /projects/sample`. Each request creates one project, two linked options, four saved views and one chair reference in a single transaction.

## Plan and Source

This study uses room dimensions and relationships from SOBHA Neopolis, Panathur, Bengaluru, [Type A on page 2 of the developer's floor plans](https://www.sobha.com/wp-content/uploads/2023/09/SOBHA_Neopolis_Floorplan.pdf). SOBHA lists 2,481 sq ft super built-up and 1,617 sq ft carpet area. Read the [layout assumptions](./layout-notes.md) before interpreting dimensions.

![Independent schematic of the apartment](./plan.svg)

The [SVG](./plan.svg) is an original schematic. Import it in a blank home to test the plan reader alone. The one-click sample uses the [imported room geometry](./layout.json) and adds the saved pictures and options. The original brochure is linked above and is not distributed with Chisel.

## Image Studies

These are AI-generated illustrations. The scenery, furniture and finishes are imagined. The geometric model records the wall edits and openings. The staged furniture in the pictures is not a collection of individually editable 3D objects. Fine details may vary between images.

| File | Direction used to create the image |
| --- | --- |
| [Option A](./living-a.png) | Look north from the living and dining room. Use warm ivory plaster on the right, teak dining furniture, an oatmeal sofa, a cinnamon chair, sliding doors and an overcast Bengaluru skyline. |
| [Option B](./living-b.png) | Use A as the reference. Repaint only the east wall behind the sofa in muted sage. Keep framing, furnishings and light fixed. |
| [Main balcony](./balcony.png) | Step through the sliding doors and look north. Keep the woven chairs, round teak table, glass railing and garden edge. |
| [Chair reference](./reference.png) | Isolate the cinnamon lounge chair with curved teak arms and striped throw in a front three-quarter product view. |

A visual approximation, not a guarantee of size, fit, color or code compliance.
