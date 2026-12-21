# Studio: custom canvas, pre-comp sizes, media hooks, replace media — plan

## Status (2026-12-21): phases A–E built, not yet browser-tested or committed

Decisions: canvas max 8192 px (capped per device by GPU texture size), free for everyone, the Basic
tab is called **Customize** (it holds media hooks and text/colour/number controls; "Template"
clashes with the Templates library).

Where the build differs from the plan below:
- **C, comp size:** the viewer does not crop to the comp. A sized pre-comp keeps its layers in canvas
  coordinates (`nested.frame` + `nested.ref`). The engine renders it as before and copies out the
  window. Opening it dims everything outside the window (region of interest). Effects, mattes and
  masks draw full-canvas layers with identity transforms, so a translated render would have broken
  them. Limit: the window stays inside the canvas.
- **C, layer bounds:** these are measured from the last drawn frame's layout. "Include animation"
  widens them by the position and scale keyframes instead of sampling frames, because undecoded
  video frames have no layout.
- **C, "leave attributes"** (single layer): not built.
- **D:** timing options are Trim / Hold (time-remap keys) / Fit speed. There is no Loop, since the
  engine has no clip looping. The decoder, audio, asset loader, GPU guard and RAM preview all walk
  the hook-applied clips. The `withEssentials` cache is now per (comp, values).
- **E:** custom controls work and `hook("Name")` is available in expressions. Not built: responsive
  time (protected intro/outro) and auto-fit text. Non-linear time inside a pre-comp would break the
  video decoder's scheduling; that needs its own design.

Four features, built in 5 phases. Each phase ships alone, is safe to deploy, and never makes old
projects look different. The order is chosen so later phases reuse earlier pieces:

| Phase | Feature | Depends on |
|---|---|---|
| A | Custom canvas resolution (px) | none |
| B | Replace media (Alt+drag, mobile "Replace" button) | none |
| C | Pre-compose dialog: canvas size / layer bounds / custom size | none |
| D | Media hooks on pre-comps (nested, Basic "Hooks" tab) | B (replace op), C (comp size for "fit to comp") |
| E | Custom expression controls + responsive templates | D |

## Performance rules (all phases)

These keep the app from crashing or slowing down:

1. **Nothing new runs every frame unless that layer uses it.** Hooks, comp sizes and replacements are
   applied through the existing `withEssentials` WeakMap cache, so a frame costs the same as today
   when nothing changed.
2. **No new full-size canvases.** Pre-comps that are smaller than the canvas render into *smaller*
   offscreen canvases (cheaper than today). The preview keeps its quality and device caps
   (`prefs.quality`, `hqPlayback`), so a large custom canvas does not mean a larger preview.
3. **Device limits are checked before they are hit.** The canvas size is capped by
   `gl.MAX_TEXTURE_SIZE` (often 4096 on phones) and `VideoEncoder.isConfigSupported` before export.
   If a limit is hit, the user gets a clear warning, never a white screen.
4. **Slow work stays off the main frame loop.** Measuring layer bounds over time (phase C) runs in
   time slices and stops after a fixed time budget.
5. **Old documents load unchanged.** Every new field is optional. If a field is missing, the code
   does exactly what it does today.

---

## Phase A — Custom canvas resolution

