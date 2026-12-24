# Studio: what After Effects has that Capflow doesn't, and the plan to add it

Date: 2026-12-23. Compared with After Effects 27.0.1.

## How this was checked

- **After Effects:** read from the installed files: 230 native effect plug-ins, 76 Cycore (CC) files, and the
  format, keyframe, preset, script and AI-model folders. The app itself was not opened, so
  menu-level features come from general knowledge of After Effects.
- **Capflow:** read from the source code of the Studio (`client/src/features/studio`,
  `server/shared/src/studio`). "Missing" means that a search of the code found no sign of it. The
  editor was not run, so confirm an item in the UI before starting on it.

Sizes: **S** = one or two files, **M** = one subsystem, **L** = several subsystems or a new engine part.

## Already in Capflow (do not rebuild)

| Area | What is there |
|---|---|
| Layers | Parenting + pick whip, alpha / luma track mattes, adjustment, null, guide, shy, solo, lock, preserve transparency, pre-comps |
| Animation | Graph Editor, separate dimensions, easing, springs, motion paths, auto-orient, time remap, Motion Sketch, Wiggler, Smoother, Exponential Scale, audio to keyframes |
| Shapes / masks | Pen, RotoBezier, 7 mask modes, feather / expansion / opacity, 10 shape operators, gradients, morphing |
| Text | Animators with range, wiggly and expression selectors, text on arc / circle / wave, per-word styles, text to shapes / masks |
| 3D | Cameras with depth of field, 5 light types, shadows, ambient occlusion, extrusion, glTF / OBJ models, shadow catcher |
| Tracking / AI | Point, two-point, planar corner pin, mask and face tracking, 3D camera tracker, stabilizer, Roto Brush, Content-Aware Fill, scene detection |
| Effects | 116 Advanced effects, 42 Basic effects, 181 transitions, custom WGSL shaders, Puppet with all 5 pin types |
| Workflow | Expressions, scripting, project files that bundle all media (.framity), Essential Graphics, data files, Render Queue, Lottie export, scopes, R/G/B/alpha viewer, docking workspaces |

Capflow also has things After Effects has no direct match for: word-level captions, a cloner, auto
layout, SaaS and device mockups, maps, Figma import, and editing through MCP.

---

## Missing features

Priority: **P1** = users notice it often, or other work depends on it. **P2** = valuable for
motion designers. **P3** = specialist.

### A. Rendering and colour

| # | Missing | Today in Capflow | Priority | Size |
|---|---|---|---|---|
| A1 | High bit depth across the whole comp | 16 / 32 bit works inside one layer's effect stack. Layers are then combined on a 2D canvas, so values past white are lost between layers | P1 | L |
| A2 | Colour management (working space, linear blending, ACES / OCIO, HDR output) | None found | P2 | L |
| A3 | 14 more blend modes: Linear Burn, Linear Light, Vivid Light, Pin Light, Hard Mix, Subtract, Divide, Darker / Lighter Color, Dissolve, luma stencil / silhouette, Alpha Add, Luminescent Premul | 19 modes, mostly those the 2D canvas offers | P1 | M (after A1) |
| A4 | Collapse Transformations / Continuously Rasterize for pre-comps | A pre-comp is drawn as a flat picture, so its 3D layers don't share the parent's camera, and scaling it up can soften it | P1 | L |
| A5 | Frame rates 23.976, 29.97, 50, 59.94 and custom | 24, 25, 30, 60 only | P1 | M |
| A6 | Own frame rate and settable duration per comp | Rate is project-wide; length follows the last layer | P2 | M |

### B. Shapes and masks

| # | Missing | Today | Priority | Size |
|---|---|---|---|---|
| B1 | Several paths, groups, fills and strokes in one shape layer | One shape per layer | P1 | L |
| B2 | Merge Paths (union, subtract, intersect, exclude) | None (needs B1) | P1 | M |
| B3 | Variable-width mask feather | One feather value per mask | P2 | M |
| B4 | Smart mask interpolation | Paths interpolate directly | P3 | M |
| B5 | Taper width / ease and stroke wave | Taper has start and end length only | P2 | S |

