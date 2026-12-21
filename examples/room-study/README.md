# Four-Room Study

Try [plan.svg](./plan.svg) in Chisel to check room sizes, openings and saved options. The plan is an original, synthetic drawing for [the rendering study](../../docs/adr/007-rendering-and-room-consistency.md#validation-spike). For a ready-to-open home with saved options, try the [Bengaluru example](../bengaluru/README.md).

## Open the Visual Examples

Download this folder with its `assets` directory and open the HTML files in a browser. These examples work offline. They show recorded results and do not add furniture or photos to your account.

- [Independent review](./review.html) presents a randomized pair. For a recognition test, give each person the review and its assets before showing them the other examples. Ask them to work independently and save their anonymous result. Clear the page between people on a shared device.
- [Controlled bathroom comparison](./comparison.html) shows two finishes from a fixed Blender camera.
- [Bathroom server preview](./room.html) shows how an image model can change proportions in a server-rendered view.
- [Furnished living room](./living-room.html) shows furniture, patterns and decorations in a more detailed scene.

### Share the Review Alone

From the repository root, run `node examples/room-study/build-review.mjs` once to create `examples/room-study/Chisel-review.html`. Send only that file to each of three independent reviewers. Have each person open their copy in a browser and return the downloaded JSON separately. The form sends nothing over the network. The build refuses to overwrite an existing file.

## Try the Plan on Web and Android

1. Save [the SVG file](./plan.svg) to your device. On GitHub, choose **Download raw file**. Keep the `.svg` extension.
2. Open your Chisel web client or [run it locally](../../README.md#local-development). Sign in, choose **Start a New Home**, enter a name and choose **Create Home**. Leave the image upload empty.
3. Under **Your Floor Plan**, choose **Import SVG** and select `plan.svg`. The client reads the drawing locally and saves the layout to the server. This step needs no model connection.
4. Switch between **Plan** and **3D**. Select **Guest bath** and check for a north window and a south door. Choose **Room Preview** and set **Facing** to north.
5. On Android, [install the debug app and connect to the same HTTPS API](../../docs/android.md). Sign in with the same account and reopen the saved home. Check the same room sizes and options. To test importing directly on Android, create another home, tap **Import SVG** and select the file from Downloads.

The exterior wall centerlines span 7 × 5.6 m. The drawing specifies one millimetre per SVG unit. Expect three windows, three internal doors and one entrance. Each internal door appears in both adjoining rooms.

| Room | Width × depth | Openings |
| --- | --- | --- |
| Guest bath | 2.60 × 2.90 m | 2 |
| Bedroom | 4.40 × 2.90 m | 2 |
| Kitchen | 2.60 × 2.70 m | 2 |
| Living | 4.40 × 2.70 m | 4 |

## Try an Edit

With [chat configured](../../docs/env.md#ai-connections), select **Guest bath** and send one request at a time. Choose **Preview**, check the placement or color, then choose **Save Option** before the next request.

1. “Center a white sink under the north window, 576 mm wide and 454 mm deep.”
2. “Paint the north wall sage green.”
3. “Change only the north wall to warm terracotta.”

Open **Room Preview** facing north. Compare the two paint options using **Slider** or **Side by Side**. In **Living**, try “Give the west wall a sage and cream trellis.” See [finishes and decorations](../../docs/product/room-finishes.md) for other requests.

Check the named recipients before sending a request or choosing **Make AI Photo**. Model calls may cost money. The prompts are examples and results vary. The server can reject a misaligned image and keep the plain preview.

## Sources and Limits

The SVG supplies room geometry only. The controlled study used [published basin measurements](../../docs/adr/008-reference-image-placement.md) and a scripted fixture. The manufacturer’s product photo is not included. The photographic studies used a separate image tool. Check wall edges and apparent object sizes against the plain view.

A visual approximation, not a guarantee of size, fit, color or code compliance.

For a navigable version of the layout, see the [walkthrough source and build instructions](../../docs/research/walkthrough/README.md). Run the [build script](../../docs/research/walkthrough/build.mjs) from the repository root with `node docs/research/walkthrough/build.mjs` after installing dependencies. Open `docs/research/walkthrough/dist/chisel-walkthrough.html` in a WebGL 2 browser.
