# Studio: WebGPU engine, WGSL shaders, and new Advanced tools — plan

## Status (2026-12-22)

- **Phase 1 (foundation): done** (b228c4a).
- **Phase 2 (every Advanced effect and the clip grade in WGSL): done** (b9b0342).
- **Phase 3 (compute): done, with these notes:**
  - Compute blurs (gpu/compute.js): Gaussian Blur, Glow, Drop Shadow and Refine Edge (feather and
    guided-filter boxes). Three running-sum boxes, constant cost at any radius, within 46–52 dB of
    an exact Gaussian. Below 24 px the fragment pass still runs, the same as WebGL.
  - Simple Choker stays a fragment pass: its circular choke can't be split into rows and columns.
  - GPU scopes (gpu/scopes.js) count every pixel of the frame with atomics. They match the CPU
    counts (engine/scopeStats.js).
  - GPU Particle World (gpu/particles.js): up to 1M alive, instanced, same placement as the 2D
    canvas through a shared integer hash. Birth Rate now goes up to 100,000/s. The 2D canvas draws
    an even share past 20,000 (it used to draw nothing).
  - WebGPU optical flow / frame blending (gpu/retime.js) uses the same passes as WebGL (57–63 dB).
    It is built from render passes and is not faster than WebGL. What it saves is a WebGL context.
  - Per-pixel motion vectors move to Phase 4 (Pixel Motion Blur, built on the flow field). The
    layer motion-blur switch keeps sub-frame sampling, which is exact for keyframed motion.
- **Phase 6 (Custom Shader): done, with these notes:**
  - New effect Custom Shader (group Custom). The user's WGSL provides `fn fx(uv) -> vec4f`, with
    the built-in helpers.
  - Controls are declared in `// @param` lines. They are stored in fixed slots (s1..s8, c1..c4,
    q1..q2), so keyframes, expressions, Essential Graphics, presets and reset all work as usual.
  - The parser is shared by the editor and MCP: server/shared/src/studio/customShader.js.
  - Editor (advanced/ShaderPanel.jsx): colouring, compile errors on their lines as you type, Live
    apply, five templates, and "My shaders" (prefs.shaders).
  - A shader that loses the GPU is switched off for the tab. A new device is requested and the
    other effects stay on WebGPU.
  - On WebGL the layer passes through, and the effect is marked "needs WebGPU".
  - MCP tool `set_custom_shader` compiles in the user's editor and returns errors with line
    numbers. With no editor to ask, only the controls are checked.
  - Not done: user-written compute shaders (only fragment `fx`).
- **Phase 4 (new effects): in progress, in batches.**
  - Batch 1 done: 23 fragment effects, each with GLSL and WGSL, all at 45 dB or better in the Lab
    (Dither, a hard threshold, is compared by 8×8 averages; Anamorphic Streaks' long blur is the
    compute blur): Polar Coordinates, Spherize, Kaleidoscope; Chromatic Aberration, Light Rays,
    Anamorphic Streaks (new group Light); Halftone (B&W and CMY), Glitch, Oil Paint (Kuwahara),
    Cartoon, Dither; Channel Mixer, Color Balance, Change Color; Linear Color Key, Spill
    Suppressor; Iris Wipe, Block Dissolve, Gradient Wipe; Cell Pattern, Grid, Radio Waves,
    Caustics.
  - Code: gfx/effectsMore.js and gpu/effectsMoreWgsl.js; the pass and parameter makers moved to
    gfx/fxKit.js and gpu/wgslKit.js.
  - Batch 2 done: Bloom, Lens Flare (three lens types), Edge Glow, ASCII, Color Range, Difference
    Matte, Matte Choker, Film Look (print curve, halation, grain). Lab 253/253. The "compute blur"
    rows now pass at 25 dB: they compare with WebGL's blur, which skips pixels at big radii (Bloom
    and Edge Glow at their strong settings); the compute blur's own rows check it exactly.
  - Batch 3 done: effects can now look at the frame (def.frame: numbers or a lookup texture worked
    out from the effect's input picture or a layer's decoded sound before its shader runs, on both
    engines). Auto Levels (per channel or together), Audio Spectrum (bars or line, log bands from
    an FFT), Audio Waveform; sounds load before an export's first frame (engine/soundFrame.js,
    soundMath.js). Pixel Sort: WebGPU compute only (a bitonic sort per row or column in workgroup
    memory, gpu/pixelSort.js), the same as a CPU sort to the pixel; on WebGL the layer passes
    through and Effect Controls says "needs WebGPU". Lab 263/263.
  - Batch 4 done: Key Cleaner, Rain and Snow (three depths each, from the clock alone), Card Wipe
    (cards turning in perspective, solved per pixel, another layer on their backs), Write-on
    (2D canvas, along one of the layer's masks: the compositor hands draw effects their masks as
    canvas polylines). Lab 271/271.
  - Next batches: the warps with their own UI (Liquify, Bezier / Mesh
    Warp), the time effects on the flow field, the compute simulations and Shatter, and Depth.
