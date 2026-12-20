# ADR-010: Walkthrough and Immersive Navigation

## Status

Proposed (feasibility decision from the #10 research; the owner may still change it). The browser prototype waits until core room review works (#4, #5, #7).

## Context

The requirements ask to explore a 3D walkthrough or an immersive AR or VR mode once core room visualization works, without making immersive hardware a prerequisite and without delaying core review. Issue #10 asks whether navigation should become a separate feature.

What exists in late 2026:

- **Browser walkthrough.** The live view in [ADR-007](./007-rendering-and-room-consistency.md) already holds the whole home as a 3D scene, so first-person movement (touch joysticks on phones, keys and mouse on larger screens, tap a door to go through) is controls and collision on top of it.
- **WebXR.** Works in Chrome on Android (AR and VR) and in the Meta Quest browser (VR). visionOS Safari has WebXR VR but not the AR module. iOS and iPadOS Safari have no WebXR.
- **Native AR viewers.** `<model-viewer>` opens a single object in the room around the person through Scene Viewer on Android and AR Quick Look (USDZ, generated on the fly) on iOS, at real size.
- **Gaussian splats and world models.** World Labs Marble generates explorable splat worlds that Spark renders in Three.js, with streaming level of detail. They look photographic while walking but are not editable as walls and surfaces.

## Decision

- **Navigation is a separate feature, after core review ships.** Core review stays camera-based (fixed cameras per room, photo view, comparison). No core screen needs a walkthrough or a headset.
- **First: browser walkthrough** on the live view, the same on phone and desktop, inside the browser and the [Android WebView](./011-android-client.md). Eye height 1.6 m, collision with walls, doors as portals, a minimap from the home model. The photo view stays one tap away from any spot ("make a photo from here" saves a camera).
- **Second: "see this object in my room" AR** with `<model-viewer>` for placed objects from [ADR-008](./008-reference-image-placement.md): Scene Viewer on Android, Quick Look on iOS. This is cheap and works on most phones, unlike full-room AR.
- **Third, optional: VR walkthrough** through WebXR on headsets that support it (Quest, Android with a viewer, visionOS), same scene, same controls code.
- **Not planned:** full-room AR overlay on the real home (needs tracking of the real room and alignment; low value for a home not yet built or changed) and native ARKit or ARCore apps.
- **Watch:** splat or world-model walkthroughs generated from the photo view, once they can be kept in line with the home model.

### Prototype and Exit Criteria

The prototype is a walkthrough of the validation spike's home in the browser. It becomes a feature if people find the room they are thinking of faster than with the room list and fixed cameras, and it runs at 30 frames per second or better on a mid-range phone from 2023. Otherwise navigation stays limited to room-to-room camera jumps.

### Unverified

- Whether the Android System WebView used by Chisel exposes WebXR (Chrome does; the WebView may not). If not, the Android app opens VR in Chrome.
- Whether AR Quick Look opens from a USDZ link inside the iOS Tauri web view, or needs a small native plugin.

## Consequences

### Positive

- Core review is never blocked on navigation or hardware.
- Most of the work reuses the live view scene; object AR reuses the placed meshes.

### Negative

- Real-time walking shows the live render, not the photo quality; people may judge finishes on the weaker picture. The photo shortcut and the standing approximation note reduce this.

### Neutral

- iPhone users get object AR but no WebXR walkthrough in VR.

## Alternatives Considered

| Alternative | Why rejected |
| --- | --- |
| Make the walkthrough the main review mode | Weaker picture than the photo view and heavier on phones; delays the core |
| Native AR apps per platform | Contradicts one web app across shells; much more code for little gain |
| Full-room AR overlay | Needs real-room tracking and alignment; not useful before the space changes |

## References

- WebXR on visionOS and iOS (Apple developer forums): <https://developer.apple.com/forums/thread/743655>, <https://developer.apple.com/forums/thread/826845>
- `<model-viewer>` USDZ generation: <https://www.khronos.org/news/permalink/model-viewer-1.7-released-with-auto-generation-of-usdz-on-the-fly>
- AR Quick Look: <https://developer.apple.com/augmented-reality/quick-look/>
- World Labs Marble exports and Spark: <https://www.worldlabs.ai/blog/bigger-better-worlds>
