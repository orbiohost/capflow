# 100 new transitions, drawn on the graphics card

Status: all six phases are built (2026-12-24). WebGPU also runs on phones that pass a short test (engine/gpu/phoneCheck.js). Not yet tried on a real phone.

## Where we are

- The library has 181 transitions in 22 packs. All of them are drawn through one function, `drawTransition` in `engine/draw.js`. Most are canvas 2D drawing: moving, scaling, clipping and blending two flat pictures. A few get help from WebGL (AI morph) or AI (cutout).
- That limits what they can look like. Real bending of light, liquid, cloth, thousands of particles and true 3D depth need a shader that reads both shots for every pixel.
- The effects already have a WebGPU engine (`engine/gpu`), with a WebGL one beside it. Transitions do not use either.
- WebGPU is on by default only on computers. Phones, Firefox and the server's own renderer use WebGL. So **a WebGPU-only transition would be missing on phones**, where many reels are made.

## What we build

100 new transitions, 281 in total. Every one has to pass these rules:

1. **New.** Not a new colour or direction of one of the 181. Where a name comes close, the list says what differs.
2. **The same everywhere.** Preview, thumbnail, phone and export show the same movement. WebGPU gives finer detail, more particles and smoother blur; WebGL gives the same transition with less of it.
3. **Depends only on progress.** The same moment always gives the same picture, so scrubbing backwards, RAM preview and export agree. No simulation that has to run from the start: liquids and particles are calculated directly for any moment.
4. **Starts as shot A and ends as shot B, exactly.** No jump on the first or last frame.
5. **Works with the current options:** speed curve, strength, direction, position on the cut, and colour where it says so. Also on one clip alone (from or to nothing) and in 9:16, 1:1 and 16:9.

### How it is drawn

- **One source for two engines.** Each transition is written once, in WGSL with every type spelled out. A small converter makes the WebGL version from it. So we do not write and keep 200 shaders.
- **Three kinds:**
  - *Picture*: every pixel decides what to read from A and B (glass, liquid, light).
  - *Pieces*: thousands of small parts or a bent sheet with real depth and light (particles, cloth, cubes).
  - *Several steps*: a picture kind that first needs a blurred copy or an edge map (bokeh, oil paint).
- **When the graphics card cannot do it,** or the shader is still being prepared, a plain dissolve is shown in the preview. Export waits until the shaders are ready, so an export never has the dissolve by accident.
- **Speed.** The goal is under 4 ms a frame at 1080p on a normal laptop. During playback on weaker devices it draws at a smaller size with fewer particles; paused and exported frames are always full quality.

## The 100 transitions

*3D* or *pieces* marks the "pieces" kind. ★ gets the flame badge. "Colour" means the user can pick one.

### 1. 2027 trends

| # | Name | What you see |
|---|---|---|
| 1 | Glass lens ★ | A thick round lens glides over the shot; the next shot is already inside it, bent at the rim |
| 2 | Fluted glass ★ | Ribbed glass slides across, both shots stretch in its ribs, then it clears |
| 3 | Mesh gradient ★ | Soft moving colours taken from both shots wash over the cut |
| 4 | Blob merge ★ | Round blobs of the next shot grow, touch and melt together like liquid |
| 5 | Slit scan ★ | Lines of the picture freeze one after another and pull into long streaks |
| 6 | Time slices ★ | The picture is cut in strips; each strip changes a moment after the one before |
| 7 | Speed smear ★ | The shot smears into its own colours, snaps, and the next one un-smears |
| 8 | Infinite zoom ★ | The next shot sits inside this one, again and again; you fall through |
| 9 | Halo ring ★ | A ring of light opens, bends the picture at its edge and leaves the next shot. Colour |
| 10 | Grainy gradient | The shot breaks into fine film grain that gathers again as the next one |

### 2. App & SaaS

