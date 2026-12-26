// One line on every entry of list_catalog: how it looks and what it suits, so an assistant can choose
// by the look and not by the name. scripts/check-mcp.js fails when an entry has none.

import { GPU_TRANSITIONS } from '@framity/shared/studio/catalog';

const lines = (text) => Object.fromEntries(text.trim().split('\n').map((l) => {
  const i = l.indexOf(':');
  return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
}));

const PLAIN_TRANSITION_ABOUT = lines(`
velocityZoom: speeds into the picture and out of the next, sport and travel edits
chromaticZoom: zoom with split colours, energetic, music and tech
liquidGlass: the next shot arrives through bending glass, modern and expensive
liquidWarp: both shots melt into each other, dreamy, beauty and music
beatFlash: a bright flash with a small punch, made for a beat
sliceShift: the picture slides apart in strips, graphic and quick
gridReveal: tiles turn over to the next shot, tech and portfolios
parallaxSplit: layers move at different speeds, depth for travel and products
cardSwipe: the shot is swiped away like a card, apps and lists
filmRoll: a film strip rolls on, nostalgic
snapshot: a photo is taken and drops away, memories and travel
brushReveal: painted in with a brush, art, food, handmade
datamosh: smeared digital pixels, edgy music and fashion
doubleExposure: one shot shows inside the other, poetic portraits
kaleido: mirrors that turn, psychedelic and party
ripple: a ring in water from the middle, calm or magic
starburst: rays burst open, playful announcements
morphAI: things move over into the next shot, surprising and smooth
morphZoom: a shape grows into the next scene, clean product videos
morphSpin: morph with a turn, lively
morphLiquid: morph that flows, soft and organic
morphDream: morph with a haze, memories
morphFlash: morph hidden by a flash, beats
cutoutSlideLeft: the person slides in from the right before the scene follows, fashion and creators
cutoutSlideRight: the person slides in from the left first
cutoutSlideUp: the person rises first, introductions
cutoutPop: the person pops up like a sticker, funny and social
cutoutPullIn: the person is pulled towards the viewer
cutoutDrop: the person drops in from above, playful
cutoutSticker: the person as a sticker with a white edge, social
cutoutStay: the person stays while the place changes, travel and outfits
tweenSoftLeft: the camera glides left, elegant slideshow
tweenSoftRight: the camera glides right, elegant slideshow
tweenSoftUp: the camera glides up, clean product scenes
tweenSoftDown: the camera glides down, clean product scenes
tweenSoftZoomIn: gentle move in, leads the eye to a detail
tweenSoftZoomOut: gentle move out, shows the whole
tweenSoftRotate: gentle turn, light and airy
tweenSoftFloat: floats over, calm and dreamy
tweenHighLeft: a fast throw to the left, energetic
tweenHighRight: a fast throw to the right, energetic
tweenHighUp: a fast throw upwards, energetic
tweenHighDown: a fast throw downwards, energetic
tweenHighZoomIn: dives in fast, hooks and sport
tweenHighZoomOut: shoots out fast, reveals
tweenHighSpin: a whirl, party and gaming
tweenHighOrbit: swings round in an arc, products
tweenHighElastic: overshoots and springs back, playful
dissolve: one shot fades into the other, time passing, calm stories
fade: through black, the end of a chapter
fadeWhite: through white, memories, weddings, bright endings
blur: out of focus and back, soft and neutral
slideLeft: the next shot covers from the right, simple and clear
slideRight: the next shot covers from the left
slideUp: the next shot covers from below, social feeds
slideDown: the next shot covers from above
push: pushes the old shot out to the left, clean steps and lists
pushRight: pushes out to the right, going back a step
pushUp: pushes upwards, like scrolling
pushDown: pushes downwards
whipLeft: a fast camera swing with blur, action and vlogs
whipRight: a fast camera swing the other way
swipeUp: a finger swipe, stories and apps
wipeLeft: a straight edge passes to the left, news and before/after
wipeRight: a straight edge passes to the right, before/after
wipeUp: a straight edge rises
wipeDown: a straight edge falls
circle: a circle opens, playful, cartoons
iris: a camera iris closes and opens, old films
clockWipe: turns like a clock hand, time passing
splitOpen: opens like doors, reveals and titles
blinds: slats turn, presentations
diamond: a diamond opens, elegant or retro
heart: a heart opens, love and weddings
zoomIn: moves into the picture, going deeper
zoomOut: moves back, the bigger view
zoomPunch: one hard zoom hit, hooks and beats
spin: the picture turns round, fun
roll: rolls over sideways, lively
flip: turns over like a card, before/after
cube: sides of a 3D cube, presentations and portfolios
stretch: pulls the picture like rubber, playful
bounce: lands with a bounce, children and fun
shake: a short shake, impact
glitch: broken digital picture, tech, games, horror
rgbSplit: colours come apart, music and tech
pixelate: big pixels and back, games and tech
vhs: tape noise, 80s and 90s
tvOff: an old TV switches off, endings
flashWhite: a white flash, photos and beats
strobe: quick flashes, clubs (not for sensitive viewers)
lightLeak: warm light spills over, film look, weddings, travel
filmBurn: the film burns through, nostalgic
shine: a sweep of light, luxury and logos
rays: light rays open up, uplifting, devotional
flare: a lens flare passes, cinematic, cars
leakPink: pink light, romance, beauty
leakGold: golden light, festive, weddings
glow: brightens softly over, dreamy
prism: rainbow edges, music and fashion
bokehFade: soft balls of light, festive evenings
seamZoomIn: an unbroken dive from shot to shot, travel and property
seamZoomOut: an unbroken pull out, reveals
seamSpin: an unbroken turn, action
seamSlideLeft: an unbroken sweep to the left, tours
seamSlideRight: an unbroken sweep to the right, tours
seamSlideUp: an unbroken sweep up, buildings
seamSlideDown: an unbroken sweep down
swirl: twists into a whirl, magic
zoomBlur: rushing blur inwards, speed
zoomBlurOut: rushing blur outwards, speed
spinBlur: turning blur, dizzy and wild
dreamBlur: milky blur, flashbacks
focusPull: focus moves from one shot to the next, films and interviews
camPanLeft: the camera pans on, natural
camPanRight: the camera pans on to the right, natural
camTiltUp: the camera tilts up, tall things
camTiltDown: the camera tilts down
barrelRoll: the camera rolls over, FPV and sport
dolly: the camera pushes past, cinematic
handheld: a small human wobble, documentary
motionTween: matching shapes move over, interface videos
morph: a plain blend with movement, similar shots
lumaReveal: bright parts change first, cinematic landscapes
shadowReveal: dark parts change first, moody
depthPop: near things change first, 3D feeling
colorPop: colours arrive one after another, bright brands
thermalScan: a heat camera scan, science and spy
hologram: a flickering hologram, science fiction, AI
edgeSketch: turns to a drawing and back, making-of, art
neonEdges: glowing outlines, night, music, games
paperTear: paper is torn off, handmade, news, true crime
pageCurl: a page turns, books and stories
origamiFold: folds up, craft and education
crumple: crumpled paper, a rejected idea, humour
comicHalftone: comic dots, humour and pop art
newsSpin: a spinning newspaper, old news, humour
glassShatter: breaks like glass, impact, before a drop
impactBurst: a hit with flying pieces, sport and games
puzzle: jigsaw pieces, solutions and teams
disintegrate: turns to dust, drama, goodbye
tileFlip: tiles flip, portfolios
blocksFall: blocks fall away, games and children
inkBloom: ink spreads in water, poetic, festive, titles
watercolor: washes of paint, art, children, nature
paintDrip: paint runs down, art and street
splatter: paint thrown at the picture, fun and sport
smokeDissolve: smoke takes it away, mystery, cars, food
twirl: spins like a whirlpool, magic
meltDown: melts and runs down, surreal
burnAway: burns from the edge, drama
floodRise: water rises, sea and rain
lightning: struck by lightning, power, trailers
frostFreeze: ice grows over, winter, cold drinks
cloudPass: clouds pass, flying, travel, dreams
bubbles: bubbles rise, children, drinks, sea
eclipse: a dark disc passes, space, drama
pixelDissolve: scattered pixels, tech and games
pixelSort: pixels run down in lines, digital art
matrixRain: green code falls, hackers, AI
asciiArt: turns to letters, developers
crtRoll: a rolling old screen, retro
tvStatic: noise between channels, retro, horror
hexReveal: hexagons, tech and science
spiralWipe: a spiral, hypnotic
fanReveal: a fan opens, elegant, Asian themes
checkerboard: chess squares, retro and racing
zigzag: a saw-tooth edge, comic and playful
targetRings: rings close on a point, focus and goals
appSwitch: like changing apps on a phone, app demos
glassCard: a glass card slides over, interfaces
splitScreen: both side by side for a moment, comparisons
pipExpand: a small window grows to full, reactions and demos
shakeCamera: a camera shake on the cut, action
shakeZoom: shake with zoom, hooks and gaming
shakeTremble: a nervous tremble, tension
shakeWhip: shake with a swing, fast vlogs
shakeRgb: shake with split colours, music
shakeEarthquake: a heavy long shake, disasters, big drops
shakeImpact: one hard knock, hits and stamps
shakeBlur: shake with blur, fights and running
`);
/** The GPU ones bring their own line. */
export const TRANSITION_ABOUT = { ...PLAIN_TRANSITION_ABOUT, ...Object.fromEntries(GPU_TRANSITIONS.map((t) => [t.id, t.about])) };