### C. Text

| # | Missing | Today | Priority | Size |
|---|---|---|---|---|
| C1 | Source Text keyframes | Text can change only through an expression | P1 | S |
| C2 | Text along any drawn mask / path | Arc, circle and wave only | P1 | M |
| C3 | Per-character 3D in the real 3D scene | Letters turn in perspective, but are drawn flat: no camera, light or shadow per letter | P2 | L |
| C4 | More animator properties: stroke colour / width, character offset / value, line spacing, anchor point, per-axis scale | 12 properties | P2 | M |
| C5 | Variable font axes, OpenType features, kerning, baseline shift, small caps, super / subscript | Weight, letter spacing and italic | P2 | M |
| C6 | Justified text, vertical text | Left / centre / right alignment | P3 | M |
| C7 | Large text preset library (After Effects ships 300) | Built-in text animations and styles, but far fewer | P2 | M |

### D. Keyframes and expressions

| # | Missing | Today | Priority | Size |
|---|---|---|---|---|
| D1 | Expression functions: `toComp`, `toWorld`, `fromComp`, `lookAt`, `sampleImage`, `loopOutDuration`, `loopInDuration`, `speedAtTime`, `temporalWiggle`, path functions, colour conversion | Not defined in the interpreter | P1 | M |
| D2 | Expression access to effect parameters, masks and other comps | `effect("…")` reads expression controls only; `thisComp` only | P1 | M |
| D3 | String / array methods and loops | Neither works (loops are left out on purpose for safety) | P2 | M |
| D4 | Color, Dropdown and Layer expression controls | Slider, Angle, Checkbox, Point | P1 | S |
| D5 | Expression editor with autocomplete and highlighting | Plain field with error messages | P2 | M |
| D6 | Roving keyframes | None | P2 | S |
| D7 | Layer markers (move with the layer, readable in expressions) | Timeline markers only | P1 | S |
| D8 | Responsive Design – Time (protected regions) | None | P3 | M |
| D9 | Behaviour presets (After Effects ships 27) and saving a whole animation (transform, text, masks) as a preset | 15 built-in presets, and users can save effect stacks | P2 | S |

### E. 3D

| # | Missing | Today | Priority | Size |
|---|---|---|---|---|
| E1 | Parametric meshes (cube, sphere, cylinder, cone, torus, plane) | Models have to be imported | P1 | S |
| E2 | FBX, USD, STL import | GLB, glTF, OBJ | P2 | S |
| E3 | 2-up and 4-up 3D views | One view at a time | P2 | M |
| E4 | HDR / EXR environment files | Environment light uses an ordinary picture layer | P2 | S |
| E5 | Layers auto-orient towards the camera | Auto-orient follows the path only | P1 | S |
| E6 | Camera rigs: Orbit Null, stereo rig | None | P2 | S |
| E7 | 3D particles in the scene | Particles are drawn in 2D | P2 | L |
| E8 | Substance materials, Cinema 4D (Cineware) | None | P3 | Skip, see below |

### F. Tracking and AI

| # | Missing | Today | Priority | Size |
|---|---|---|---|---|
| F1 | Roto Brush strokes: add / subtract corrections, refine hair, freeze | One click on the subject, and the result is an outline mask | P1 | L |
| F2 | Stabilizer modes (perspective, subspace warp), rolling-shutter repair | Smooths by moving and zooming the clip | P2 | M |
| F3 | Mocha-style tracking: planar tracking of several shapes, occlusion handling, mesh | Single planar track | P3 | L |
| F4 | Detail-preserving upscale | None | P2 | M |
| F5 | Depth maps (depth blur, fog, relight) | None | P2 | L |

### G. Import and export

