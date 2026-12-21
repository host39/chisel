# Walkthrough study

This offline experiment for [issue #10](https://github.com/host39/chisel/issues/10) compares selecting a named room with walking through the same four-room home. [ADR-010](../../adr/010-walkthrough-and-immersive-navigation.md) records the decision and test limits. No production client imports this prototype.

## Run locally

From the repository root, use the project's Node and pnpm versions.

```sh
pnpm install --frozen-lockfile
node docs/research/walkthrough/build.mjs
```

Open `docs/research/walkthrough/dist/chisel-walkthrough.html` in a browser with WebGL 2. That one file includes the renderer, fonts, licenses, and synthetic home. It needs no server, credentials, network connection or headset. The build reuses the web workspace's pinned dependencies. Changing the room or paint leaves the study file untouched.

## Compare the two modes

1. Choose **Room Jumps**. Select **Bedroom** in the list, then **Guest bath**. The second selection goes straight to the basin camera.
2. Select **Bedroom** again, choose **Walk**, then follow **Living**, **Kitchen**, and **Guest bath** using the Doors buttons or the labels over visible openings. The floor plan tracks your position and heading. The room list remains a shortcut in both modes.
3. Drag to look and use the joystick to move. With a keyboard, use W A S D to move, arrow keys to look, R to reset the current room and 1 through 4 to jump. Try walking into the vanity or through the closed front door to check collision.
4. In the bathroom, switch between **Sage** and **Clay** on the right wall. The camera button downloads a PNG of the current 3D view without the controls.

For the action count, start from each room's fixed camera and visit each of the other three by its shortest route. Count one selection per direct jump or per adjacent door. Exclude resetting the start camera and choosing a mode. Stop on entry, even when the new viewpoint faces away from the fixture.

## Repeat the movement test

Keep the tab visible at a fixed size. Select **Run Frame Test** once to warm up, then record three runs. Stop Test or Escape cancels. The study restores your original viewpoint and mode afterward.

The route goes from Living into Bedroom, back through Living, then through Kitchen into Guest bath. The camera follows elapsed time at 1.45 m/s with a turn at each bend. The test uses the same collision and drawing code as manual movement. It reports room coverage, drawing buffer dimensions, elapsed time, callback intervals, mean rate and the nearest-rank 95th percentile interval. Record browser, device, graphics driver, viewport and pixel ratio with the results. A hidden tab, resizing or concurrent tasks can distort these numbers.

## Scope of the model

`plan.json` contains rooms, wall centerlines and openings in millimetres from the [validation spike](../../adr/007-rendering-and-room-consistency.md#validation-spike). Positive X points east and positive Z points south. The plan measures 7 × 5.6 m between exterior centerlines. The single level has three internal doors, a closed entrance and three windows. Eye height is 1.6 m. A 20 cm collision radius keeps the camera clear of walls and major furniture using steps of at most 4 cm.

The furnishings, lighting and materials illustrate scale and sightlines. The basin below the bathroom window uses the [reference dimensions](../../adr/008-reference-image-placement.md). This simplified scene cannot establish finish accuracy, building clearances or performance on a larger project.