export const EFFECT_ABOUT = lines(`
blur: out of focus, hides a background behind a title
zoomBlur: streaks towards the middle, speed and shock
spinBlur: turning streaks, dizziness
motionBlur: smears movement, speed
tiltShift: only a strip is sharp, places look like toys
glitch: broken digital picture, tech and horror
rgbSplit: colours pulled apart, music and energy
chromatic: coloured edges, a slight lens flaw, edgy
mirror: half the picture mirrored, symmetry
kaleidoscope: turning mirrors, psychedelic
pixelate: big squares, hides things or looks like a game
fisheye: a round wide lens, skate and fun
swirl: twisted round the middle, magic
wave: the picture sways, heat, water, dreams
ripple: rings in water
jelly: wobbles like jelly, humour
neonEdges: only glowing outlines, night and games
sketch: a pencil drawing
comic: thick lines and flat colours
halftone: printed dots, pop art
posterize: few flat colours, posters
emboss: a grey relief
duotone: two colours only, modern covers
colorPop: one colour stays, the rest grey
rainbow: colours run through, party
thermal: a heat camera
nightVision: green night camera
invert: negative colours, a short shock
vhs: old video tape, 80s and 90s
crt: lines of an old screen
grain: film grain, takes off the digital look
oldFilm: scratches and flicker, silent films
dither: few colours in dots, old computers
glow: bright parts shine softly, dreams and neon
bloom: strong shine, fantasy
shine: a light sweeps over, logos and products
lensFlare: sun in the lens
flash: one white flash, beats and photos
vignette: dark corners, eyes go to the middle
shake: the camera shakes, action
zoomPulse: zooms in and out in a rhythm, music
strobe: flashes, clubs (not for sensitive viewers)
`);