| # | Missing | Today | Priority | Size |
|---|---|---|---|---|
| G1 | Photoshop (PSD) import as layers | SVG and Figma do import as layers | P1 | M |
| G2 | Image sequence import | PNG sequences export, but don't import | P1 | M |
| G3 | Interpret Footage: frame-rate override, alpha type, loop count | None | P2 | M |
| G4 | ProRes export with alpha | ProRes decodes only | P1 | M |
| G5 | OpenEXR import / export with multiple channels, Cryptomatte | None | P3 | L |
| G6 | Illustrator (AI) import, After Effects project import | SVG covers most Illustrator use | P3 | L |

### H. Editor workflow

| # | Missing | Today | Priority | Size |
|---|---|---|---|---|
| H1 | Rulers and draggable guides, with snapping | Grid, safe margins, centre snapping | P1 | M |
| H2 | Region of interest preview | None | P2 | S |
| H3 | Viewer snapshots (take, compare) and viewer exposure | None | P2 | S |
| H4 | Composition flowchart / mini-flowchart | Breadcrumb only | P3 | M |
| H5 | Layer viewer (paint or roto on the untransformed layer) | Work happens in the comp viewer | P2 | M |
| H6 | Brush hardness, roundness, flow, blend mode, pen pressure | Size, colour, opacity | P2 | M |
| H7 | Live collaboration and frame-pinned review comments | Account sync | P2 | L |
| H8 | Audio heard while scrubbing | None found | P1 | S |

### I. Effects

"Close" names the nearest effect Capflow already has.

| Group | Missing | Priority |
|---|---|---|
| Distort | Liquify, Mesh Warp, Bezier Warp, Transform (as an effect), CC Bend It, Magnify, Reshape, Smear, Rolling Shutter Repair | P1: the first four; P2 the rest |
| Time | Timewarp, Pixel Motion Blur, Time Displacement, CC Wide Time | P1: Pixel Motion Blur; P2 the rest |
| Channel | Set Matte, Unmult, Set Channels, Shift Channels, Minimax, Calculations, Blend | P1: Set Matte, Unmult, Minimax; P2 the rest |
| Generate | Advanced Lightning, Vegas, Scribble, Timecode, Numbers, Paint Bucket | P1: Lightning, Vegas; P2 the rest |
| Simulation | Shatter, Card Dance, CC Pixel Polly, Foam, Wave World, CC Mr. Mercury, CC Ball Action, CC Hair, Particle Playground | P1: Shatter; P2 / P3 the rest |
| Blur & Sharpen | Compound Blur, Bilateral Blur, Unsharp Mask, CC Vector Blur, Channel Blur | P2 |
| Colour | Shadow/Highlight, Colorama, Auto Color, Auto Contrast, Equalize, Change to Color, Color Link, Video Limiter, LUT as an effect (clip grading has LUTs) | P2 |
| Noise & Grain | Median, Dust & Scratches, Remove Grain, Match Grain, Deflicker | P1: Remove Grain, Deflicker; P2 the rest |
| Keying | Luma Key, Extract, Inner/Outer Key, Color Difference Key | P1: Luma Key / Extract; P3 the rest |
| Perspective | CC Sphere, CC Cylinder, CC Spotlight, Radial Shadow, 3D Glasses | P2 |
| Stylize | Texturize, Brush Strokes (close: Oil Paint), CC Glass, CC Burn Film, CC Plastic | P2 |
| Transition | CC Page Turn, CC Image Wipe, CC Twister, CC Jaws (many clip transitions already cover this) | P3 |
| Layer styles | Satin, Pattern Overlay | P3 |
| Audio | Compressor, Gate, De-esser, Distortion, Flange & Chorus, Modulator, Tone | P1: Compressor, Gate, De-esser; P2 the rest |
| VR | All 12 immersive effects | P3 |

---

## Plan

Rules, carried over from the earlier WebGPU plan:

1. Old projects never change look. New fields are optional, and missing means today's behaviour.
2. Preview and export use the same renderer, so they match.
3. Every GPU effect has GLSL and WGSL and passes **Lab > GPU parity** (`/lab/gpu`, 45 dB). A
   WebGPU-only effect must say so in the UI and be listed in `engine/gpu/needs.js`.
