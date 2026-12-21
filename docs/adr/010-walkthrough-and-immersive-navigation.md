# ADR-010: Walkthrough and Immersive Navigation

## Status

Research complete for #10. Retain fixed room cameras in core review. Keep walking as a separate experiment pending human and physical device evidence. The owner may revisit this decision.

## Context

A homeowner might want to see the sightline between rooms or judge an object's scale. A different task is finding a known room to compare finishes. The latter is central to Chisel's review loop. Neither review nor editing can depend on immersive hardware.

## Decision

Keep room selection, fixed cameras and photo comparison in core review. A browser walkthrough is technically feasible, but there is no evidence it speeds up finding a room. Keep the [offline study](../research/walkthrough/README.md) outside the web and [Android](./011-android-client.md) applications. Do not add a production route, XR dependency or device permission.

### Browser experiment

On December 21, 2026 the study reconstructed the four rooms, six wall centerlines and seven openings of the synthetic [validation home](./007-rendering-and-room-consistency.md#validation-spike). It used a 1.6 m eye height, collision against walls and major furnishings, a live floor plan and three internal door portals. Fixed room jumps used the same scene, wall finishes and viewport. The study also allowed a snapshot of the current view.

For each of 12 ordered pairs of distinct rooms, automated checks started at the same fixed camera and ended on entering the target room. A known target took one list selection. Following the shortest path through labeled doors took one selection for six pairs, two for four pairs and three for two pairs. That is 20 door selections against 12 direct jumps, or 1.67 against 1.00 per trip. Both modes allow direct selection. This comparison isolates door navigation and excludes time spent looking around, walking freely or recognizing a room. It cannot establish how fast people find rooms.

The frame test followed a timed route through all four rooms, including the return through the bedroom door. After one warm-up per viewport, three runs each covered all four rooms. The table shows animation callbacks per second and the median of each run's 95th percentile frame interval.

| Chromium viewport | Drawing buffer | Three runs (fps) | Median fps | Median p95 interval |
| --- | --- | --- | --- | --- |
| Desktop 1440 × 900 | 1051 × 824 | 4.7, 7.3, 7.3 | 7.3 | 283.3 ms |
| Touch emulation 390 × 844 | 390 × 464 | 22.1, 26.6, 20.4 | 22.1 | 83.3 ms |

Both used the same shared Linux host, headless Chromium 156.0.8078.79, SwiftShader software WebGL 2 and a pixel ratio of 1. Touch emulation drew fewer pixels. Concurrent work and software rendering limit comparisons. The browser loaded the bundled HTML into an offline page. The tests covered keyboard movement, touch steering, portals, room selection, wall changes and PNG export. No physical phone, headset or human usability study was available. These callback rates cannot predict Android WebView or headset performance.

### What would change the decision

Both gates remain open. First, people must find named rooms faster with walking available than with the room list and fixed cameras alone. Counterbalance mode order and room pairs, keep the same map and starting views, time correct arrivals and record incorrect entries. Separately ask whether the route helped explain a sightline. Second, repeat the movement test on a physical 2023 mid-range Android phone at its normal pixel ratio and verify at least 30 fps during sustained movement. Check browser and app WebView separately. Retain direct jumps even if both gates pass.

### Hardware alternatives

| Option | Review task | Decision |
| --- | --- | --- |
| Browser walking | Explore sightlines between rooms with touch or keyboard | Keep the prototype available for research. Use the editable live scene if the gates pass. |
| Object AR | Inspect a [placed object's](./008-reference-image-placement.md) scale in an existing room | Defer to a separate opt-in test with a dimensioned model on a compatible Android device using Scene Viewer. Preserve a regular 3D fallback. |
| Full-room AR | Overlay a proposed design on the existing home | Defer. Tracking, alignment and camera access add cost and provide limited value before the home exists. |
| WebXR VR | Inspect scale and sightlines in a headset | Defer. Require a supported immersive session, suitable controls, a comfort study and device-specific frame tests. Android WebView support is unverified. |

This comparison covers feasibility only. iOS remains human-blocked. No native AR client or headset-specific workflow is planned.

## Consequences

The default path stays available without tracking hardware, motion controls or camera permission. People can still compare the same view across options. The experiment illustrates approximate geometry and materials. Walking exposes simplified details and cannot replace a finish comparison. Generated splat worlds remain an alternative if they can track edits to the underlying model reliably.

## References

- [Scene Viewer on Android](https://developers.google.com/ar/develop/scene-viewer)
- [WebXR session support detection](https://developer.mozilla.org/en-US/docs/Web/API/XRSystem/isSessionSupported)
- [World Labs Marble exports and Spark](https://www.worldlabs.ai/blog/bigger-better-worlds)