export const FILTER_ABOUT = lines(`
cinematic: deep contrast, slightly cool shadows, films
teal-orange: warm skin before blue shadows, blockbusters, travel
vintage: washed and yellowish, memories
bw: plain black and white, portraits
noir: hard black and white, crime, drama
warm: golden, homes, food, family
cool: bluish, tech, winter, distance
vivid: strong colours, food, travel, sport
fade: lifted blacks, calm lifestyle
moody: dark and muted, stories
sunset: orange and pink, romance, travel
cyberpunk: magenta and cyan, night cities, games
pastel: light and soft, beauty, children
sepia: brown, old photographs
film: like photo film, natural and soft
`);

export const TEXT_ANIM_ABOUT = lines(`
none: just there
fade: appears softly, goes with everything
slideUp: rises into place, clean
slideDown: comes down into place
slideLeft: comes in towards the left
slideRight: comes in towards the right
pop: grows with a small overshoot, social and playful
bounce: lands and bounces, fun
typewriter: letter by letter as if typed, tech, letters, suspense
blur: comes into focus, elegant
rotate: turns into place, lively
letters: letters follow each other
wordPop: words pop one by one, hooks
wordRise: words rise one by one, clean and modern
lineSlide: line after line, lists and news
boxReveal: a box passes and leaves the text, corporate and design
highlight: a marker runs over it, key messages
softBlur: words come into focus one by one, calm and premium
wordBounce: words bounce in, children and fun
splitUpDown: halves meet from above and below, titles
`);

