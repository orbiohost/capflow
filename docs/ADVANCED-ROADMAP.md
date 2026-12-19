# Framity Advanced mode: roadmap to After Effects–level motion tools

Written 18 Dec 2026, after fixing the canvas align bar, pre-comp editing and the phone playhead.
Each phase below is sized so one AI coding session can build it, test it in the browser and commit it.
Rule for every phase: keep Basic mode, low-end devices and the MCP connector working. Anything a
person can do with the mouse, the AI connector (`server/shared/src/studio/*`) must be able to do too.

---

## Built since this plan was written (18 Dec 2026)

Where a phase below overlaps with this list, the list is right and the phase text is history.

| Built | Where |
|---|---|
| Shared compositions: `doc.comps`, every use follows an edit, drag from the Media panel, rename in one place (Phase 0, steps 1 and 3) | `server/shared/src/studio/comps.js`, `scope.js`, `panels/Compositions.jsx` |
| Shape operators: round corners, zig zag, pucker & bloat, twist, wiggle paths, offset paths, dashes, taper (Phase 1, steps 3 to 5). One stack per shape; groups and merge paths are still to do | `engine/shapePath.js`, `engine/shapeOps.js`, `SHAPE_OPERATORS` in `model.js` |
| Text on an arc, circle or wave (part of Phase 2, step 2). Any mask or drawn path as the curve is still to do | `engine/textPath.js` |
| Pencil: freehand lines become editable curves (Phase 3, step 1) | `drawing.js`, `engine/freehand.js`, `CanvasToolBar.jsx` |
| Two-bone limbs with a controller, and a ready-made character that stands, waves, walks or jumps (Phase 4, part of steps 1 to 3 and 6) | `server/shared/src/studio/rig.js`, `limbTurn` in `layerMath.js` |
| The AI connector can do all of it, and edit inside a composition with `comp_id` (Phase 6) | `server/api/src/lib/mcp/compTools.js` |

Next in line: shape groups with merge paths, shapes from text, onion skin, mesh skinning, lip-sync,
per-character 3D text, comp settings per pre-comp.

---

## What Capflow already has (don't rebuild these)

| Area | Already there | Where |
|---|---|---|
| Layers & comps | Layers = clips, track order = stacking, parenting, track mattes, shy/solo/lock/guide, pre-comps (compound clips) nested to any depth, Essential Graphics / MOGRT templates | `advanced/comp.js`, `essentials.js` |
| Keyframes | Graph editor (value/speed), keyframe velocity, easing assistants, wiggler, smoother, sequence layers, time reverse, time remap | `advanced/GraphEditor.jsx`, `assistants.js` |
| Expressions & scripts | JS expressions with AE-style paths, expression controls, script panel | `engine/expressions.js`, `advanced/scripting.js` |
| Shapes | 10 parametric shapes + pen-tool vector paths, gradient fills, **Trim Paths**, **Repeater** | `engine/draw.js`, `engine/shapeOps.js` |
| Text | Text animators with range/wiggly/expression selectors, presets, Hindi shaping | `engine/textAnimator.js`, `TextAnimators.jsx` |
| Distortion | Puppet pins (position / starch / bend) | `engine/gfx/puppet.js` |
| Paint | Brush / eraser / clone strokes on a layer | `engine/paint.js` |
| 3D | Cameras, lights, 3D layers, extrusion, materials, 3D camera tracker | `engine/three/`, `advanced/camtrack.js` |
| Tracking & AI | Point/mask tracking, subject cut-out, face morph | `advanced/tracking.js`, `engine/subjectCutout.js` |
| Output | Render queue, RAM preview (on Enter only) | `advanced/renderQueue.js`, `engine/ramPreview.js` |
| AI | MCP connector: AI can draw, animate, work in layers, review | `agent/`, `server/shared/src/studio/` |

So the gaps are mostly **depth** (more operators, more selectors) and **character work** (rigging,
drawing), not missing basics.

---

## Phase 0 — finish the pre-comp work (small, do first)

Done today: open/rename/precompose works the same in Basic and Advanced, nested layers are
editable in the Inspector and on the canvas, pre-comps show in the Media panel, crumbs no longer overlap.

Still to do:
1. **Shared comps (AE "instances").** Today every pre-comp clip holds its own copy (`clip.nested`).
   After Effects has one comp used many times. Add `doc.comps = { [compId]: { name, tracks, clips, w, h, fps, duration } }`
   and let a compound clip point at it with `clip.compId`; keep `clip.nested` readable for old projects
   (migrate on load in `projectFile.js`). Edit once → every use updates. Duplicate in the Media panel
   then means "new use", and "Duplicate comp" makes a real copy.