| # | Name | What you see |
|---|---|---|
| 11 | Browser window ★ | The shot shrinks into a browser window, which slides away for the next window that opens to full size |
| 12 | Into the phone ★ (3D) | The camera flies into a phone's screen, which becomes the next shot |
| 13 | Bento grid ★ | The shot splits into rounded tiles of different sizes that turn over one by one |
| 14 | Dashboard build ★ (pieces) | The next shot arrives as cards from different depths and locks together |
| 15 | Button press ★ | A button is pressed in the middle; its colour spreads and opens into the next shot. Colour |
| 16 | Drag and drop | The shot is picked up as a card, tilts, and is dropped away to show the next |
| 17 | Island ★ | A small black pill at the top stretches open into the whole next shot |
| 18 | UI layers (3D) | The shot lifts apart into three glass layers seen from the side, and closes as the next |
| 19 | Loading skeleton ★ | Grey placeholder shapes with a moving shine fill in with the next shot |
| 20 | Toggle switch | The frame becomes a large switch; it slides over and the other side is the next shot. Colour |

### 3. Liquid & glass

| # | Name | What you see |
|---|---|---|
| 21 | Water drop ★ | A drop falls in the middle; real waves carry the next shot outwards (Ripple only wobbles the picture) |
| 22 | Mercury ★ | Liquid metal reflecting both shots flows in and drains away |
| 23 | Ferrofluid | Black magnetic spikes grow, swallow the shot and sink back. Colour |
| 24 | Honey pour | A thick, see-through flow runs down, bending the picture behind it. Colour |
| 25 | Big wave ★ (3D) | The shot curls over as a wave and breaks with foam |
| 26 | Rain on glass ★ | Drops run down a wet window; each trail wipes it clear to the next shot |
| 27 | Soap film | A thin film in rainbow colours stretches over the frame and pops |
| 28 | Underwater | The picture sinks under moving water light and comes up as the next |
| 29 | Lava lamp | Slow, warm blobs rise and carry the next shot. Colour |
| 30 | Crystal | The picture is seen through a turning cut crystal, with split colours at each face |

### 4. Particles

| # | Name | What you see |
|---|---|---|
| 31 | Particle flow ★ (pieces) | The shot becomes fine dust that streams in curls and lands as the next shot |
| 32 | Sand blow ★ (pieces) | Wind takes the picture away grain by grain, from one side |
| 33 | Galaxy (pieces) | The pixels are drawn into a turning spiral and thrown out as the next shot |
| 34 | Voxel rise ★ (3D) | The picture turns into small cubes that rise by brightness, and settle as the next |
| 35 | Point cloud ★ (3D) | The camera swings around the shot as floating points in space |
| 36 | Confetti burst ★ (pieces) | The shot bursts into paper pieces in its own colours |
| 37 | Fireflies (pieces) | Warm lights leave the shot and light up the next one. Colour |
| 38 | Magnet lines (pieces) | Tiny needles turn to follow an unseen magnet and form the next picture |
| 39 | Flip dots (pieces) | A wall of round discs flips over, as on old station boards |
| 40 | Snowstorm (pieces) | Snow grows thick until all is white, then clears |

### 5. 3D space

| # | Name | What you see |
|---|---|---|
| 41 | Silk cloth ★ (3D) | The shot is a cloth with folds and shine, pulled off the next one |
| 42 | Theatre curtain (3D) | The shot parts in the middle as two heavy curtains |
| 43 | Ribbon twist ★ (3D) | Strips twist lengthwise like ribbons; their back is the next shot |
| 44 | Paper roll (3D) | The shot rolls up into a tube and rolls off |
| 45 | Globe (3D) | The shot wraps around a ball, spins, and opens as the next |
| 46 | Accordion (3D) | Folds in a zigzag with shadows, and unfolds as the next shot |
| 47 | Dominoes ★ (3D) | Tall panels fall against each other in a row |
| 48 | Magic cube ★ (3D) | The shot is one side of a 3 x 3 puzzle cube; its rows turn (Cube turns once, whole) |
| 49 | Corridor flight ★ (3D) | You fly along a corridor with the shots on its walls, into the next one at the end |
| 50 | Carousel (3D) | The camera pulls back to a ring of screens and moves in on the next |