export const LOOP_ANIM_ABOUT = lines(`
none: stands still
pulse: grows and shrinks gently, buttons
wave: letters move up and down, fun
shake: trembles, anger, cold, alarm
float: drifts, calm
flicker: like a failing neon tube
swing: hangs and swings, signs
rainbow: colours run through, party
`);

export const ANIMATOR_ABOUT = lines(`
fadeChars: letters fade in, quiet and elegant
riseWords: words rise while they fade in, clean product videos
dropChars: letters fall in, turning, playful
popChars: letters pop up, social hooks
blurWords: words come into focus from large, premium
randomChars: letters appear in no order, mystery
slideLines: whole lines slide in, news and lists
trackIn: letters come together from far apart, film titles
typeOn: typed, tech and suspense
waveLoop: an endless wave through the letters
highlight: a colour runs along the words
jitter: nervous hand-made trembling, retro and horror
flipChars: letters flip in 3D, posters
tiltWords: words tilt up in 3D, trailers
flyThrough: letters fly in past the camera, big openings
decode: random letters turn into the text, hackers, AI
outlineSweep: an outline runs along, neon
growUp: letters grow from the line, modern
spinLoop: letters turn one after another, endless
outFall: letters fall out, an exit with humour
loopWave: a soft endless wave
loopRipple: sizes ripple along, endless
loopSway: sways like grass
loopBreathe: widens and narrows slowly, calm
loopSnake: letters crawl like a snake
loopHop: letters hop one by one, children
loopTurn: letters turn in 3D, endless
loopRoll: letters roll over in 3D, endless
loopDepth: letters come and go in depth
loopBlink: letters blink, signs
sweepColour: a colour passes through, again and again
sweepGrow: a swell passes through
sweepWords: one word after another stands out, slogans, lyrics
sweepBlur: focus passes through, dreamy
sweepOutline: filled turns to outline as it passes
sweepLift: letters lift as it passes, light and friendly
`);

export const LOOK_ABOUT = lines(`
fade: only opacity, neutral
rise: from below, clean
drop: from above, heavier
fromLeft: from the left, reading direction
fromRight: from the right
bounce: springs into place, fun
pop: from nothing with overshoot, social
shrink: from very large, impact
blur: out of focus to sharp, elegant
blurRise: sharpens while it rises, premium, product videos
blurZoom: sharpens out of a zoom, trailers
spin: turns into place, playful
swing: swings on its line, signs
tilt: leans, then stands up, editorial
grow: grows from the baseline, modern
open: opens sideways, stylish
squash: soft like rubber, cartoons
skid: slides in and brakes, fast and funny
spread: letters move apart into place, film titles
flip: flips over in 3D, posters
tumble: tips over in 3D, playful
near: comes from the camera, impact
far: comes from far away, space, epic
storm: blown in from everywhere, drama
ink: the outline first, then the fill, design and fashion
glint: a flash of colour as it lands, tech, awards
decode: random letters first, hackers, AI
`);