**Today:** `settings.aspect` (5 presets) × `settings.resolution` (720p/1080p/4K) → `frameSize()`
in [model.js](server/shared/src/studio/model.js#L24).

**Data:** `settings.aspect = 'custom'` plus `settings.width`, `settings.height` (px). Presets stay
as they are. If the user picks a preset, the custom fields are cleared.

**Work**
- `frameSize()`: return the custom size when `aspect === 'custom'`. Round to even numbers, with a
  minimum of 16 px and a maximum of 8192 px per side.
- New helper `aspectOf(settings) → [w, h]`, used in place of the direct `ASPECTS[settings.aspect]`
  lookups. There are about 43 of these across 28 files (thumbnails, social guide, templates,
  ProjectInspector glyph, export). Go through every one of them.
- **ProjectInspector UI:** the preset tiles stay, plus a **Custom** tile. Choosing it shows:
  - W and H number fields (px) with a link-aspect lock and a swap (↔) button
  - the computed ratio as a live readout ("1.91 : 1")
  - quick chips: 1080×1350, 1200×628, 2560×1080, 1000×1000
- **Limits:**
  - The plan limit (`maxShortSide`) still applies to the short side.
  - Free users can type any size; export is capped exactly as today.
  - Above `MAX_TEXTURE_SIZE` or the encoder limit, show an inline warning: "Exports on this device
    are limited to 4096 px".
- **Export:** run `isConfigSupported` with the exact W×H. If it fails, offer to "Export at the
  largest supported size" instead of failing.
- **MCP:** in [tools.js:210-233](server/api/src/lib/mcp/tools.js#L210-L233), accept `aspect:
  'custom'` with `width`/`height`, so AI assistants can set custom sizes too.
- Existing clips keep their frame-relative positions, the same as when the aspect is switched
  today.

**Done when:** the user can create 1080×1350, scrub, preview and export it. Picking a preset again
gives back exactly the old behaviour. A phone shows the warning for 8192 px.

---

## Phase B — Replace media (Alt+drag, like After Effects / Premiere)

**Shared op:** `ops.replaceSource(doc, clipId, media, { keepDuration = true })` in the shared
`ops.js`, generalised from `fillPlaceholder`
([templates.js:154](client/src/features/studio/templates.js#L154)).

- **Kept:** transform, keyframes, effects (`gfx`), masks, mattes, parent, color grade, crop, fit,
  speed and the clip's place in time. This is what AE's "replace layer source" keeps.
- **Changed:** `mediaId`, `kind` (video↔image↔gif), name (unless the user renamed the clip) and
  `in = 0`.
- **New media is shorter than the clip:** the clip is trimmed to the media length. A toast offers
  "Freeze last frame instead".
- **Type mismatch** (for example audio dropped onto a video clip): the drop is refused with a toast.
- Proxies: the existing `wantsProxy` / `makeProxy` runs for the new media.
- Undo: the whole replace is one commit.

**Desktop**
- In the Media panel → timeline drag (`MEDIA_MIME`), holding **Alt** while dragging:
  - Over a clip: the clip highlights with a "Replace" badge, and dropping replaces that clip.
  - Anywhere else: dropping replaces the selected clip.
- The same applies in the Advanced comp timeline
  ([CompTimeline.jsx:408](client/src/features/studio/advanced/CompTimeline.jsx#L408)) and on the
  preview canvas when dropping onto a layer.
- `DragEvent.altKey` works in Chrome, Edge and Firefox. On Windows, a lone Alt keyup can focus the
  menu bar, so `preventDefault` it while a drag is active.
- **Context menus:**
  - Media item → "Replace selected clip"
  - Clip → "Replace with…" (opens a media picker)
  - Shortcut: Ctrl+Alt+R (check the keymap for clashes)

**Mobile**
- When a visual clip is selected and the user taps media in the Media sheet, an action sheet opens
  with **Add to timeline** / **Replace selected**.
- [ContextBar.jsx](client/src/features/studio/mobile/ContextBar.jsx) gets a **Replace** button that
  opens the media picker.

**MCP (optional):** a `replace_media` tool that uses the same op.

---

## Phase C — Pre-compose dialog and comp size

**Today:** `edit.precompose` asks only for a name. `makeCompound` builds `nested`, and the
compositor renders every comp at the full frame (`case 'compound'` in
[compositor.js:718](client/src/features/studio/engine/compositor.js#L718)).

**Data (optional):** `nested.frame = { x, y, w, h }` is the comp's visible area, in pixels of the
comp's design space. `nested.ref = { w, h }` is that design space (the canvas size when the comp
was made).

The layers inside keep their transforms exactly as they are. No coordinates or keyframes are
converted, so nothing can drift or break: masks, shapes, trackers, text sizes and the 3D camera are
all left alone. This is the same idea as AE's "Crop comp to region of interest".

**Rendering**
- In `case 'compound'`, when `nested.frame` exists:
  - Render into an offscreen canvas of `frame.w·k × frame.h·k`, where `k` is the current render
    scale.
  - `translate(-x·k, -y·k)`, then `renderTracks` with the `ref` size.
  - The compound clip gets `box = frame / ref`, so it lands exactly where the layers were.
- Pre-comps smaller than the canvas use fewer pixels than today.
- **Comp viewer (Advanced):** when a sized comp is opened, the viewer shows only its `frame` area.
  The same offset is applied in one place, `viewRect`, which drawing, gizmos and hit tests all
  read. **This is the riskiest part of the plan: test it the most.**
- **Composition Settings** (comp context menu and Media panel) can change the size later:
  - W/H fields
  - an anchor grid (9 points) choosing which way the comp grows
  - "Crop to region…"

**The dialog** (new `PrecomposeDialog.jsx`; a bottom sheet on mobile)

```
┌ Pre-compose ─────────────────────────────────────────┐
│ Name  [ Pre-comp 2                              ]    │
│                                                      │
│ Composition size                                     │
│ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐   │
│ │ ▭  Canvas    │ │ ▣  Layer     │ │ ⌗  Custom    │   │
│ │ 1920 × 1080  │ │ 640 × 360    │ │ [W] × [H] px │   │
│ └──────────────┘ └──────────────┘ └──────────────┘   │
│   ☑ Include motion (bounds over the clip's time)     │
│   Padding [ 0 ] px                                   │
│                                                      │
│ Attributes (single layer only)                       │
│   ○ Leave effects & transform on this layer          │
│   ● Move all attributes into the new composition     │
│                                                      │
│ ☑ Fit duration to the selected layers                │
│ ☐ Open the new composition                           │
│                                  [Cancel] [Pre-compose]│
└──────────────────────────────────────────────────────┘
```

- **Cards:** each card has a small live diagram showing the comp rectangle over the canvas. The
  last choice is remembered in `prefs`. Enter confirms; Esc cancels. Errors show inline (for
  example "Name already used").
- **Layer bounds:** union of the selected layers' bounds from the compositor `layout` pass.
  - With "Include motion" on, the layout is sampled at the keyframe times plus up to 24 evenly
    spaced times, in rAF slices with a 150 ms budget.
  - A spinner shows only if the sampling is slow.
  - Bounds are clamped to a reasonable maximum (4× the canvas).
- **Leave attributes** (AE parity): the outer compound keeps the layer's transform, effects and
  keyframes. The inner copy is reset to its defaults.
- `makeCompound(doc, ids, name, { frame, ref, leaveAttributes, fitDuration })` takes the new
  options. The same dialog is used from Basic, Advanced, the menus and mobile, since all of them
  already call `edit.precompose`.

---

## Phase D — Media hooks on pre-comps

**Idea:** extend the existing Essential Graphics system
([essentials.js](client/src/features/studio/advanced/essentials.js)), which already stores
per-use values in `clip.essentialValues` and applies them with a cache. A **hook** is an essential
entry of a new type. Every use of the comp keeps its own values, like AE Media Replacement in
MOGRTs.

**New essential types**

- **`media`**: `{ id, label, layerId, type: 'media', accept: ['video','image','gif'], fit, align, timing }`
  - `fit`: `comp` (fill the comp frame), `contain`, `cover`, `stretch`, `keep` (keep the original
    layer's size)
  - `timing`: `trim` (cut to the slot), `loop`, `freeze` (hold the last frame), `stretch` (change
    speed to fit)
  - value: `{ mediaId, fit?, in?, offset?: {x,y}, scale?, muted? }`
  - `withEssentials` swaps `mediaId`/`kind` on the cached copy, using the phase B logic but without
    a commit.
- **`pass`** (nested hooks): `{ id, label, layerId: <compound inside>, ref: <essential id in that inner comp>, type }`
  - Setting it writes into the inner compound's `essentialValues[ref]` on the cached copy.
  - The renderer already calls `withEssentials` at every depth, so A → B → clip works with no new
    render path.

**Advanced mode: creating hooks** (done on the outer pre-comp layer, as asked)

- Effects library → new **Hooks** category → **Media Hook**. Dropping it on a pre-comp layer adds a
  hook card to the layer's Effect Controls.
- **Target picker:** a tree of every replaceable layer inside, all depths
  (`Main ▸ Inner comp ▸ Clip 3`). Picking one adds `pass` entries down the chain automatically,
  plus the `media` entry at the bottom.
- **Fast path:** right-click a layer deep inside a comp → **Hook to top composition**. This walks
  `compPath` and makes the whole chain in one go.
- Options on the card: label, fit, align, timing, accepted types, "Keep effects", and a
  **Replace…** button with a thumbnail.
- **Hook to everything:** right-click the pre-comp → "Create hooks for all media inside".

**Basic mode: the Hooks tab**

- The tab sits right after **Color** in the inspector (it replaces today's first-position
  "Essential Graphics" tab). The tab budget stays fine: Video · Speed · Color · Hooks = 4.
- Highlight: an accent tint, a small dot badge with the hook count, and a one-time pulse the first
  time a hooked clip is selected. This is done with CSS only, so it has no cost.
- **Content:**
  - one card per media hook: thumbnail, label, a **Replace** button (media picker, which also
    accepts drops), fit chips and timing chips
  - below the cards, the existing text, color, number and toggle controls
- Mobile shows the same tab in the inspector sheet.
- Alt+dropping media on a hooked pre-comp (phase B) offers to "Replace hook: Logo" instead of
  replacing the whole comp.

**Templates:**
- `remapIds` must also remap the `layerId` and `ref` of `pass` entries.
- `templateFrom` / `clipFromTemplate` carry hooks, so saved templates (MOGRT-style) stay
  replaceable.
- MCP gets `list_hooks` / `set_hook` tools.

---

## Phase E — Custom expression controls, responsive templates

**Expression controls as hooks**
- The existing `clip.controls` + `effect("Slider")` are extended with these types: Slider, Angle,
  Checkbox, Color, Point, Dropdown, Text, Media, Layer.
- Any of them can be exposed as a hook, with a min/max, step and unit.

**`hook("Name")` in expressions** (the "custom code" part)
- Any property at any depth can read the nearest enclosing comp use's hook value. Examples:
  - `scale = hook("Logo size")`
  - `opacity = hook("Show tag") ? 100 : 0`
  - `text = hook("Price") + " ₹"`
- Implementation: `renderTracks` passes down a small hook-scope stack (`opts.hooks`). The
  expression scope (`setExprScope`) gets `hook()`. Values are looked up by label once per frame,
  per comp use.
- The code runs in the existing expression sandbox, with the existing error display
  (`checkExpression`). No `eval` of arbitrary JS outside it.

**Responsive templates**
- **Responsive time:** protected intro and outro regions on a comp (`nested.protect = { in, out }`).
  When the pre-comp is stretched, only the middle stretches, so animations keep their speed.
- **Auto-fit text:** a text-hook option "shrink to fit box" (uses the existing `textLayout`
  measurement, cached per value).
- **Fit to comp** for media hooks already comes from phase C's `nested.frame`.

---

## Testing per phase

- **Unit tests** (shared ops):
  - `frameSize` custom
  - `replaceSource` keeping effects and keyframes
  - `makeCompound` with frame and leave-attributes
  - `withEssentials` with media and pass entries 3 levels deep
  - `remapIds` with pass entries
- **Browser checks** on a phone and a desktop:
  - 4K custom canvas preview stays smooth
  - a 3-level hook chain replaces a video and plays and exports
  - Alt+drag in both timelines
  - an old project opens identically (compare a pixel snapshot before and after)
- Run the preview speed test page (added in d03cfcd) before and after each phase.

## Decisions to confirm

1. The Basic tab label: **"Hooks"** (your word) or **"Template"** / **"Replace"**?
2. Canvas size maximum: 8192 px per side (capped lower per device), or 4096 everywhere to be safe?
3. Should replacing media inside hooks be allowed for free users, or only for paid plans?