- **Phase 5 (3D on WebGPU): done, with these notes:**
  - While the effects run on WebGPU, 3D layers draw with three.js's `WebGPURenderer` (one shared
    by every scene of the page). Everywhere else (WebGL picked, phones, the server, a lost device)
    the classic `WebGLRenderer` draws, as before. An export waits for the WebGPU 3D renderer
    before frame one. The same scene renders 43.7 dB apart on the two (edges only).
  - Materials stay the classic ones: `WebGPURenderer` turns them into node materials itself, so
    no TSL rewrite was needed. TSL is used for the new post passes.
  - New: Environment light (lights the scene from a panorama layer: rotation, show as
    background; layers lit by it use the physical material with Reflection Intensity and
    Sharpness). Ambient occlusion (GTAO) on ambient and environment lights, WebGPU only. Camera
    Blur Mode "Lens": the rendered scene blurred by its depth (models and extrusions included),
    scatter-as-gather so sharp things don't halo; WebGPU only, per-layer blur elsewhere.
    Extrusions get bevel segments and per-face materials (front, sides, bevel colour, back colour).
  - Fixed on both renderers: spot lights never cast a visible shadow (the shadow bias was worth
    hundreds of pixels with the near plane at 1 px).
  - Shadow Diffusion already softened shadows (three's PCF uses the shadow radius).
  - Not done: 3D GPU particles.
- **Phase 7 (missing Advanced tools): done where they were missing.** Checked against the code
  first: Round Corners, Zig Zag, Pucker & Bloat, Twist, Wiggle / Offset Paths, Trim Paths,
  Repeater, RotoBezier, mask expansion keyframes, Sequence Layers, Wiggler, Smoother,
  Time-Reverse Keyframes, Convert Audio to Keyframes, per-layer track mattes, text on a path and
  the speed graph were already there. Added:
  - Keyframe Assistant > Exponential Scale (a keyframe per frame on v0·(v1/v0)^u between the
    chosen scale keys).
  - Convert Audio to Keyframes now makes Left / Right Channel and Bass, Mids, Highs sliders too.
  - Time-Reverse Layer (video and audio; with time remapping it reverses the remap keys).
  - Motion Sketch: the comp plays while you drag in the viewer; the layer follows the pointer
    and a position keyframe lands on each frame.
  - Graph Editor: snapping (to the playhead, the clip's other keyframes, the other curves and
    key values; the Snapping toggle, Ctrl inverts it) and Separate Dimensions (a property's
    dimensions keep their own keyframe times).
  - Not done: Merge Paths (a shape layer holds one shape here, so there is nothing to merge),
    variable (per-vertex) mask feather, per-character 3D text, source-text keyframes.
- **Phase 8 (export and server render): done, with these notes:**
  - "Needs WebGPU" is worked out per project (engine/gpu/needs.js: Pixel Sort, Custom Shader).
    When the open project has such effects, 'auto' takes WebGPU even where it would stay on WebGL:
    a software adapter, a phone, Firefox. An export asks for the device before frame one.
    Projects without them stay on WebGL, as before.
  - The export dialog names those effects when WebGPU isn't drawing, and says how to turn it on.
  - Server renderer: `RENDERER_WEBGPU=1` adds the SwiftShader WebGPU flags (`--enable-unsafe-webgpu
    --use-webgpu-adapter=swiftshader --enable-features=Vulkan --use-vulkan=swiftshader`). Off by
    default (.env.example, docker-compose). Tested locally in Chrome with SwiftShader for both
    engines: without such effects the page stays on WebGL (~185 ms a 720p frame with a blur);
    with Pixel Sort it takes the SwiftShader adapter (~185 ms with blur and sort). Not yet measured
    on the VPS or with Debian's Chromium: measure there before turning it on.
  - The export already makes its video frames straight from the compositor's canvas (mediabunny
    CanvasSource). The final composite is Canvas 2D, not a WebGPU canvas, so there is no WebGPU
    canvas to take frames from.