2. **Comp settings per pre-comp**: own size, frame rate, duration and background (AE Composition Settings).
   `CompSettings.jsx` already exists for the project; reuse it for `compPath.length > 0`.
3. **Drag a comp from the Media panel to the timeline** (needs step 1).
4. **Collapse transformations** switch for pre-comps (render nested vector layers at full sharpness).
5. Basic timeline keyframe lane (`components/ClipKeys.jsx`) still looks clips up only at the top level;
   switch it to `findClip()` from `scope.js` when Basic mode ever shows nested clips.

Acceptance: make a pre-comp, use it 3×, change a text inside once, all 3 update; undo restores all 3.

---

## Phase 1 — Shape layers like After Effects

Goal: one shape layer holds **groups** of paths, each with its own fills, strokes and operators, in a stack.

Data model (new, keep the old `clip.shape` working by converting it to one group on load):
```js
clip.shapeTree = [
  { id, type: 'group', name, transform: { x, y, scale, rotation, opacity, ax, ay }, items: [
    { id, type: 'rect' | 'ellipse' | 'star' | 'path', ...params },     // paths
    { id, type: 'mergePaths', mode: 'add' | 'subtract' | 'intersect' | 'exclude' },
    { id, type: 'offsetPaths', amount, join: 'miter' | 'round' | 'bevel' },
    { id, type: 'zigZag', size, ridges, points: 'corner' | 'smooth' },
    { id, type: 'wiggle', size, detail, speed, seed },
    { id, type: 'pucker', amount },      // pucker & bloat
    { id, type: 'roundCorners', radius },
    { id, type: 'twist', angle },
    { id, type: 'trim', start, end, offset, mode: 'simultaneous' | 'individual' },
    { id, type: 'repeater', copies, offset, transform },
    { id, type: 'fill', paint, rule: 'nonzero' | 'evenodd', opacity, blend },
    { id, type: 'stroke', paint, width, join, cap, dashes: [], taper: { start, end }, wave: { amount, units, phase } },
  ]},
]
```
Every numeric param is keyframeable through the existing `keyframes` map with keys like
`shape.<itemId>.<param>`.

Build steps:
1. Geometry core in `server/shared/src/studio/shapeGeom.js` (pure JS, no DOM): bezier path type,
   flatten, length, point-at-length. Move the `Flattener` from `engine/shapeOps.js` here.
2. Boolean ops (Merge Paths): use **paper.js** (`PathItem.unite/subtract/intersect/exclude`) — MIT,
   works in a worker — or `clipper2` (wasm) for speed on low-end devices. Cache results per frame
   key so static shapes are computed once.
3. Offset Paths: Clipper offset (handles miter/round/bevel joins).
4. Zig Zag, Wiggle Paths, Pucker & Bloat, Round Corners, Twist: plain math on the flattened points.
5. Strokes: dashes, taper and wave (draw as a filled outline polygon).
6. UI: in the layer timeline twirl-down show **Contents › Group › items** like AE; an **Add ▸** menu
   (Rectangle, Ellipse, Polystar, Path, Fill, Stroke, Gradient Fill/Stroke, Merge Paths, Offset Paths,
   Pucker & Bloat, Repeater, Round Corners, Trim Paths, Twist, Wiggle Paths, Zig Zag, Group).
7. Canvas: select a single path inside the layer and edit its points with the existing pen-tool handles.
8. Convert: "Create shapes from text" (glyph outlines via `opentype.js`) and "Create shapes from vector
   layer" (SVG import → shapeTree).
9. Lottie export of shape layers (the Lottie format has all of these operators), so shapes made here
   can leave Capflow.

Acceptance: a logo made of 3 groups with merge paths, animated trim + wiggle, plays at 60 fps at
1080p on a mid phone; exports identically.

---

## Phase 2 — Text, the AE way

Already: animators and selectors. Add:
1. **Per-character 3D** toggle: characters get z position and x/y rotation (draw each glyph through
   the existing three.js pipeline only when the toggle is on; 2D path stays fast).
2. **Text on a path** (Path Options): pick a mask or shape path; first/last margin, perpendicular,
   force alignment, reverse. Uses `shapeGeom` point-at-length from Phase 1.
3. More animator properties: tracking, line spacing, character offset/value (scramble), skew,
   fill/stroke hue/saturation/brightness, blur, **variable-font axes** (weight/width animate).
4. Selector extras: "Based on" words/lines/characters excluding spaces, smoothness, ease high/low,
   random order + seed (check what `textAnimator.js` covers before adding).
5. **Source Text keyframes** (hold keyframes that change the words) and a text-from-data option
   (CSV/JSON in `advanced/data.js`).
6. Paragraph text boxes with justification and hyphenation off for Hindi.

Acceptance: "typewriter + per-character 3D bow" and "text along a curved path" presets work in Hindi and English.

---