4. Editing logic goes in `server/shared/src/studio`, so the editor and MCP tools share it. After
   adding an effect or a setting, run `npm run mcp:catalog` in `client/`.
5. Each phase can ship alone.

| Phase | Items | Size | Depends on |
|---|---|---|---|
| 1. Quick wins (**built 2026-12-23**) | C1, D4, D7, E1, E5, E6, H2, H3, H8 | M | – |
| 2. Expressions | D1, D2, D3, D5, D9 | M | 1 (D4, D7) |
| 3. Most-wanted effects | P1 effects in table I, except Shatter | L | – |
| 4. Shapes and text | B1, B2, B5, C2, C4, C5 | L | – |
| 5. Import, export, timing | A5, G1, G2, G3, G4, H1 | L | – |
| 6. GPU compositor | A1, A3, A4, then A2 | L | – |
| 7. Roto and AI | F1, F2, F4, F5 | L | 6 helps with speed |
| 8. 3D and simulation | C3, E2, E3, E4, E7, Shatter, other simulations | L | 1, 6 |
| 9. Later | A6, B3, B4, C6, C7, D6, D8, G5, G6, H4–H7, F3, remaining P2 / P3 effects | L | – |

### Phase 1: quick wins

**Status: built 2026-12-23** on branch `studio/ae-phase-1`, with MCP support for everything but the
viewer tools and scrub sound. Checked with lint, `check:mcp`, a production build and in the browser.

- Where it is: `text.content` keyframes, `clip.markers`, `clip.model.primitive` (sizes `mesh.*`),
  `clip.orient = 'camera'`, `orbitNull` in `shared/studio/layers.js`, `cam.stereo` /
  `cam.stereoDepth`, `viewerTools.js` with `components/ViewerTools.jsx`, `AudioPlayer.scrub`.
- Different from After Effects: the stereo rig is a camera setting, not a set of compositions.
- Known limit: the style of a single word (`text.runs`) can spread to every word when a later
  Source Text keyframe shares nothing with the text it was set on.
- Not checked: phones, a real project from before this phase, glass or lens blur with stereo.

- **Source Text keyframes (C1).** Store hold keyframes under `text.content`. Add a stopwatch to
  the Source Text row (`advanced/layerProps.jsx`, `CompRows.jsx`), and read it where the
  compositor already swaps in expression text (`compositor.js`, "Source Text expression").
  An expression still wins over keyframes.
- **Expression controls (D4).** Extend `CONTROL_TYPES` and `addControl` in `shared/studio/layers.js`,
  `controlFn` in `expressions.js`, and the rows that draw the controls.
- **Layer markers (D7).** Add `clip.markers: [{ id, time, label, color }]` in layer time. They must
  survive split, trim, duplicate and speed changes. Expose them as `thisLayer.marker`.
- **Primitives (E1).** A `model` layer whose source is a built-in shape instead of a file, made
  with Three.js geometry in `engine/three/scene3d.js`.
- **Face the camera (E5) and Orbit Null (E6).** A new auto-orient choice for 3D layers, and a menu
  command that creates a null and parents the camera to it.
- **Viewer (H2, H3) and audio scrubbing (H8).** Viewer-only settings; none may reach the export.

Done when: a text layer changes words on keyframes, and that plays the same in preview, export and
Lottie. Old projects open unchanged.

### Phase 2: expressions

**Status: built 2026-12-23**, not committed. The language is `shared/studio/exprLang.js` (no `eval`,
hard step limits), layer space is `layerSpace.js`, the editor is `advanced/ExprEditor.jsx`.

- Not checked in the browser: expressions on mask and shape paths; the editor in the light theme.

- Add the missing functions to `globalsFor` / `layerObj` in `expressions.js`. Layer-space functions
  need the parent chain and the 3D camera, so pass the matrices in through `setExprScope`.
- Let `effect("Gaussian Blur")("Blurriness")` read real effect parameters.
- Add a fixed list of safe string and array methods. Keep the interpreter: never use `eval`,
  because project files can come from other people. If loops are added, give them a hard step limit.