export const TEXT_STYLE_ABOUT = lines(`
plain: neutral white, a start for your own look
title: big and heavy, main titles
subtitle: smaller second line under a title
shadow: friendly rounded letters with a soft shadow, vlogs
outline: tall yellow letters with a black edge, social
body: small readable text, explanations
bg-block-light: dark text on one white box, always readable
bg-block-dark: white text on one dark box, over busy footage
bg-fit-light: white box that follows every line, stories
bg-fit-dark: dark box that follows every line, stories
bg-bars-light: white bar per line, news and facts
bg-bars-dark: dark bar per line, news and facts
bg-words-light: a white box per word, playful social
bg-words-dark: a dark box per word, playful social
bg-underline-light: marker under dark text, tips, notes
bg-underline-dark: marker under white text, tips, notes
hi-rashifal: Hindi, tall yellow, horoscopes
hi-subah: Hindi, soft cream, good morning wishes
hi-dhyan: Hindi, a warning box, attention
hi-nayi: Hindi, a label for a new video
hi-khabar: Hindi, a news strip
hi-dekhen: Hindi, bold yellow, must watch
hi-tarika: Hindi, a tidy box, easy ways and tips
hi-dhanyavad: Hindi, thank you at the end
hook: tall white capitals, the first seconds of a Reel
pov: a small white label, POV jokes and stories
hype: round yellow letters, excitement, games
red-tag: white on red, sales, live, breaking
subscribe: a button look, asks to subscribe
comment: like a comment bubble, questions of viewers
big-number: huge numbers, statistics, prices
question: a question sticker, quizzes, polls
dev-ram: saffron Hindi, Ram bhakti, Ram Navami
dev-shiv: cool white Hindi, Shiv mantras
dev-mahadev: heavy Hindi, Mahadev, strong posts
dev-radhe: soft pink Hindi, Radha Krishna
dev-diwali: golden Hindi, Diwali wishes
dev-mata: white on red Hindi, Navratri, Mata
neon-pink: a pink neon sign, nightlife, beauty
neon-blue: a blue neon sign, tech, night
cyber: cold blue capitals, science fiction, games
gold-glow: golden serif, awards, luxury, festivals
serif-italic: a slanted serif, quotes, fashion
script: handwriting, weddings, invitations
minimal: small and quiet, brands, architecture
display-serif: a large cream serif, magazines, stories
`);

export const FONT_ABOUT = lines(`
Montserrat: wide geometric sans, works everywhere, titles and captions
Poppins: round and friendly, social, lifestyle
Inter: neutral and very readable, interfaces, small text
Anton: tall and heavy, hooks, posters
Bebas Neue: tall capitals, film, sport, numbers
Bangers: comic letters, humour, games
Archivo Black: very heavy, bold statements
Alfa Slab One: heavy slab, western, food, posters
Playfair Display: elegant serif, luxury, weddings, quotes
Luckiest Guy: fat cartoon letters, children, fun
Great Vibes: flowing script, weddings, invitations
Dancing Script: casual handwriting, personal notes
Oswald: narrow and firm, news, trailers
Outfit: modern and round, startups, tech
Nunito: soft and warm, education, health
Fredoka: bubbly, children, games, snacks
DM Serif Display: large magazine serif, stories, beauty
Plus Jakarta Sans: fresh sans, apps and SaaS
Inter Tight: Inter set tight, big product titles
Hind: Hindi and English, clear, body text
Mukta: Hindi and English, modern, friendly
Noto Sans Devanagari: Hindi, neutral, every sign is right
Allura: fine script, invitations, signatures
Alex Brush: brush script, weddings, beauty
Khand: Hindi and English, narrow and strong, news, titles
Anek Devanagari: Hindi and English, wide weights, posters, festivals
`);