## Phase 3 — Draw your own characters (vector drawing workspace)

1. **Brush that makes vectors**: freehand strokes become smoothed bezier paths (simplify with
   Ramer–Douglas–Peucker + curve fitting) on a shape layer, pressure → stroke taper. Works with pen,
   mouse and finger.
2. Tools: pencil, brush, eraser (boolean subtract), paint bucket (closed-region fill), shape builder,
   eyedropper, smooth/simplify slider, symmetry (mirror) drawing.
3. Onion skin for frame-by-frame drawing (previous/next 2 frames tinted), with a
   **Draw on new keyframe** mode: each drawn frame is a hold keyframe of the shape tree.
4. Layers panel inside a character pre-comp (head, torso, arm_upper_L, …) with naming helpers.
5. Import: SVG, PSD/AI layers (via `ag-psd` for PSD) → one layer each, pivots at layer centers.

---

## Phase 4 — Character rigging (bones + IK)

Model it on Rive / Duik: a **rig** lives in a character pre-comp.
```js
comp.rig = {
  bones: [{ id, name, parentId, x, y, length, angle, layerIds: [] }],
  ik: [{ id, endBoneId, chainLength: 2, targetId /* a null layer */, bendDir: 1 | -1, strength }],
  constraints: [{ type: 'aim' | 'distance' | 'rotation', ... }],
  meshes: [{ layerId, vertices, triangles, weights: [[boneId, w], …] }],   // optional skinning
}
```
1. **Bones tool** on the canvas: click-drag to draw a chain; bind layers to bones (rigid) — reuses
   parenting, so the renderer needs nothing new for v1.
2. **2-bone IK solver** (analytic, law of cosines) for arms/legs, FK/IK blend by `strength`; then a
   CCD/FABRIK solver for longer chains (tails). Pure JS in `server/shared/src/studio/rig.js` so the
   MCP connector can pose characters too.
3. Controllers: IK targets are null layers with keyframes; "Auto-rig biped" preset makes a standard
   skeleton and controllers in one click.
4. **Mesh deform / skinning**: triangulate a layer (Delaunay, e.g. `delaunator`), weight vertices to
   bones (auto by distance + paint weights), draw with WebGL. Extends the existing puppet-pin mesh.
5. Secondary motion: spring/jiggle bones (hair, tail), auto-blink and auto-lip-sync (mouth shapes
   switched by the speech transcript we already have: phonemes → mouth layer).
6. Walk cycle generator for rigged bipeds (Duik "Walk Cycle" style: speed, stride, bounce).
7. Pose library: save/apply poses; mirror pose left↔right.

Acceptance: draw a simple character in Phase 3 tools, auto-rig it, drag a hand target and the arm
bends correctly, apply a walk cycle, export MP4.

---

## Phase 5 — More AE depth

- **Masks**: per-vertex feather, mask expansion, mask modes (add/subtract/intersect/difference),
  mask path keyframes with "Rotobezier".
- **Motion paths**: show and edit position paths on the canvas with bezier handles (spatial keyframes),
  auto-orient along path.
- **Effects**: CC-style essentials missing from `engine/gfx/effects.js` (check list first): Fractal
  Noise, Turbulent Displace, Particle (CC Particle World-lite), Echo, Displacement Map, Card Wipe,
  Radial/Linear Wipe with feather, Glow (threshold/radius/intensity), Fill, Tint, Set Matte.
- **Graph editor**: separate dimensions, snap, ease handles drag, "Easy Ease" F9 family.
- **Composition markers** with comments, protected regions; **guide layers**/**rulers & guides** on canvas.
- **Content-aware fill** lite (AI inpainting on a masked area over time) via the worker.

---

## Phase 6 — AI (MCP) gets every new tool

For every phase above, add matching operations to `server/shared/src/studio/` and the MCP catalog
(`npm run mcp:catalog`), so "Claude, draw a cartoon cat, rig it and make it wave" works end to end:
draw (Phase 3) → rig (Phase 4) → animate (keyframes / walk cycle) → review frames (`agent/review.js`).

---

## UX rules that apply to all phases
- Nothing floats over the picture unless the user is acting on it (today's align fix): tools live
  in the viewer's control bar, the toolbar, or the Inspector.
- Every new property: keyframe diamond, reset, expression, and Effect Controls row — same component.
- Phones: one primary action bar per selection (`mobile/ContextBar.jsx`), the playhead stays fixed,
  heavy tools (mesh deform, booleans) run in a worker and show a spinner, never block scrolling.
- Performance budget: 1080p preview ≥ 30 fps on a mid Android phone; cache static shape/text results.

## Suggested order
Phase 0 → 1 (shapes unlock text-on-path, drawing and rigging) → 3 → 4 → 2 → 5, with Phase 6 alongside each.