- Left over: the Phase 4 batches still to do (warps, flow-based time effects, simulations,
  Shatter, Depth), 3D GPU particles, and the Phase 7 items marked not done.

## Where we are today

- **Effects engine:** WebGL2 in `engine/gfx/engine.js`. About 60 GPU effects live in `engine/gfx/effects.js`,
  written as GLSL fragment passes. Particle World draws with the 2D canvas.
- **Per-clip grading:** a separate WebGL2 context in `engine/gl.js` (Lumetri, curves, HSL, LUT,
  chroma key, masks, AI cutout).
- **3D:** Three.js 0.187 `WebGLRenderer` in `engine/three/scene3d.js`.
- **Face morph:** its own WebGL2 context in `engine/faceMorph.js`.
- **Compositing:** Canvas 2D in `engine/compositor.js`.
- **WebGPU:** used only by `perf.js` to detect dual-GPU laptops.
- **Server render:** `server/renderer/renderer.js` runs headless Chrome with SwiftShader (CPU WebGL).
  The VPS has no GPU.

## Rules that hold in every phase

1. **WebGL stays the safety net.** Firefox, older Safari, weak phones and the server renderer
   need it. Every built-in effect keeps a WebGL path. A WebGPU-only feature must say clearly
   when it cannot run, and must never draw a wrong or blank frame without warning.
2. **Same picture on both engines.** Preview, export and server render must match within
   PSNR ≥ 45 dB. A parity test in the Lab page checks this for every effect (Phase 1).
3. **Old projects never change look.** The project format gains no required fields. WGSL is an
   alternative implementation of an existing effect, not a new effect type.
4. **One switch:** *View > Graphics engine: Auto / WebGPU / WebGL*. In Auto, WebGPU is used on
   desktop Chrome, Edge and Safari 26+ when the adapter is a real (non-fallback) GPU. Everything
   else uses WebGL. If the WebGPU device is lost, the app falls back to WebGL for the session.
5. Each phase ships alone and is safe to deploy.

## Phases

| Phase | What | Size | Depends on |
|---|---|---|---|
| 1 | WebGPU foundation (device, WGSL library, pass runner, switch, parity test) | M | — |
| 2 | Port every existing effect + clip grading to WGSL | L | 1 |
| 3 | Compute-shader upgrades: fast blurs, GPU scopes, GPU particles, GPU optical flow | L | 2 |
| 4 | New effects (missing tools), GPU-first | L | 2 (3 for some) |
| 5 | 3D on Three.js `WebGPURenderer` (TSL materials, shadows, DOF, 3D particles) | M | 1 |
| 6 | Custom Shader: users write their own WGSL effects (plus AI / MCP authoring) | M | 2 |
| 7 | Missing Advanced-editor tools (not GPU-specific) | L | — (any time) |
| 8 | Export and server render on WebGPU | M | 2, 6 |