export const MOTION_ABOUT = lines(`
subscribe: a button that gets clicked, with a bell, end of a hook or video
follow: a profile card with a follow button, creators
like: a heart that bursts, with a count
notification: a phone message slides in, stories and app features
chat: message bubbles one after another, stories, humour, support
swipe: link in bio with an arrow, calls to action
circle: drawn round something by hand, points at a detail
arrow: draws itself towards something
marker: a highlighter stroke under words
callout: a label with a line to a spot, product details, tutorials
burst: short lines around a thing, emphasis
spotlight: darkens all but one place, tutorials
speedLines: manga lines, drama and jokes
counter: a number that counts up, results, prices, followers
progress: a bar that shows how far the video is, keeps people watching
bars: a small bar chart that grows
timer: a countdown ring, recipes, sport, offers
checklist: points get ticked, tips, steps, benefits
rating: stars fill up, reviews
lowerThird: name and role of a speaker, interviews, news
location: a pin with a place name, travel, property
badge: a sale sticker, offers, prices
rec: a camera frame with REC, behind the scenes, horror
map: a route between places, travel, delivery
region: countries or areas light up, news, markets
cursor: a mouse pointer that moves and clicks, product demos
typing: a field in which text is typed, AI prompts, search
device: a phone or browser frame, app pictures
stat: a card with a number, a change and a small line, dashboards
lineChart: a line that draws itself, growth over time
pie: shares of a whole
table: rows and columns, comparisons, prices
subBell: a subscribe button that is clicked, then the bell is clicked and rings, end of a video
subCard: channel picture, name and subscribers with a subscribe button, YouTube, long videos
subPill: a small round play sign that opens into a subscribe pill, short reminder in the middle of a video
subOutline: a thin frame draws itself and fills when clicked, elegant subscribe
sub3d: a thick shiny button that is pushed down, playful subscribe, gaming, kids
subCorner: a small card with a bell in a corner, quiet reminder that does not disturb
subEnd: a full end screen: thank you, channel, subscribe button and two places for videos, last 5 to 20 seconds
followSmall: only a follow button that is tapped, small, next to a face
followName: round picture, name and tick on the video without a card, introductions
followMore: large words "Follow for more" over your handle, end of a reel
followSwipe: a profile card with moving arrows, stories
followQr: a card with a QR code of a link, posters, shops, presentations
doubleTap: two taps and a heart pops up, asks for a like
likeCount: a heart with a number that runs up, small hearts fly, success
commentBubble: a viewer's comment in a speech bubble, reactions, questions
pinnedComment: your pinned comment with likes, points to the comments
replyComment: the "replying to" card on top of an answer video, reels and shorts
savePost: a save button that fills, tips and lists worth keeping
sharePost: a share button whose arrow flies off, asks to send the video on
handleBar: your handle opens out of an icon, simple credit
accounts: handle, website, email and phone in rows, contact at the end
nameCard: round picture with name and job, who speaks
storyRing: a picture with the ring of a new story, announcements
liveBadge: a red LIVE sign with the number of viewers, streams
followers: a large number that counts up with confetti, milestones, thank you
dots: three moving dots of somebody who writes, suspense before a message
incomingCall: a phone that rings with two buttons, jokes, stories
reminder: a reminder slides in, dates, end of a sale
emailNote: an email slides in, orders, newsletters
tapHere: a hand taps under your words, points at a button or link
swipeLeft: words with moving arrows, carousels
partTwo: a stamp "PART 2 coming soon", series
waitFor: words that wobble over a bar that fills, keeps people watching
orderNow: a shiny button with a cart, shops, food, offers
`);