### 6. Light & energy

| # | Name | What you see |
|---|---|---|
| 51 | Portal ★ | A ring of sparks opens a doorway to the next shot. Colour |
| 52 | Black hole ★ | Space bends, the shot is pulled past a bright ring, and the next comes out |
| 53 | Warp speed ★ | Stars stretch into lines, one white moment, and you arrive |
| 54 | Laser cut ★ | A beam cuts a shape with a glowing edge; the piece falls out. Colour |
| 55 | Neon trace | A neon tube draws itself around the frame and closes over it. Colour |
| 56 | Aurora | Curtains of northern light move across and leave the next shot |
| 57 | Plasma arc | Electric threads run from the centre to the edges; what they touch changes. Colour |
| 58 | Blue streaks ★ | Long flat cinema flares sweep out of the bright parts of the shot. Colour |
| 59 | Projector | The shot turns into a beam of light with dust in it, which throws the next shot |
| 60 | Light painting | A bright line writes across the dark and lights the next shot as it goes. Colour |

### 7. Cinema & lens

| # | Name | What you see |
|---|---|---|
| 61 | Lens bokeh ★ | Out of focus with real lens discs from each highlight, then back into focus (Bokeh lays drawn circles on top) |
| 62 | Vertigo ★ | The middle holds still while the background stretches away |
| 63 | Bullet time ★ (3D) | The frame freezes and the camera swings around it to the next |
| 64 | Eye blink ★ | Eyelids close and open, with a soft blur |
| 65 | Shutter blades | Metal camera blades turn shut and open again |
| 66 | Film gate slip | The film jumps in the projector, with its edge and holes showing |
| 67 | Long exposure | Lights leave trails that turn into the next shot |
| 68 | Heat haze | Hot air shakes the picture until it is another one |
| 69 | Old lens swap | Edges darken, the picture turns in the lens and clicks into place |
| 70 | Mirror world | The shot folds along a mirror line that moves across the frame |

### 8. Digital & AI

| # | Name | What you see |
|---|---|---|
| 71 | AI generate ★ | The shot turns to noise and the next one appears out of it in steps, as in an image generator |
| 72 | Prompt scan ★ | A glowing line rebuilds the picture block by block, rough first and then sharp. Colour |
| 73 | Neural net | Points and lines find the shapes of the shot, move, and become the next one. Colour |
| 74 | Wireframe ★ (3D) | The picture becomes a 3D line landscape and fills in again. Colour |
| 75 | Dither ★ | Down to a few colours in a dot pattern, then back up (8-bit dissolve switches blocks) |
| 76 | LED wall | The camera moves into the lights of a video wall and out of another |
| 77 | Broken stream ★ | Blocks of the last picture stay behind, as when a video call breaks up |
| 78 | Cell split ★ | Uneven cells grow like glass or skin; each shows the next shot with a thin edge |
| 79 | Moiré | Two fine patterns turn over each other, and the next shot is in their waves |
| 80 | Barcode | The picture squeezes into vertical bars that widen into the next one |

### 9. Art & craft

| # | Name | What you see |
|---|---|---|
| 81 | Oil paint ★ | The shot turns into thick brush strokes that repaint themselves as the next |
| 82 | Riso print ★ | Three ink colours print one after another, slightly out of line |
| 83 | Stained glass | Coloured glass with lead lines; light passes behind it and changes the picture |
| 84 | Embroidery | The next shot is stitched in, thread by thread |
| 85 | Mosaic (pieces) | Small stone tiles with shadows turn over in a wave from the middle |
| 86 | Woven (pieces) | Strips of both shots are woven through each other, then pulled tight |
| 87 | Pencil hatching | Drawn in pencil lines that follow the light, then coloured in as the next (Edge sketch shows outlines only) |
| 88 | Paper layers ★ (3D) | Cut paper sheets with soft shadows open one behind another |
| 89 | Marbled ink | Swirled ink on water pulls one picture into the other |
| 90 | Clay | The shot is pressed like soft clay with finger marks, and smoothed out as the next |