---

### Phase 1: WebGPU foundation

New folder `engine/gpu/`:
- `device.js`: requests the adapter (honours `glPowerPreference()`, so the fast GPU on dual-GPU
  laptops), the device, limits and features (`float32-filterable`, `shader-f16`,
  `timestamp-query`). Handles `device.lost`: reports it through `reportContextLost` and
  falls back to WebGL.
- `wgsl/common.wgsl.js`: a WGSL version of the helpers in GLSL `COMMON` (`pxOf`, `at`, `unp`/`pre`,
  `luma`, `hash`, `vnoise`, `fbm`, `rgb2hsv`/`hsv2rgb`). Effects must produce the same numbers on both
  engines, so these helpers are written to match the GLSL versions exactly.
- `fxEngine.js`: `GpuFxEngine` with **the same API as the WebGL engine**: `run(source, items, opts)`,
  `drawMesh`, `resize`, `ready`. Inside it:
  - ping-pong between two `rgba8unorm` / `rgba16float` textures (8-bit vs 16/32-bit projects);
  - the effect's parameters packed into one uniform buffer per pass (generated from `params`);
  - pipelines cached per shader, compiled asynchronously (`createRenderPipelineAsync`) so the
    first use never stalls playback;
  - video frames in through `importExternalTexture` (zero-copy); images and canvases through
    `copyExternalImageToTexture`;
  - output to an `OffscreenCanvas` configured for WebGPU, which the 2D compositor reads as today.
- `engine/gfx/engine.js` → `gfxEngine()` / `createGfxEngine()` become a **router**. A layer's
  stack runs on WebGPU only when every effect in it has `wgsl`; otherwise the whole stack runs on
  WebGL. Mixing engines inside one stack would mean copying textures between them, which is slow.
- `perf.js`, `gpuGuard.js`: benchmark and cost budget per engine. With `timestamp-query`, the
  guard uses real GPU time instead of estimates.
- **Lab > GPU parity**: renders every effect at 3 parameter sets on both engines and shows the
  PSNR and a diff image. Phase 2 must keep this all green.
- PerfStatus panel shows: Engine = WebGPU (adapter name) or WebGL, and why.

Done when: the switch works, a stack of the first ported effect (Gaussian Blur) renders on
WebGPU in preview, RAM preview and export, and device loss falls back cleanly.

### Phase 2: Port every existing effect to WGSL

Each effect in `effects.js` gains `wgsl` passes next to its GLSL `passes`. The work goes in
batches, each one checked against the parity test:

1. Colour: Brightness & Contrast, Hue/Saturation, Levels, Exposure, Tint, Tritone, Gradient Map,
   Black & White, Vibrance, Photo Filter, Invert, Posterize, Threshold, Curves, Lumetri Color.
2. Blur and sharpen: Gaussian, Directional, Radial, Sharpen, Camera Lens Blur, Echo, Posterize Time.
3. Distort: Wave Warp, Twirl, Bulge, Ripple, Corner Pin, Mirror, Offset, Turbulent Displace,
   Displacement Map, Lens Distortion, Puppet (mesh pipeline).
4. Generate: Fill, Gradient Ramp, 4-Color Gradient, Fractal Noise, Checkerboard, Light Leak, Scan Lines.
5. Matte and stylize: Refine Edge, Simple Choker, Keylight, Glow, Find Edges, Emboss, Mosaic,
   Vignette, Drop Shadow, Noise, Add Grain, Stroke, Long Shadow, Cinematic Bars, Multi-Screen.
6. Transitions: Linear Wipe, Radial Wipe, Venetian Blinds. Camera effects: Auto Zoom, Handheld.
7. `engine/gl.js` clip grading (one large shader: LUT becomes a 3D texture) and `faceMorph.js`.

Audio effects are not touched.

Done when: every effect shows a green parity result, and a project made only of built-in effects
runs entirely on WebGPU.

