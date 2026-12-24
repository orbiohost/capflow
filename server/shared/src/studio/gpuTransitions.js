/*
 * The transitions drawn on the graphics card: names, what they look like and suit, and the sound that
 * goes with each. How they are drawn: client engine/transitions/packs (the same ids).
 */
export const GPU_TRANSITION_CATEGORIES = [
  ['trend27', '2027 trends'], ['saas', 'App & SaaS'], ['liquid', 'Liquid & glass'], ['particles', 'Particles'], ['space', '3D space'],
  ['energy', 'Light & energy'], ['cinema', 'Cinema & lens'], ['digital', 'Digital & AI'], ['craft', 'Art & craft'], ['nature', 'Nature'],
];

// id: name | about | sound | hot, colour
const LIST = `
trend27
glassLens: Glass lens | a thick round lens glides in with the next shot bent inside it, premium products and tech | whooshSoft | hot
flutedGlass: Fluted glass | both shots stretch in the ribs of a sliding glass, clean and modern brands | shimmer | hot
meshGradient: Mesh gradient | soft moving colours of both shots wash over the cut, apps, AI and beauty | glow | hot
blobMerge: Blob merge | round blobs of the next shot grow and melt together, playful brands and apps | plop | hot
slitScan: Slit scan | lines of the picture freeze and pull into long streaks, music and fashion | whooshDeep | hot
timeSlices: Time slices | upright strips change one after another, sport, fashion, city | whooshFast | hot
speedSmear: Speed smear | the shot smears into its own colours and snaps into the next, fast edits | whip | hot
infiniteZoom: Infinite zoom | the next shot sits inside this one again and again, hooks and stories | zoomIn | hot
haloRing: Halo ring | a ring of light opens and bends the picture at its edge, launches and reveals | reveal | hot #bfe3ff
grainGradient: Grainy gradient | the shot breaks into fine film grain and gathers again, moody and artistic | static
saas
browserWindow: Browser window | the shot shrinks into a browser window and the next window takes its place, websites and web apps | open | hot
intoPhone: Into the phone | the camera flies into a phone screen that becomes the next shot, app demos | zoomIn | hot
bentoGrid: Bento grid | rounded tiles of different sizes turn over one by one, features and product pages | refresh | hot
dashboardBuild: Dashboard build | the next shot arrives as cards from different depths and locks together, dashboards and B2B | select | hot
buttonPress: Button press | a button is pressed and its colour opens into the next shot, calls to action | mouseClick | hot #5b5bf6
dragDrop: Drag and drop | the shot is picked up like a card and dropped away, tools and editors | swipe
islandExpand: Island | a small black pill stretches open into the next shot, phones and notifications | open | hot
uiLayers: UI layers | the shot lifts apart into three layers seen from the side, how a product is built | whooshSoft
skeletonLoad: Loading skeleton | grey placeholders with a moving shine fill in with the next shot, apps and speed | complete | hot
toggleSwitch: Toggle switch | the frame becomes a big switch that slides over, before and after, on and off | toggleOn | #34c759
liquid
waterDrop: Water drop | a drop falls and its waves carry the next shot outwards, calm, beauty, drinks | plop | hot
mercury: Mercury | liquid metal flows in and drains away, music, cars, luxury | whooshDeep | hot
ferrofluid: Ferrofluid | black magnetic spikes swallow the shot and sink back, dark tech and music | subDrop | #08090d
honeyPour: Honey pour | a thick see-through flow runs down, food and skin care | whooshLong | #f5a30a
bigWave: Big wave | the shot curls over like a wave and breaks with foam, travel and summer | whooshLong | hot
rainGlass: Rain on glass | drops wipe a wet window clear to the next shot, moody stories and lo-fi | whooshSoft | hot
soapFilm: Soap film | a thin film in rainbow colours stretches over the frame and pops, dreamy and playful | popBubble
underwater: Underwater | the picture sinks under moving water light, travel, dreams, memories | whooshDeep
lavaLamp: Lava lamp | slow warm blobs rise and carry the next shot, retro and relaxed | popBubble | #ff5a36
crystalTurn: Crystal | seen through a turning cut crystal with split colours, jewellery and luxury | sparkle
particles
particleFlow: Particle flow | the shot becomes dust that streams in curls and lands as the next one, tech and trailers | shimmer | hot
sandBlow: Sand blow | wind takes the picture away grain by grain, stories, endings, travel | whooshLong | hot
galaxySpin: Galaxy | the pixels are drawn into a turning spiral and thrown out again, space and music | teleport
voxelRise: Voxel rise | small cubes rise by brightness and settle as the next shot, games, tech, data | powerUp | hot
pointCloud: Point cloud | the camera swings around the shot as floating points, AI and 3D scans | scan | hot
confettiBurst: Confetti burst | the shot bursts into paper pieces in its own colours, wins and parties | popCork | hot
fireflies: Fireflies | warm lights leave the shot and light up the next, night, magic, love | sparkle | #ffd27a
magnetLines: Magnet lines | tiny needles turn after an unseen magnet, science and design | dataStream
flipDots: Flip dots | a wall of round discs flips over like an old station board, retro tech and numbers | typingFast
snowStorm: Snowstorm | snow grows thick until all is white, then clears, winter and Christmas | whooshLong
space
silkCloth: Silk cloth | the shot is a shining cloth pulled off the next one, fashion, cars, unveilings | whooshSoft | hot
theatreCurtain: Theatre curtain | the shot parts as two heavy curtains, shows and announcements | drumRoll
ribbonTwist: Ribbon twist | strips twist like ribbons and their back is the next shot, fashion and music | whooshDouble | hot
paperRoll: Paper roll | the shot rolls up into a tube and off the frame, posters and maps | pageTurn
globeWrap: Globe | the shot wraps around a ball, spins and opens as the next, world, travel, news | spin
accordionFold: Accordion | folds in a zigzag with shadows and unfolds as the next shot, brochures and lists | pageTurn
dominoFall: Dominoes | tall panels fall against each other in a row, cause and effect | bounce | hot
magicCube: Magic cube | rows of a puzzle cube turn to the next shot, games, ideas, solutions | clickSoft | hot
corridorFlight: Corridor flight | a flight along a corridor of pictures into the next shot, portfolios and trailers | whooshLong | hot
screenCarousel: Carousel | the camera pulls back to a ring of screens and moves in on the next, galleries and features | whoosh
energy
sparkPortal: Portal | a ring of sparks opens a doorway to the next shot, fun, fantasy, travel | magicWand | hot #ff9a2e
blackHole: Black hole | space bends and pulls the shot past a bright ring, space and big reveals | suckIn | hot
warpSpeed: Warp speed | stars stretch into lines, one white moment, and you arrive, tech and games | riserShort | hot
laserCut: Laser cut | a beam cuts a glowing line and the piece falls out, tech and action | laser | hot #ff3b3b
neonTrace: Neon trace | a neon tube draws itself around the frame and closes over it, nightlife and music | powerUp | #ff3df2
auroraVeil: Aurora | curtains of northern light move across, travel, calm, wonder | shimmer
plasmaArc: Plasma arc | electric threads run out from the centre and change what they touch, energy and tech | glitchShort | #8f7bff
blueStreaks: Blue streaks | long flat cinema flares sweep out of the bright parts, trailers and cars | whooshDeep | hot #4aa8ff
projectorBeam: Projector | the shot turns into a beam of light with dust that throws the next, memories and cinema | typewriter
lightPainting: Light painting | a bright line writes across the dark and lights the next shot, night and art | magicWand | #ffe28a
cinema
lensBokeh: Lens bokeh | out of focus with real lens discs and back, weddings, films, beauty | whooshSoft | hot
vertigoZoom: Vertigo | the middle holds still while the background stretches away, tension and realisation | riserShort | hot
bulletTime: Bullet time | the frame freezes and the camera swings around to the next, action and sport | whooshDeep | hot
eyeBlink: Eye blink | eyelids close and open with a soft blur, point of view, dreams, waking up | whooshSoft | hot
shutterBlades: Shutter blades | metal camera blades turn shut and open again, photography | camera
filmGate: Film gate slip | the film jumps in the projector with its edge showing, retro and memories | static
longExposure: Long exposure | lights leave trails that turn into the next shot, city nights and cars | whooshLong
heatHaze: Heat haze | hot air shakes the picture until it is another one, summer, desert, memory | whooshSoft
lensSwap: Old lens swap | edges darken and the picture turns in the lens and clicks, photography and vintage | camera
mirrorWorld: Mirror world | the shot folds along a mirror line that moves across, fashion, surreal, music | whooshDeep
digital
aiGenerate: AI generate | noise turns into the next shot in steps like an image generator, AI products | scan | hot
promptScan: Prompt scan | a glowing line rebuilds the picture block by block, AI and software | dataStream | hot #6ee7ff
neuralNet: Neural net | points and lines find the shapes and become the next shot, AI and science | dataStream | #7cc8ff
wireframeLand: Wireframe | the picture becomes a 3D landscape of lines and fills in again, tech and retro 80s | powerUp | hot #22e6c8
ditherDots: Dither | down to a few colours in a dot pattern and back, retro computers and art | blip | hot
ledWall: LED wall | the camera moves into the lights of a video wall and out of another, stage and tech | zoomIn
brokenStream: Broken stream | blocks of the last picture stay behind like a bad video call, glitch and drama | glitch | hot
cellSplit: Cell split | uneven cells grow with thin edges, science, health, modern design | popBubble | hot
moireWaves: Moire | two fine patterns turn over each other and show the next shot, design and music | glow
barcodeBars: Barcode | the picture squeezes into bars that widen into the next, shops and data | scan
craft
oilPaint: Oil paint | thick brush strokes repaint themselves as the next shot, art, food, stories | pencil | hot
risoPrint: Riso print | three ink colours print one after another slightly out of line, posters and zines | pageTurn | hot
stainedGlass: Stained glass | coloured glass with lead lines and moving light, faith, history, festivals | chime
embroidery: Embroidery | the next shot is stitched in thread by thread, handmade and fashion | typingFast
stoneMosaic: Mosaic | small stone tiles turn over in a wave from the middle, food, travel, history | clickSoft
wovenStrips: Woven | strips of both shots are woven and pulled tight, textiles and handmade | swipe
pencilHatch: Pencil hatching | drawn in pencil lines that follow the light, then coloured in, ideas and learning | pencil
paperLayers: Paper layers | cut paper sheets with soft shadows open one behind another, children and stories | pageTurn | hot
marbledInk: Marbled ink | swirled ink on water pulls one picture into the other, art, books, beauty | whooshSoft
clayPress: Clay | pressed like soft clay with finger marks and smoothed as the next, handmade and playful | plop
nature
flowerBloom: Bloom | a flower opens petal by petal with the next shot on it, beauty, love, spring | shimmer | hot
petalStorm: Petal storm | blossom flies through and takes the shot along, weddings, love, festivals | chime | hot #ff9ec4
autumnLeaves: Autumn leaves | leaves cover the frame and blow off, seasons and nature | whooshLong
dryEarth: Dry earth | the ground cracks into plates that sink away, drama, climate, action | slam
coralGrowth: Coral growth | branches grow over the shot in natural patterns, sea, science, art | shimmer
contourMap: Contour map | height lines spread and the shot changes level by level, travel, maps, data | scan | hot #ffffff
sandDunes: Dunes | sand ripples travel over the picture and cover it, desert, travel, calm | whooshLong
featherFan: Feathers | the shot is a wing of feathers that opens, fashion, birds, softness | whooshSoft
butterflies: Butterflies | the shot breaks into butterflies that fly off, love, change, children | sparkle | hot
tornadoTwist: Tornado | the picture is wound into a funnel and unwound as the next, action and drama | spin`;

let cat = '';
export const GPU_TRANSITIONS = LIST.trim().split('\n').flatMap((line) => {
  if (!line.includes(':')) return (cat = line.trim(), []);
  const at = line.indexOf(':'), [name, about, sound, more = ''] = line.slice(at + 1).split('|').map((x) => x.trim());
  const color = more.match(/#\w{6}/)?.[0];
  return [{ id: line.slice(0, at), name, cat, about, sound, ...(more.includes('hot') ? { hot: true } : {}), ...(color ? { color } : {}) }];
});