export const LAYER_EFFECT_ABOUT = lines(`
gaussianBlur: smooth blur, backgrounds, soft shadows
directionalBlur: blur along one direction, speed
radialBlur: blur that zooms or turns round a point
sharpen: crisper details
brightnessContrast: lighter, darker, more contrast
hueSaturation: turns or strengthens all colours
levels: black, white and middle point
exposure: brightness as in a camera
tint: maps dark and light to two colours
tritone: maps dark, middle and light to three colours
gradientMap: colours by brightness, posters and covers
blackWhite: black and white with a say for every colour
vibrance: strengthens weak colours, spares skin
photoFilter: a coloured glass before the lens
invert: negative
posterize: few flat steps of colour
threshold: only black and white, stencils
waveWarp: waves along the layer, flags, water
twirl: twists round a point
bulge: swells or pinches, a magnifier, jokes
ripple: rings in water
cornerPin: pulls the four corners, puts a picture on a screen or sign
mirror: mirrors along a line
offset: moves the picture with its end joined to its start, endless backgrounds
turbulentDisplace: wobbly organic edges, smoke, flags, liquid text
displacementMap: bent by another layer, water, glass, cloth
fill: one flat colour over the layer
gradientRamp: a two-colour gradient
fourColorGradient: a soft four-colour background that can move
fractalNoise: clouds, fog, moving textures
checkerboard: a chess pattern
refineEdge: better hair and edges after a cut-out
simpleChoker: a cut-out a little smaller or larger
keylight: green screen, takes a colour out
glow: a soft shine, neon, titles, magic
findEdges: only outlines, drawings
emboss: a relief
mosaic: big pixels, hides faces and plates
vignette: darker corners, eyes to the middle
dropShadow: a shadow behind, lifts text and cards
noise: digital noise
addGrain: film grain, less digital
linearWipe: uncovers along a line, simple reveals
radialWipe: uncovers like a clock, timers, circles
venetianBlinds: uncovers in strips
curves: exact control of light and colour
lumetri: whole colour correction in one effect
lensBlur: blur like a real lens, with bright discs
echo: copies trail behind a movement, dance, sport
posterizeTime: fewer frames, stop-motion look
stroke: an outline round text or cut-outs, stickers
longShadow: a long flat shadow, flat design
letterbox: black bars, cinema format
lightLeak: warm light spilling in, film look
scanlines: lines of an old screen
lensDistortion: round like a wide lens, or takes that away
multiScreen: the picture several times, music videos
autoZoom: a slow zoom without keyframes, photos
handheld: a small natural camera wobble
bassTreble: more or less bass and treble
highLowPass: muffled or thin sound, behind a wall, telephone
parametricEq: exact tone control
audioDelay: echoes
reverb: the sound of a room, hall or church
stereoMixer: left and right, width
backwards: plays the sound backwards
particles: sparks, dust, confetti, fire, stars
polarCoordinates: bends the picture into a circle, tunnels, tiny planets
spherize: on a ball
kaleidoscope: turning mirrors, patterns
chromaticAberration: coloured edges of a cheap lens, energy
lightRays: rays from bright parts, titles, holy light
anamorphic: long blue streaks from lights, cinema
halftone: printed dots, pop art
glitch: digital breaks, tech and horror
oilPaint: looks painted
cartoon: flat colours with lines
dither: few colours in dots, old computers
channelMixer: mixes red, green and blue anew
colorBalance: tints shadows, middle and lights apart
changeColor: turns one colour into another, a red car to blue
linearColorKey: takes one colour out, plain backgrounds
spillSuppressor: takes the green shine off after keying
iris: uncovers with a circle or star
blockDissolve: uncovers in blocks
gradientWipe: uncovers by the brightness of a picture, ink, smoke
cellPattern: cells, crystals, tiles
grid: lines, tech backgrounds
radioWaves: rings that spread, signals, sound
caustics: light on the floor of a pool
bloom: strong shine of bright parts, fantasy
lensFlare: sun or lamp in the lens
edgeGlow: a light running round the edge, cards, buttons
ascii: made of letters, developers
colorRange: takes out a range of colours
differenceMatte: keeps what differs from an empty shot
matteChoker: cleans holes and edges of a cut-out
filmLook: grain, soft light and colour of film in one
autoLevels: corrects light by itself
audioSpectrum: bars or lines that dance to the sound
audioWaveform: the sound as a line, podcasts
pixelSort: pixels drawn out in lines, digital art
keyCleaner: repairs edges after keying
rain: falling rain, moods
snow: falling snow, winter, Christmas
cardWipe: cards turn over to another picture
writeOn: a brush writes along a path, handwriting
innerShadow: a shadow inside the edge, pressed in
innerGlow: light inside the edge
bevel: raised edges, buttons, metal text
motionTile: repeats the picture past its edges, seamless moves
roughenEdges: torn, rusty or eaten edges, grunge, paper
progressiveBlur: blur that grows to one side, modern overlays under text
lightBeam: a line of light, laser, underline
transform: a second position, scale and turn, with real motion blur
bezierWarp: bends the sides, labels on bottles
meshWarp: bends by a grid of points
liquify: pushes and swells parts by brush
setMatte: takes its transparency from another layer
unmult: makes black see-through, fire and light on black
minimax: thickens or thins shapes
lumaKey: takes out dark or bright parts
extract: takes out a range of brightness
advancedLightning: branching lightning, electricity
vegas: lights running along outlines, signs
pixelMotionBlur: motion blur made from the footage
removeGrain: less noise in dark footage
deflicker: takes flicker out of time-lapses and lamps
depthBlur: focus of a large camera (after ai_video depth)
depthFog: mist in the distance (after ai_video depth)
depthLight: a lamp in the scene (after ai_video depth)
compressor: loud and quiet closer together, clear voices
gate: silence between words, less room noise
deesser: softer sharp s sounds
shatter: breaks into pieces that fly
pixelPolly: shatters quickly into triangles
cardDance: tiles that move by a picture, stage openings
foam: bubbles
waveWorld: a water surface from above, for displacementMap
mrMercury: blobs that flow together, lava lamp
ballAction: made of little balls
hair: grows hair or grass
particlePlayground: letters or dots that fall, blow and pile up
bendIt: bends between two points, grass, arms
magnify: a magnifying glass
timewarp: slow motion with new frames in between
timeDisplace: parts of the picture run later, stretched people
wideTime: several moments at once, ghostly
setChannels: channels taken from other layers
shiftChannels: swaps colour channels
calculations: mixes channels of two layers
blendLayer: mixes with another layer
scribble: filled with hand-drawn scribbles, handmade
timecode: a running time, raw footage look
numbers: numbers, dates, random digits, counters
paintBucket: fills one area with colour
compoundBlur: blurred by the brightness of another layer
bilateralBlur: smooths skin and noise, keeps edges
unsharpMask: controlled sharpening
channelBlur: blurs single colours, glowing edges
vectorBlur: smears along the shapes, painted look
shadowHighlight: opens dark parts, calms bright ones
colorama: runs through a palette, psychedelic, heat
equalize: spreads the brightness evenly
changeToColor: turns one colour into an exact other one
colorLink: tinted by the average colour of another layer
videoLimiter: keeps colours inside broadcast limits
applyLut: a colour look from a LUT file
median: removes specks, paint-like
dustScratches: removes dust and scratches
matchGrain: the grain of another clip, for things put into a shot
colorDifferenceKey: keys smoke, glass and hair well
sphere: wraps the layer on a ball, planets
cylinder: wraps the layer on a tube, cans, columns
spotlight: a cone of light, stages
radialShadow: a shadow cast by a lamp near by
texturize: paper, canvas or cloth from another layer
brushStrokes: painted strokes
glassSurface: a glossy glass surface over the layer
plastic: a shiny plastic look, 3D text
burnFilm: film that burns from the lamp
pageTurn: a page turns over
twister: twists round into another picture
jaws: closes and opens with teeth
satin: a silky shine inside, letters
patternOverlay: dots, stripes or checks over the layer
distortion: a rough, overdriven sound
flangeChorus: a wide, swirling sound
modulator: a trembling or metallic sound, robots
tone: a plain tone, beeps
customShader: your own code (set_custom_shader)
`);