### Phase 3: Compute-shader upgrades (what WebGPU does better)

These features are better than their WebGL versions, not just ports:
- **Blurs at constant cost:** compute blur using workgroup shared memory. A radius of 500 px costs
  the same as 20 px. This speeds up Gaussian Blur, Glow, Drop Shadow, Refine Edge and Simple Choker.
- **GPU scopes:** histogram, waveform, vectorscope and RGB parade computed with atomics on the GPU
  every frame, replacing the CPU readback in `components/Scopes.jsx`. Live during playback.
- **GPU Particle World:** particles simulated in a compute shader (storage buffers) and drawn
  instanced. It handles about 1M particles instead of a few thousand. It stays deterministic per
  frame (birth-time seeding, as today), so scrubbing still shows the exact frame. On WebGL the
  current 2D version stays, with a visible particle cap.
- **GPU optical flow:** port the frame-blend / flow retime (`frames.js`) to compute shaders, for
  faster Smooth slow-mo.
- **Real motion blur:** per-pixel motion vectors, used by the motion-blur switch and Pixel Motion
  Blur (Phase 4).

### Phase 4: New effects (missing in the Advanced editor today)

All new effects are GPU-first, with a WebGL path where one is practical. The *WebGL?* column says
what happens without WebGPU.

| Group | Effect | WebGL? |
|---|---|---|
| Distort | Polar Coordinates, Liquify (brush, keyframeable), Bezier Warp, Mesh Warp (grid), Spherize, CC Sphere-style wrap, Kaleidoscope, Pixel Sort, Displacement by luma/depth | yes (Pixel Sort: compute only) |
| Light | Lens Flare (on the GPU, many element types), Light Rays / Shine, Volumetric God Rays, Bloom (physically based, multi-mip), Chromatic Aberration, Anamorphic streaks | yes |
| Stylize | Halftone / Color Halftone, Glitch / RGB Split / Block Datamosh, Kuwahara (painterly), Cartoon / Toon, Dither, ASCII, Oil Paint, Edge Glow | yes |
| Time | Timewarp (flow-based speed), Pixel Motion Blur, Time Displacement, Deflicker, Frame Echo with decay | needs Phase 3 flow; WebGL slower |
| Keying | Color Range, Linear Color Key, Difference Matte, Spill Suppressor (standalone), Matte Choker, Key Cleaner | yes |
| Transition | Card Wipe (3D cards), Shatter (Voronoi pieces with physics), Gradient Wipe, Iris, Block Dissolve | Card Wipe / Shatter: compute only |
| Generate | Audio Spectrum, Audio Waveform (from the layer's audio), Cell Pattern, Caustics, Grid, Write-on / Vegas (stroke along a mask or path), Radio Waves | yes |
| Simulation | Fluid smoke / ink (2D Navier–Stokes, keyframeable emitters), Rain / Snow, Particle Playground with layer collisions | compute only |
| Color | Selective Color, Channel Mixer, Color Balance, Auto Color / Auto Levels (GPU histogram), Film emulation (grain + halation) | yes |
| Depth (AI) | Depth-of-field from an AI depth map, Fog by depth, Relight from depth normals | yes (depth map made once) |

"Compute only" effects show a clear note on WebGL ("Needs WebGPU: shown as a placeholder here,
exports correctly on the server after Phase 8") and are hidden from the effects list on phones.

### Phase 5: 3D on WebGPU

- `scene3d.js` imports from `three/webgpu`. `WebGPURenderer` falls back to WebGL2 on its own, so
  one code path serves both engines.
- Materials move to TSL (Three's node shader language), so one material compiles to both WGSL and GLSL.
- New 3D features: soft shadows from lights, image-based lighting from an HDRI layer, camera
  depth of field (the camera's focus distance and aperture keyframeable), 3D GPU particles that
  respect the camera, extruded text and shapes with bevels and per-face materials, and an
  ambient-occlusion option.
- Parity: old projects' 3D scenes compared frame by frame before and after.

### Phase 6: Custom Shader (user-written WGSL)

- A new effect, **Custom Shader**. The layer's effect holds WGSL source and a parameter list.
  The user declares parameters in a header comment, e.g. `// @param amount number 0 1 0.5`.
  Declared parameters become normal keyframeable controls, Essential Graphics included.
- An editor panel (like ScriptPanel): WGSL syntax colouring, compile errors shown on their lines
  (`getCompilationInfo`), a live preview, and starter templates (colour, distort, generate,
  compute). Users get the same helper library as built-in effects (`at`, `fbm`, `hsv`, …).
- Both fragment and compute shaders are allowed. Compute shaders get a storage texture and an
  optional storage buffer.
- Safety: the shader runs in the GPU sandbox the browser already provides. A runaway loop loses
  the device; the engine recovers, disables that effect and says why. Source size is capped.
  No network or DOM access is possible from WGSL.
- Saved shaders go into the user's effect presets. Projects carry their shader source, so they
  open anywhere.
- MCP / AI: a tool for AI assistants to write or patch a Custom Shader on a layer and read the
  compile errors back. This fits the MCP power-plan tools.
- On WebGL: the effect shows "Needs WebGPU" and passes the layer through unchanged. Export uses the
  Phase 8 server path.

### Phase 7: Missing Advanced-editor tools (not GPU-specific)

These still need checking against the code before work starts. Some may exist under other names.
- Shape operators: Merge Paths, Wiggle Paths, Pucker & Bloat, Twist, Round Corners. Trim Paths,
  Repeater, Zig Zag and Offset Path seem to exist already.
- Mask tools: mask feather per vertex (variable feather), mask expansion keyframes, and RotoBezier.
- Timeline: Time-Reverse Layer, Freeze Frame, Sequence Layers (with overlap), Keyframe Assistant →
  Exponential Scale, Wiggler panel, Motion Sketch, Smoother.
- Text: per-character 3D, Text on path improvements, Source-text keyframes as a panel.
- Track Matte picker per layer (AE 2023+ style) if it is not already per layer.
- Graph Editor: separate dimensions, speed-graph handles, and snapping to other curves.
- Audio: Audio Spectrum / Waveform as layers (shares Phase 4 code), and Convert Audio to
  Keyframes per band.

### Phase 8: Export and server render

- Browser export on WebGPU: the effect output is wrapped in `new VideoFrame(canvas)` straight from
  the GPU canvas into WebCodecs, without reading pixels back.
- Server render (`server/renderer/renderer.js`): add Chrome flags for WebGPU on SwiftShader Vulkan
  (`--enable-unsafe-webgpu --use-webgpu-adapter=swiftshader --enable-features=Vulkan`). Server
  renders use WebGL by default. WebGPU is used only when the project contains a compute-only or
  Custom Shader effect. Measure render speed on the VPS before turning this on: SwiftShader is CPU
  only and may be slow.
- If the server cannot run WebGPU, the export dialog says which effects need it before the user
  starts, so no export is silently wrong.

## Risks

- **Two shader copies (GLSL + WGSL) to maintain.** Mitigation: the parity test runs in CI on
  every change to `effects.js`. Later option: write new effects in TSL or WGSL only and generate
  GLSL with naga-wasm. Decide after Phase 2.
- **Browser support:** Firefox WebGPU is Windows only. Safari needs 26+. Mobile WebGPU is uneven,
  so Auto keeps phones on WebGL at first.
- **The server has no GPU:** compute-heavy effects rendered on SwiftShader may be very slow (Phase 8 measures this).
- **Colour:** `rgba16float` and sRGB handling must match the WebGL path exactly, or grades shift.
  The parity test catches this.

## Order of work (suggested)

1 → 2 (colour and blur batches first, so most projects benefit early) → 3 → 6 → 4 → 5 → 8.
Phase 7 can run in parallel at any point, because it does not touch the GPU code.
