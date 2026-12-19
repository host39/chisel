# Requirements

## The product

Chisel helps a person who cannot draw picture how their home could look before paying for fixtures, finishes or furniture. The user describes what they want and supplies references; the product's value is a convincing visualization of their own space, not a manual design editor or a tool for producing construction specifications.

## From floor plan to usable preview

- Start with a floor plan or map of the home. The product should produce a coherent 3D representation the user can recognize, with the same rooms, relationships and basic layout. If a material part of the plan is unclear, the experience should make uncertainty apparent rather than confidently swapping rooms or inventing critical layout details.
- Add a photo while asking to place something specific in a particular room. For example, recognize the sink in a reference image and show it in the requested room, at plausible scale and placement. The result should capture the intent of “this sink here” better than placing a generic object in an arbitrary room.
- Use chat or connected AI to request changes such as color, wall patterns, artwork, a new fixture or decorations. Keep the room recognizable across variations so the person can judge what changed. Photo and text inputs should be available in the in-product experience rather than requiring external tooling for ordinary design changes.

### Additional project details

- Use the Chisel repository. Accept a floor plan and build a coherent 3D version. Accept photos plus placement instructions, e.g. extract a specific sink from a reference image and render it at the correct spot. Support conversational changes to wall colors, patterns, art, decorations and individual rooms.
- Use a deployed server for high-quality rendering and project management, plus MCP for remote AI control. Provide in-app chat with configurable AI and photo uploads. Add skills, workflows and project context that help the AI deliver accurate edits. AI owns edits; there is no manual-editor requirement.

## Viewing and scope

- Present realistic previews on both mobile and desktop browsers, with a good phone app experience. No standalone desktop app or manual drawing tools are required. Explore a 3D walk-through or immersive AR/VR mode once the core room visualizations work; do not make immersive hardware a prerequisite.
- Leave the rendering approach open. Prioritize believable materials, lighting and placement for decision-making rather than prescribing a library. Make clear that a visual approximation is not a guarantee of real dimensions, fit, color or code compliance.

### Additional project details

- Deliver a desktop-friendly browser experience and mobile-friendly Android/iOS apps; no separate desktop app needed. Research how to represent and render persistent, plausible interiors before building; Three.js was an example, not a decision. Explore walk-through and optional 3D/AR/VR navigation, not a commitment for the first version.

## What to validate

Use one floor plan and a reference photo to recreate a room, place the requested fixture and show two wall treatments. The user can recognize the same room across versions and decide which design they prefer on both a phone and a larger screen.