export const SHAPE_ABOUT = lines(`
rect: boxes, bars, backgrounds, underlines
roundRect: buttons, cards, labels
circle: dots, rings, avatars, badges
triangle: pointers, play signs, patterns
star: ratings, awards, fun accents
heart: likes, love
arrow: directions, steps
line: dividers, underlines, timelines
speech: what somebody says
burst: offers, comic hits
`);

export const BLEND_ABOUT = lines(`
normal: covers what is below
dissolve: grainy see-through dots where it is half transparent
dancingDissolve: the same dots, moving all the time
darken: keeps the darker of the two, colour by colour
multiply: white disappears, shadows, ink and logos on white
color-burn: darker with stronger colours
linear-burn: darker than multiply, heavy shadows
darker-color: keeps the darker pixel
add: light on light, fire, sparks, lasers
lighten: keeps the lighter of the two
screen: black disappears, light leaks, smoke, glow
color-dodge: burning bright light
lighter-color: keeps the lighter pixel
overlay: more contrast, textures and colour washes
soft-light: gentle contrast, a soft tint
hard-light: strong contrast, hard tint
linear-light: very strong contrast
vivid-light: burnt, saturated contrast
pin-light: replaces only very dark and very bright parts
hard-mix: a few hard colours, posters
difference: inverts by what is below, text that is readable on black and white
exclusion: a softer difference
subtract: takes its colour away
divide: brightens by division, removes a tint
hue: only its hue
saturation: only its strength of colour
color: its colour, the light of what is below, tinting
luminosity: its light, the colours of what is below
stencilAlpha: shows everything below only inside this layer
stencilLuma: shows everything below only where this is bright
silhouetteAlpha: cuts a hole in everything below
silhouetteLuma: cuts a hole where this is bright
alphaAdd: joins two matte edges without a seam
luminescentPremul: for glowing footage with its light in the edges
`);