- `sampleImage` reads pixels back from the GPU and is slow. Do it last, with a per-frame cache.
- Editor: highlighting and autocomplete fed by the same function table.

Done when: common After Effects expressions (bounce, inertia, look-at, text counters) paste in and
run, with a test for each.

### Phase 3: most-wanted effects

**Status: built 2026-12-23**, not committed. 17 effects: `gfx/effectsPro.js` with WGSL in
`gpu/effectsProWgsl.js`, `warps.js`, `lightning.js`, `vegas.js`, `nearFx.js` (several frames at once),
`engine/dynamics.js` (audio), `components/WarpHandles.jsx`.

- Not checked: the handles on phones, warps on adjustment layers, the audio effects by ear in live preview.

Definitions go in `gfx/effectsMore.js`, WGSL twins in `gpu/effectsMoreWgsl.js`. Suggested batches:

1. **One-pass effects:** Transform, Set Matte, Unmult, Minimax, Luma Key / Extract. Set Matte can
   reuse the `layer` parameter type that Gradient Wipe uses.
2. **Drawn effects:** Advanced Lightning, and Vegas (reuse how Write-on gets a layer's masks).
3. **Warps with handles in the viewer:** Bezier Warp and Mesh Warp first (Puppet's mesh drawing is
   the starting point), then Liquify with a brush and a stored displacement field.
4. **Several frames at once:** Pixel Motion Blur on the flow field in `engine/gpu/retime.js`, then
   Remove Grain and Deflicker. Check that scrubbing to a frame gives the same picture as playing to it.
5. **Audio:** Compressor, Gate, De-esser in `engine/audio.js`. They must sound the same in the live
   preview and the offline export.

Done when: every new effect is green in the parity lab and appears in the MCP catalog.

### Phase 4: shapes and text

**Status: built 2026-12-23**, not committed.

- Shapes: format and editing in `shared/studio/shapeItems.js`, drawing in `engine/shapeItems.js`
  (Merge Paths with `clipper-lib`), panel `ShapeContents.jsx`, MCP tool `edit_shape_contents`.
- Text: `engine/fontVariants.js` draws variable axes and OpenType features by registering the same font
  file under a second name; `textOnMask` in `model.js` puts text on a mask; new properties in `PROPS`.
- Known limits: only Weight can be keyframed among the font axes; letter-by-letter animators don't play
  on a path; Lottie bakes the first frame of animated contents that use Merge Paths or operators, and
  leaves out taper and wave.
- Not checked: shape contents on phones, in 3D, and as the start or end of a morph.

- **Shape groups (B1).** Add optional `shape.items` (paths, groups, fills, strokes, operators). A
  shape without it draws as today. This affects drawing (`draw.js`, `shapeOps.js`), the timeline
  rows, SVG import, Lottie export, morphing and MCP tools, so agree on the data format first.
- **Merge Paths (B2).** Use a tested path-boolean library rather than writing one. Cache the result
  while the paths don't change.
- **Text on a path (C2).** Add `'mask'` to `TEXT_PATHS`, pointing to one of the layer's masks, with
  first / last margin and reverse.
- **Animator properties (C4) and type controls (C5).** Extend `PROPS` in `textAnimator.js`. `fontkit`
  is already a dependency and can supply glyphs and font axes where the canvas has no control.

Done when: a logo with holes and two strokes fits in one layer, and SVG → edit → Lottie keeps it.

### Phase 5: import, export, timing

- **Frame rates (A5).** Store rates as fractions (30000/1001), not 29.97. Check timecode, snapping,
  audio sync and export timestamps on a clip of at least 10 minutes.
- **PSD (G1).** Parse in a worker. Map groups to pre-comps and keep names, position, opacity, blend
  mode and masks. List anything that had to be flattened. A parser such as `ag-psd` is a candidate:
  check its licence and size.
- **Image sequences (G2) and Interpret Footage (G3).** One media item made of many numbered files,
  with rate, alpha and loop settings that apply wherever the media is used.
- **ProRes 4444 (G4).** The installed ProRes package only decodes. The realistic route is a server
  job with FFmpeg: the browser sends lossless frames and the worker encodes them. Measure upload
  size and cost first, and apply the plan limits.
- **Rulers and guides (H1).** Save guides per comp and add them to the existing snapping.

Done when: 23.976 footage stays in sync end to end, and a layered PSD opens as editable layers.

**Status: built 2026-12-24, not committed.** Exact 23.976 / 29.97 / 59.94 with drop-frame timecode;
layered PSD import; image sequences; Interpret Footage (alpha for pictures and sequences, frame rate
and loop); ProRes 4444 and 422 HQ export, made in the browser (`engine/prores.worker.js`), so no server
job was needed; rulers and guides with snapping. Left out: animated layer styles on import, inner glow,
bevel, satin and outer glow from PSD (listed to the user), videos over 1.5 GB for a new frame rate.

### Phase 6: GPU compositor

The biggest change, and it unlocks A1–A4. Today `compositor.js` combines layers on a 2D canvas.

1. Write the new compositor beside the old one, behind a setting, and compare the two on sample
   projects in the Lab.
2. Move layer transform, opacity, masks, mattes and the 19 existing blend modes first. Then add the
   missing modes (A3).
3. Combine in 16-bit float when the project's depth is 16 or 32, so glows past white survive.
4. **Collapse Transformations (A4):** pass a pre-comp's layers to the parent instead of a flat
   picture, sharing its 3D scene. Pre-comps with masks or effects need After Effects' rules here.
5. Only then add colour management (A2): a project working space, conversion on input and output,
   and later HDR export.

Risk: phones, Firefox and the server renderer rely on WebGL or 2D canvas, so the old path has to stay.
Done when: existing sample projects match the old compositor at 45 dB or better, at equal or better speed.

**Status: built 2026-12-24, not committed.** `engine/mixer.js` combines layers in float on the GPU. It is
used for the 14 new blend modes, and for every layer once a project asks for 16 / 32 bit, linear light or a
film look; other projects still take the 2D canvas path. The 19 old modes match the canvas at 57 dB or more
(`/lab/gpu?only=mixer`), and 10 layers at 1080p take 25 ms against 28 ms. Collapse Transformations is in
`engine/collapse.js`. Colour management: blend in linear light, ACES and soft highlight looks, camera log and
HDR input profiles. Left out: OCIO config files; and an adjustment layer or a pre-comp still hands on an
8 bit picture, so light past white is cut there.

### Phase 7: roto and AI

- **Roto Brush (F1).** Keep a soft matte per frame instead of an outline, accept add / subtract
  strokes, and re-run from the corrected frame. Try a video segmentation model in the browser
  first, then on the Modal GPUs you already use for speech. Refine hair with the existing guided
  filter (Refine Edge).
- **Stabilizer (F2).** Add perspective and mesh modes on the existing feature tracks.
- **Depth (F5) and upscale (F4).** Make the result once per clip and store it as media, so playback
  stays fast. Check every model's licence for commercial use.

Done when: hair and fast hands hold up on test clips after a few corrections.

**Status: built 2026-12-24, not committed.** Everything runs on the user's device.
Roto Brush (`engine/track/roto.js`, `advanced/roto.js`): keep / remove strokes on any frame, one soft matte
per frame, re-run from the corrected frame. On a synthetic clip with a same-coloured object behind it, overlap
is 0.93 on average. Stabilizer (`engine/track/steady.js`): Perspective and Mesh methods and rolling shutter
repair, kept as an editable Mesh Warp; a hard test shake went from 14.1 px to 0.7 px. Depth and upscale
(`engine/nn.js`, `advanced/aiVideo.js`): Depth Anything V2 Small (Apache-2.0) and Real-ESRGAN general x4
(BSD-3) on ONNX Runtime; the result is a video of the project. Depth Blur, Depth Fog and Depth Light read it.
Not done: **real footage with hair and fast hands was not tested**, so the "done when" above is still open.
The models come from Hugging Face; host them yourself before launch if you don't want to depend on it.

### Phase 8: 3D and simulation

- FBX, USD, STL, EXR and HDR loaders already ship with the installed Three.js, so E2 and E4 are
  mostly import, storage and UI work.
- Per-character 3D (C3): one mesh per letter, driven by the same animators, lit by the scene.
- Shatter and other simulations: WebGPU compute. The result must depend only on time, so scrubbing
  and export agree.

**Status: built 2026-12-24, not committed.**

- **Import (E2, E4):** FBX, USD(Z), STL, PLY; HDR and EXR pictures keep their light for Environment lights.
- **Views (E3):** 2 or 4 views, side views you can drag layers in. **Letters in 3D (C3):** Extrusion >
  "Letters On Their Own": a mesh per letter, moved by the animators, lit, casting its own shadow.
- **3D particles (E7):** Particle World > "Fly Through 3D Space" (`three/swarm.js`), up to 20,000 at once.
- **Simulations:** Shatter, Pixel Polly, Card Dance (`gfx/shatter.js`), Foam, Hair, Letter Particles
  (`gfx/drawnFx.js`), Wave World, Liquid Blobs, Ball Action. All depend on time only.
- **New shaders are written once** (`gfx/dual.js`): one body, turned into GLSL and WGSL. All pass the parity lab.
- **Fixed on the way:** point lights cast no shadow, or part of one (near plane at 1 px). Old projects with
  a shadow-casting point light now show the shadow they asked for.
- **Not built:** letters on a path or glass titles stay flat; particles don't cast shadows.

### Phase 9: later

**Status: built 2026-12-24, not committed.**

- **Compositions and time (A6, D6, D8):** fixed length, own frame rate, protected parts, roving keyframes.
- **Masks and paint (B3, B4, H6):** a different soft edge per point, smart mask morphing, full brush settings
  with pen pressure. **Layer viewer (H5)** and **flowchart (H4)**.
- **Text (C6, C7):** justify, vertical text, a library of ready-made text animations.
- **Mocha-style tracking (F3):** `engine/track/planar.js`. Several masks, flat or bending surfaces, other masks
  marked as in front, a layer pinned to the surface. On test clips a flat surface is off by 0.3 px on average, a
  bending one by about 1.5 px; bending is a guess where the surface is covered (up to about 16 px).
- **EXR (G5):** import of layers and Cryptomatte mattes, export of a frame or sequence with a layer each.
- **Illustrator and PDF (G6):** shapes stay editable; text and gradients come in as pictures. After Effects
  projects are not imported (see "Not worth copying").
- **Working together (H7):** `studio/together/`, `server/api/src/lib/sharing.js`. Invite links to comment or to
  edit, faces, pointers and selections of the others, edits merged as they are saved, comments pinned to a
  moment and a spot. Undo takes back only your own edits. Guests must sign in; files they add use the owner's
  storage. Check: `npm run check:sharing`.
- **H7 needs three new tables** (`StudioShare`, `StudioMember`, `StudioComment`): the Docker start runs `db push`.
  Who is here is kept in the memory of one API process: with several, people only see others on the same one.
- **Not built:** e-mails about comments, comments for AI assistants (MCP), Reshape, Inner/Outer Key, and
  shared projects for a guest's own AI assistant.
- **Not tested:** two people adding video files to one project (needs real storage), tracking on real footage.

## Not worth copying

- **Cineware, Substance, Dynamic Link, Team Projects:** tied to Adobe or Maxon products.
- **VR effects, Cineon, broadcast colour tools, 3D Glasses:** little use for short-form video.
- **Obsolete effects** that After Effects keeps only for old projects (Basic Text, Basic 3D, Path Text).
- **After Effects project import:** a closed format. Lottie, SVG and PSD cover most of the need.

## Where to start

Do Phase 1, then Phase 2. They are low risk and make the Advanced editor feel much closer to After
Effects. Then choose by audience: Phase 3 for creators, Phase 4 for motion designers. Start Phase 6
when people run into colour, blend mode or nested 3D limits, because it is the costliest.