### 10. Nature

| # | Name | What you see |
|---|---|---|
| 91 | Bloom ★ | A flower opens petal by petal; the next shot is on the petals |
| 92 | Petal storm ★ (pieces) | Blossom flies through and takes the shot with it. Colour |
| 93 | Autumn leaves (pieces) | Leaves cover the frame and blow off |
| 94 | Dry earth (3D) | The ground cracks into plates that sink away |
| 95 | Coral growth | Branches grow over the shot in natural patterns |
| 96 | Contour map ★ | Height lines spread over the shot; it changes level by level. Colour |
| 97 | Dunes | Sand ripples travel over the picture and cover it |
| 98 | Feathers (pieces) | The shot is a wing of feathers that opens |
| 99 | Butterflies ★ (pieces) | The shot breaks into butterflies that fly off |
| 100 | Tornado (3D) | The picture is wound up into a funnel and unwound as the next |

## The library with 281 transitions

- The new packs come after "2026 trends", with "2027 trends" on top. Packs stay closed until opened, as now.
- **Favourites and Recent** at the top, as the effects and sounds have.
- Search also looks at the description, so "water" or "app" finds something.
- Thumbnails move on hover, as now. They share one small picture of the engine, so opening a pack stays quick.
- Hindi pack names. AI assistants get all 100 through `set_transition`, each with a line on what it suits.
- **Matching sound (optional):** a switch, off to begin with, that puts a fitting effect from the sound library on the cut (Portal: magic wand; Water drop: water drop).

## Phases

| Phase | What | New transitions |
|---|---|---|
| 1 | The transition engine: one source for WebGPU and WebGL, thumbnails, export waits for shaders, fallback. Proved with "2027 trends" | 10 |
| 2 | App & SaaS, Liquid & glass | 20 |
| 3 | The "pieces" kind: Particles, 3D space | 20 |
| 4 | Light & energy, Cinema & lens | 20 |
| 5 | Digital & AI, Art & craft, Nature | 30 |
| 6 | Library: Favourites, Recent, better search, Hindi, AI assistants, matching sound; speed on weak devices; full test | 0 |

Each phase ends with something that works. I suggest looking at phase 1 before the rest: the look and speed are decided there.

## How it is checked

For all 100, by script, on WebGPU and on WebGL:
- first frame equals A and last frame equals B;
- the same progress gives the same picture twice, also when scrubbing backwards;
- the two engines show nearly the same picture (particle ones are compared at a small size);
- no empty or broken frame in 9:16, 1:1 and 16:9, and with only one clip;
- time per frame is measured and slow ones are fixed.

By eye: a sheet of five moments for each transition, and a test export.

## Risks

- **Two graphics engines.** The converter must stay small and strict. If a transition cannot be converted, its WebGL version is written by hand.
- **Old phones.** The particle and 3D ones are the heaviest, so they get fewer pieces there. I can test phone size here but not a real phone.
- **First use.** A shader takes a moment to prepare the first time. The project's own transitions are prepared when it opens, and others when their pack is opened.
- **Taste.** "Trending" is partly judgement. CapCut's own page for 2026 names speed ramps, glitch, spin and light leaks, most of which we have. I found no reliable source on 2027, so the new packs follow what I judge current in product films: glass, soft gradients, interface motion, particles and real depth.

## Not in this plan

- No change to the 181 existing transitions. Projects that use them look the same.
- No bought packs or stock overlays: everything is calculated in the app.
- No AI video generation between two shots (that costs money for each use and needs an outside service).

Sources: [CapCut: which transitions are trending in 2026](https://www.capcut.com/help/capcut-transitions), [Codrops: WebGPU fluids](https://tympanus.net/codrops/2025/02/26/webgpu-fluid-simulations-high-performance-real-time-rendering/), [three.js forum: particles transition](https://discourse.threejs.org/t/particles-transition-bloom/89382.md)
