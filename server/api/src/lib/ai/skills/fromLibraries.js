// The skills of the libraries in libraries.js, already written for our editor: installed for everybody from
// the start. Written by hand from the originals at the versions named there, in our own words and with our own
// tools; nothing of the originals (code, scripts, commands) is in here. Admin -> AI skills treats them like
// our own: they can be changed, switched off and put back.
//   from  the originals a skill is made of: [repo, path], the main one first
// NOT_VIDEO says of the other originals why there is nothing in them for a video editor.
import { FREE_TEXT } from './libraryLicences.js';

const H = 'heygen-com/hyperframes', E = 'etleba/skills-for-motion', G = 'greensock/gsap-skills', F = 'frankxai/awesome-motion-design-agent-skills';
/** The versions that were read: also what "See skills" shows. */
export const COMMITS = { [H]: '892602e4f8257c95a00a553315ca3e09bec647e4', [E]: 'f299bb057b2cca5c69f51048b9a3269cf308a00a', [G]: 'aed9cfd3277740755f6bfc1155c7aa645403b760', [F]: 'ac77ce122b23f5cd900ef731721be4ff743e78fb' };
const ABOUT = { [H]: ['HeyGen', 'Apache-2.0'], [E]: ['Ethan Barrett', 'MIT'], [G]: ['GreenSock', 'MIT'], [F]: ['frankxai', 'CC0-1.0'] };
const agent = (n) => [H, `.agents/skills/${n}/SKILL.md`], block = (n) => [H, `registry/blocks/${n}/SKILL.md`], hyper = (n) => [H, `skills/${n}/SKILL.md`];
const motion = (n) => [E, `plugins/skills-for-motion/skills/${n}/SKILL.md`], gsap = (n) => [G, `skills/${n}/SKILL.md`], frank = (n) => [F, `skills/${n}/SKILL.md`];

const ALL = ['high', 'lite', 'editor', 'apps'], EDIT = ['high', 'lite', 'apps'], LARGE = ['high', 'apps'];

const SKILLS = [
  // ---- movement ----
  {
    id: 'lib-motion-doctrine', from: [agent('motion-doctrine')], name: 'One continuous movement', about: 'Scenes that flow into each other instead of a row of slides', on: ALL,
    words: ['continuous motion', 'continuous movement', 'one continuous', 'flow between scenes', 'scenes flow', 'feels like slides', 'looks like a slideshow', 'scenes feel disconnected', 'like one camera move', 'ek flow mein'],
    text: `- Choose one main direction for the whole video (left is the usual one). How a scene leaves decides how the next one comes in: same axis, same direction, same speed. Never left, then right.
- Other directions mean something: up = a conclusion, growing = deeper into the same thought, shrinking = something bigger arrives. Use each once or twice.
- Two or three kinds of transition in all: set_transition "push" or "tweenSoftLeft" as the usual one. No dissolves between scenes that belong together.
- Each movement is caused by the one before: click, then the button gives way, then the window opens, on the same frame.
- Nothing floats just to fill time. Bring in the next piece of information, a number that counts, or a slow push-in towards the subject.
- 0.3 to 0.75 s of stillness before the most important moment.
- One entrance at most 0.8 s, exits a quarter shorter, all of a group within 0.5 s.`,
    lite: 'One direction for the whole video: the same transition everywhere ("push"), and every text comes_in "slideRight" or every one "slideLeft", never mixed. Remove movement that only fills time (moves "none"). Leave half a second of stillness before the most important moment.', liteTools: ['transition'],
    plan: 'Each scene follows from the one before ("therefore" or "but"), and one main direction and one kind of cut run through the whole video. A short quiet moment comes right before the most important scene.',
  },
  {
    id: 'lib-cut-the-curve', from: [agent('cut-the-curve')], name: 'Cuts that carry the movement', about: 'Cut in the middle of a movement, so that the eye is carried over', on: EDIT,
    words: ['match cut', 'seamless transition', 'seamless transitions', 'seamless cut', 'cut on movement', 'zoom through', 'smooth cut', 'smooth cuts', 'movement across the cut', 'velocity transition'],
    text: `- The cut lies where both sides are fastest: what leaves speeds up, what comes in is already moving and slows down. Same direction, distance and length.
- Titles and graphics, sideways: out x 0 to -0.12 in 0.3 s, ease [0.7, 0, 0.84, 0], opacity gone after the first 0.1 s; in from x 0.12 to 0 in 0.3 s, ease [0.16, 1, 0.3, 1], opacity from 0.35. Only 12% of the picture, never all the way out.
- Deeper into the same thought: old words scale 1 to 1.2, new ones 0.75 to 1. Something big arrives: old 1 to 0.8, new 1.25 to 1. Growing is answered by growing, shrinking by shrinking. Never two texts at once.
- Word by word: set_text_animator "riseWords", all in the same direction, each word starting before the last one stands.
- Footage: set_transition "whipLeft", "tweenHighLeft" or "seamZoomIn", 0.3 to 0.5 s, in the direction in which things move in the shot.
- One visible focus blur ("focusPull") at most every 8 s. All changes in one batch_edit, then look at the frame before and after each cut with get_frames.`,
    lite: 'Between videos: transition "whipLeft" (or "whipRight", if things move to the right) with 0.4 seconds, the same on every cut. Texts: goes_out "slideLeft" on the old one and comes_in "slideLeft" on the new one, which starts exactly when the old one ends.', liteTools: ['transition'],
  },
  {
    id: 'lib-seam-craft', from: [agent('seam-craft')], name: 'No flash at a cut', about: 'Finds black or white frames between two clips', on: EDIT,
    words: ['white flash', 'black flash', 'flash between', 'black frame', 'black frames', 'blank frame', 'black gap', 'gap between the clips', 'flashes at the cut', 'black screen between', 'beech mein black'],
    text: `- A flash at a cut is the background showing through: a gap between two clips, or two clips that are both half transparent for a moment.
- get_project: compare the end of each clip with the start of the next. A gap: move_clip or trim_clip so that they touch.
- No gap, but it dips: a fade on both sides. Take the opacity keyframes or the fade off one side, or let the earlier clip stay 0.3 s longer underneath.
- Between scenes with see-through parts: one layer over the whole length at the very bottom (add_layer solid) in the darkest colour of the video, or update_project background.
- Check with get_frames from 0.1 s before to 0.1 s after each cut. Only say it is gone when the pictures show it.`,
    lite: 'Compare the end of each video with the start of the next in the list. Where there is a gap, use set_time to let the later one start exactly when the earlier one ends. No gap: set the background with video_shape to a dark colour that suits the video.', liteTools: ['video_shape'],
  },
  {
    id: 'lib-timing-and-easing', from: [motion('timing-and-easing'), gsap('gsap-core'), gsap('gsap-timeline')], name: 'Timing and easing', about: 'Speed, order and overlap of animations', on: EDIT,
    words: ['easing', 'ease in', 'ease out', 'animation timing', 'timing of the animation', 'timing of the animations', 'animation too fast', 'animation too slow', 'animation feels stiff', 'looks robotic', 'feels robotic', 'feels mechanical', 'stagger', 'overlap the animations', 'one after another'],
    text: `- First say what each movement is for: come in, draw the eye, explain or leave. One without a job goes.
- Coming in slows down ("easeOut"), leaving speeds up ("easeIn"), from place to place both ("easeInOut"). "linear" only for turning, counting and slow camera moves. Overshoot ("backOut") for one playful thing, never for text people read or for a chart.
- Small things 0.2 to 0.35 s, titles 0.4 to 0.6, whole pictures 0.6 to 0.9. A longer way takes longer.
- Order: the most important first. The next one starts 0.1 to 0.2 s before the last one is still; lists 0.05 to 0.1 s apart, at most 0.5 s in all, then hold.
- Similar things share one length and one ease.
- A loop ends exactly in the position and at the speed it starts with.
- set_keyframes for all of them in one batch_edit; animate_clips with stagger for a row of things. Judge it at real speed with get_frames close together.`,
    lite: 'Several things one after another: ready_animation with one_by_one 0.08 and seconds 0.5, the same comes_in for all. Own movement: animate with ease "slow end" for coming in, "slow start" for leaving, "smooth" from place to place. Give all of a group the same length.', liteTools: ['ready_animation', 'animate'],
  },
  {
    id: 'lib-directing-cameras', from: [motion('directing-cameras')], name: 'Camera moves', about: 'Push-in, pan, orbit and handheld with a reason', on: EDIT,
    words: ['camera movement', 'camera move', 'camera moves', 'push in', 'push-in', 'pull back', 'pull out slowly', 'dolly zoom', 'handheld look', 'orbit the camera', 'camera pan', 'ken burns', 'cinematic zoom', 'camera angle', 'camera ghumao'],
    text: `- A move has one job: closer = this matters, back = this is the whole, sideways = there is more. No job: hold still.
- Decide what is seen first and last, and frame the last picture first. The face or product keeps room in the direction it looks.
- One picture: scale 1 to 1.06 over the clip, ease "linear"; for drama 1 to 1.15 in 1.2 s, "easeInOut". Move x and y towards the subject in the same time, so that it stays in the frame, and never far enough to show an edge.
- Real depth: make the layers three_d with set_layer and different z (background far, subject near), add_layer camera, then keyframes on its x, y or z. add_layer orbit_null swings round a product: ry -12 to 12.
- Handheld: add_layer_effect "handheld", weak. Never over text to be read.
- Pictures next to each other don't move against each other. A person who looks left keeps looking left after the cut.
- Large, fast or turning moves make people dizzy: at most one in the video.`,
    lite: 'Slow push-in: animate what "size" from 1 to 1.06 over the whole clip, ease "linear". Drama: from 1 to 1.15 in 1.2 seconds. To the side: size 1.15 first, then animate x by at most 0.05, so that no edge shows. One move per clip, not all in the same way.', liteTools: ['animate'],
  },
  {
    id: 'lib-animating-in-3d', from: [motion('animating-in-3d'), motion('developing-looks')], name: '3D and depth', about: '3D titles, objects, light and photos with depth', on: LARGE,
    words: ['3d text', '3d title', '3d scene', '3d look', '3d object', '3d camera', '3d effect', 'in 3d', 'parallax', 'parallax photo', '2.5d', 'add depth', 'more depth', '3d mein', 'थ्रीडी'],
    text: `- Start with the last camera picture and place everything for that. Rough first: positions and camera, then light, then the look.
- 3D title or logo: set_layer three_d true with extrude and material, ry from -35 to 0 in 0.9 s, "easeOut". Text to be read ends facing the camera.
- A simple object: add_layer shape_3d. One key light from the side and above (add_layer light), a weak one from behind to lift it off the background. One light only looks flat, five look like plastic.
- Photo with depth: cut_out_photo for the subject (uses credits: only if the user agrees), the photo again behind it, blurred a little and larger (scale 1.12). Subject z near, background far, camera moves x by 0.04. Small moves: the hole behind the subject must not show.
- Different materials differ in roughness, not only in colour.
- Look with get_frames at start, middle and end: nothing cuts through anything else, no edge is seen.`,
  },
  {
    id: 'lib-cards-3d', from: [block('cuboid-carousel'), block('orbit-card')], name: 'Cards in 3D', about: 'Cards or screens that fly past or turn round, one of them the hero', on: LARGE,
    words: ['carousel', '3d cards', 'cards in 3d', 'card carousel', 'rotating cards', 'floating cards', 'cards fly in', 'screens fly by', 'product carousel', 'rotating product'],
    text: `- Three to eight cards of the same size and corners (set_layer corner_radius 28), with equal gaps, all three_d. They never overlap.
- One null as a handle (add_layer null), all cards with parent on it: the row moves as one.
- Four parts: in from the right in 1 s ("easeOut"), slow glide while the cards turn a little one after another (ry 25 to 0, 0.12 s apart), stop on the hero card for 2 to 3 s, out to the left in 0.8 s ("easeIn").
- The hero faces the camera, 10 to 15% larger; the others are darker (update_clip color brightness -20). Words are only read while it stands still.
- One card alone: in from the side, hold, one full turn (ry 0 to 360 in 1 s, "easeInOut"), hold, out.
- Dark or plain background, one soft shadow (add_layer_effect "dropShadow").`,
  },
  {
    id: 'lib-physics', from: [motion('simulating-physics')], name: 'Weight and falling', about: 'Things that drop, bounce, shatter or scatter believably', on: EDIT,
    words: ['physics', 'gravity', 'falling objects', 'things fall', 'realistic bounce', 'realistic fall', 'drop and bounce', 'bouncing ball', 'shatter', 'break into pieces', 'explode into pieces', 'confetti', 'feels weightless', 'no weight'],
    text: `- Write down the event first: what causes it, when it hits, how it lies at the end. That matters more than detail.
- A fall speeds up: y with "easeIn", 0.35 to 0.6 s. Each bounce is about half as high and shorter; two or three, then still. "bounceOut" does it in one keyframe.
- Heavy: little bounce, slow start, the picture shakes 0.15 s on impact. Light: more bounce, turns while it falls, lands later.
- At the hit: scale wider and flatter (scale 1.1, scaleY 0.88) for 0.08 s, then back, and the sound exactly there (add_sfx align "peak": thud, boing or glassBreak).
- Breaking: add_layer_effect "shatter". Confetti, dust, sparks: "particles", one burst from one point, gone in 1.5 s. Snow and rain: "snow", "rain".
- Many pieces: not all at once; 0.03 to 0.08 s apart and each a little different.
- Prices, numbers and faces stay readable: nothing falls over them.`,
    lite: 'Let it fall with ready_animation comes_in "drop" (heavy) or "bounce" (light), 0.7 seconds; several things with one_by_one 0.08. The rest of the picture feels the hit: once "shake" on the video at the second of the impact.', liteTools: ['ready_animation'],
  },
  // ---- words ----
  {
    id: 'lib-animating-text', from: [motion('animating-text'), gsap('gsap-plugins')], name: 'Text in motion', about: 'Kinetic typography that can still be read', on: EDIT,
    words: ['kinetic typography', 'kinetic text', 'animated text', 'text animation', 'animate the text', 'animate the title', 'animated title', 'lyrics video', 'lyric video', 'word by word', 'letter by letter', 'text animate karo', 'टेक्स्ट एनिमेशन'],
    text: `- Choose the largest piece that makes sense: a whole line for facts, words for a statement, letters only for one to three words.
- The movement shows the meaning: "grow" gets bigger, "fast" flies, "quiet" fades. One idea for each text.
- set_text_animator: "riseWords" for sentences, "popChars" for a loud hook, "blurWords" for calm, "typeOn" for something typed, "decode" for tech, "slideLines" for several lines. One or two in the whole video.
- It stands still and complete for at least 0.3 s a word, never under 1 s. Coming in takes at most a third of its time.
- The key word gets the accent colour or more weight (style_words): one in each line.
- Hindi: by words, never by letters: the signs belong together.
- Numbers that change keep their place. Lyrics or speech: each word starts with its sound or 0.05 s before, with the times from get_transcript.
- Check the busiest moment with get_frames, at phone size.`,
    lite: 'change_text letters: "riseWords" for sentences, "popChars" for a loud hook of one to three words, "blurWords" for calm, "typeOn" for something typed. Hindi: only the ones by words. The same on all texts. Each text stands at least 0.3 seconds for every word: make it longer with set_time if needed.',
  },
  {
    id: 'lib-title-reveals', from: [block('glass-shard-title'), block('code-slice-hero'), block('wireframe-portal-title'), block('canopy-part-title'), block('frost-sequence-camera-orbit')], name: 'Big title reveals', about: 'One title as an event: shards, flipping letters, a portal, leaves that part', on: EDIT,
    words: ['title reveal', 'text reveal', 'epic title', 'big title reveal', 'glass title', 'letters flip', 'flip into another word', 'word changes into', 'movie title', 'trailer title', 'dramatic title'],
    text: `- One to three words, up to about 18 letters, in a thick font, on a dark plain background. One such title in a video.
- Three parts: something hides or gathers (1 to 1.5 s), it becomes the words (0.8 s, "easeOut"), the words stand still for 2 s or more. Then out, fast.
- Letters from the depth: set_text_animator "flyThrough". Letters turn over: "flipChars". Code becomes words: "decode".
- One phrase turns into another: the first leaves with "outFall" or a flip while the second comes in with "flipChars", the same place and size, from left to right.
- Glass or ice: set_transition "glassShatter" or "frostFreeze" into the title. Leaves or curtains part: "autumnLeaves", "theatreCurtain" or "splitOpen". A portal: "sparkPortal".
- riser before, boom or reveal exactly when the words are complete (add_sfx, align "peak").
- The second line, small, comes 0.5 s after the title stands.`,
    lite: 'change_text letters "flyThrough" (from the depth), "flipChars" (letters turn over) or "decode" (code becomes words) on the title, capitals, one to three words. It stands still for at least 2 seconds. Sound with use_tool: "add_sfx", {"sounds":[{"sound":"boom","time":1.2}]} at the second when the words are complete.',
  },
  {
    id: 'lib-captions-overlay', from: [agent('captions-overlay')], name: 'Captions with one big word', about: 'Normal captions, and the key word large behind the person', on: LARGE,
    words: ['word behind me', 'text behind me', 'word behind the person', 'text behind the person', 'big word behind', 'words behind the speaker', 'text behind the speaker', 'highlight key words in the captions', 'text mere peeche', 'peeche text'],
    text: `- Captions carry what is said, in front and small. Fillers and stutters are left out of them.
- Only the peak of a thought becomes one big word behind the person: one in a short clip, about one for each part of a long one, never two close together.
- Behind the person: duplicate_clips of the shot, the copy on the top track at the same time and muted, update_clip remove_background true on it (free). The word (add_text, one or two words, very large, y about -0.12) lies between the two. Trim copy and word to the moment.
- The word comes in from below or grows in 0.3 s exactly when it is said (get_transcript has the time), stays 1 to 2 s, and leaves at once. A good part of it stays visible beside the head.
- The caption for that moment may stay; the big word doesn't repeat a whole sentence.
- Don't move the picture up to make room for captions: they lie on top. Only small print stays out of their line.
- Check with get_frames: hair and hands in front of the letters, still readable.`,
  },
  // ---- graphics ----
  {
    id: 'lib-oversized-cursor', from: [agent('oversized-cursor')], name: 'A large cursor that leads the eye', about: 'A pointer comes in, clicks, and the click starts the next thing', on: LARGE,
    words: ['add a cursor', 'big cursor', 'mouse cursor', 'mouse pointer', 'mouse click animation', 'cursor click', 'pointer clicks', 'click animation', 'clicking the button', 'show a click'],
    text: `- add_cursor with size 110 to 130, much larger than in real life: a real-size pointer can't be seen in a video. The same arrow in the whole video.
- It comes in from outside the picture, usually from below (y about 0.6), in one movement of 0.5 to 0.9 s straight to the target. Never fade it in.
- The tip lands in the middle of the button. Stop 0.1 s, then click true.
- Every click starts something on the same moment: a menu opens, typing begins, the window grows, the next scene comes. The button gives way: scale 1 to 0.94 in 0.1 s and back in 0.2 s (set_keyframes).
- While something else happens it moves aside; it never lies on the thing to be read, and doesn't wobble.
- It leaves over the nearest edge, or goes on in the next scene from the same place.
- mouseClick exactly on each click (add_sfx).`,
  },
  {
    id: 'lib-animating-icons', from: [motion('animating-icons-and-badges')], name: 'Icons and badges', about: 'Small animated signs that are understood at once', on: EDIT,
    words: ['animated icon', 'animated icons', 'icon animation', 'animate the icon', 'animate the icons', 'badge animation', 'animated badge', 'animated sticker', 'icons animate karo'],
    text: `- An icon has one thing to say, and its movement is what the thing does: a bell swings, an arrow goes its way, a heart beats, a tick draws itself.
- It must be right as a still picture: draw the last state first, then animate towards it.
- Once, 0.4 to 0.8 s, then still. Only something that goes on (live, loading) moves all the time. One moving icon at a time.
- Lines draw themselves: shape.trimEnd 0 to 1 with set_keyframes. Filled ones: animate_clips in "pop" or "stamp". One turns into another: morph_shape in 0.5 s.
- A set belongs together: same line width, corners, size and movement, 0.08 s apart.
- At least 8% of the picture width on a phone. Never only a colour for good and bad: a shape or a word too.
- A pop with each one (add_sfx), quiet.`,
    lite: 'ready_animation comes_in "pop" for icons and "stamp" for badges, 0.5 seconds, several with one_by_one 0.08. Only something live keeps moving: always "pulse". One icon that needs attention: once "tada" at that second.', liteTools: ['ready_animation'],
  },
  {
    id: 'lib-animating-logos', from: [motion('animating-logos')], name: 'Logo drawn from its parts', about: 'A logo whose movement comes from its own shape', on: LARGE,
    words: ['logo draws itself', 'draw the logo', 'logo from lines', 'logo parts', 'logo morph', 'logo builds itself', 'assemble the logo', 'logo loop', 'loop the logo'],
    text: `- Look at the logo first: what is the one thing people know it by (a gap, an arrow, a circle, a letter)? That thing leads the movement and is complete first.
- import_svg with layers "parts" (needs an SVG; ask for one). Lines draw with shape.trimEnd 0 to 1 in 0.7 s; surfaces grow from the middle; letters follow 0.05 s apart.
- Everything ends exactly in the original: same colours, distances and proportions. Compare the last frame with the file.
- No part flies through another one and none is stretched on the way.
- 1.5 to 2.5 s, then still for 1 s or more. Short version of 0.8 s: leave out the preparation, don't play the long one faster.
- A loop: only a small part moves, 3 to 4 s, and the end is the same as the start.
- One sound that belongs to it, on the moment it is complete.`,
  },
  {
    id: 'lib-animating-data', from: [motion('animating-data')], name: 'A chart that changes', about: 'From one state of the numbers to the next, honest and easy to follow', on: LARGE,
    words: ['chart changes', 'chart that changes', 'animate the chart', 'animated chart', 'compare two years', 'year by year', 'bar race', 'ranking video', 'change over time', 'from last year to this year', 'data story'],
    text: `- Write the question the chart answers in one sentence: that is the title. One question for each chart.
- In steps, never all at once: what goes away fades; then the scale changes; then the bars move to their new values; then they change places; then new ones come in. 0.4 to 0.7 s each, with 0.5 s of rest after the scale and after the values.
- Each bar keeps its colour and name all the time, so that the eye can follow it.
- set_data with the table, add_data_chart: change the data and bars, labels and numbers follow. One simple chart: add_motion bars or lineChart.
- Bars start at 0. A missing value stays empty and is not 0. Numbers end exactly on the given value, without overshoot.
- One accent colour for what the title is about, grey for the rest, and the name written at it.
- The finished chart stands at least 2 s. Only numbers that were given, with their unit and year.`,
  },
  {
    id: 'lib-designing-graphics', from: [motion('designing-motion-graphics'), motion('developing-visuals')], name: 'Clear layout', about: 'What is seen first, second and third', on: ALL,
    words: ['layout', 'too cluttered', 'looks cluttered', 'too busy', 'too crowded', 'visual hierarchy', 'design this scene', 'better design', 'clean layout', 'looks messy', 'design accha karo', 'poster look'],
    text: `- Look with get_frames and name what has to be seen first, second and third. More than three: move the rest to another scene.
- Make the others weaker before you make the first stronger: smaller, greyer, later or gone.
- Sizes in clear steps, each about 1.6 times the next: e.g. 130, 80, 50. Two sizes that are nearly the same look like a mistake.
- One line everything stands on: the same left edge or the same middle (align_clips). Outer margin at least 6% of the width. Things that belong together are closer to each other than to the rest.
- Leave a third of the picture empty.
- It must work in grey: words clearly lighter or darker than what is behind them. If not, darken the picture or put a surface behind the words.
- Another shape of video is arranged anew, not made smaller.
- Then move: the first thing comes first. Not everything peaks at once.`,
    lite: 'At most three texts at a time, with clearly different sizes (140, 85, 55 pixels), all at the same x. Make side matters smaller or grey (change_text) or delete them if the user agrees. Words on a busy picture get a box, or darken the picture with look brightness -25.', liteTools: ['look'],
    plan: 'Each scene says one thing with at most three pieces of text. A full scene is followed by a calm one, and no two scenes in a row have the same layout.',
  },
  {
    id: 'lib-procedural', from: [motion('animating-procedurally')], name: 'Moving backgrounds and patterns', about: 'Patterns, particles and gradients behind the content', on: LARGE,
    words: ['animated background', 'moving background', 'pattern background', 'background pattern', 'particle background', 'particles background', 'abstract background', 'gradient background', 'generative', 'background animate karo'],
    text: `- It stays behind: few colours close to each other, slow, and quietest where the words are. If you notice it before the title, make it weaker.
- Gradient: add_layer solid with add_layer_effect "fourColorGradient" or "fractalNoise", moving over 8 to 12 s.
- Pattern: one add_shape, then set_cloner grid with delay 0.04 and order "center": one small pop becomes a wave through all of them. A little random turn and size, always with the same seed.
- Dust, bokeh, sparks: "particles", few, large and blurred, slow.
- A loop closes: the last picture is the first one, and it goes on at the same speed. Different lengths for two layers (6 and 9 s) hide the repeat.
- Nothing flickers from frame to frame. No fine lines or dots under 4 px: they break up when the video is compressed.
- Opacity 0.15 to 0.5, under all content. Check a word on top of it with get_frames.`,
  },
  {
    id: 'lib-frame-by-frame', from: [motion('animating-frame-by-frame')], name: 'Hand-made look', about: 'Stop motion, hand-drawn and paper cut-out', on: LARGE,
    words: ['stop motion', 'stop-motion', 'hand drawn', 'hand-drawn', 'handdrawn', 'frame by frame', 'flipbook', 'sketch animation', 'paper cutout', 'paper cut out', 'claymation', 'scribble animation'],
    text: `- It moves in steps: put the parts in one composition (make_composition) and set_composition_timing fps 12, or 8 for paper and clay. Footage, captions and small text stay outside at the full rate.
- Fast actions need more pictures: above 12 a second they look jumpy.
- Lines live a little: add_layer_effect "roughenEdges" or "scribble", weak, or the shape operator wiggle, changing 6 to 8 times a second. The face or the words stay calm.
- Poses instead of glides: hold 0.2 to 0.4 s, go quickly to the next one, one step beyond it, back.
- Paper: cut_out_photo for the pictures (uses credits: only if the user agrees), a white outline ("stroke", 8 px), a short hard shadow, each piece turned by 2 to 4 degrees.
- One paper background for everything ("texturize" or a photo of paper).
- pageTurn, pencil and pop as sounds, on the steps.`,
  },
  {
    id: 'lib-characters', from: [motion('animating-characters')], name: 'Cartoon characters', about: 'A figure that seems to think before it moves', on: LARGE,
    words: ['cartoon character', 'character animation', 'animated character', 'animate the character', 'cartoon person', 'mascot', 'explainer character', 'animated person', 'cartoon banao', 'cartoon wala', 'कार्टून'],
    text: `- One line first: what does the figure want, what is in the way, what changes? Each scene shows one of these.
- add_character with move "idle", "wave", "walk" or "jump"; colours in the look of the video. For a pose of your own: move "none", then keyframes for the hand, foot and body handles it returns.
- Order of a movement: look there, 0.15 s later the body, then the arm. Before a big movement a small one the other way (0.15 s), after it a short settling.
- The strong pose stands 0.4 s or longer. It can be understood as a black outline: arms beside the body, not in front of it.
- Walking: the feet stay where they stand, x moves at the speed of the steps. Then "idle", never a stop in the middle of a step.
- It looks at the title or product it talks about, never out of the picture.
- One speaks or acts at a time; the other one is "idle". Check with get_frames, 8 pictures for each action.`,
  },
  {
    id: 'lib-figma', from: [hyper('figma')], name: 'From a Figma design', about: 'Figma frames as layers that move', on: ['apps'], // (the Assistant has no import_figma: it needs the user's own Figma key)
    words: ['figma', 'figma design', 'figma frame', 'figma file', 'my ui design', 'figma se'],
    text: `- import_figma with the link to one frame ("Copy link to selection"). Several frames: one call each. Without a link, ask for it. No token yet: the user does File > Import from Figma once.
- Two frames of the same screen are two states, not two slides: import both, and move what changes from its place in the first to its place in the second in 0.4 to 0.6 s ("easeInOut"). What stays the same doesn't move or fade.
- Keep distances, corners, fonts and colours. Movement is added, the design isn't changed.
- Order as the user of the app sees it: background, frame, headline, content, button last; 0.06 s apart.
- Many layers: make_composition for each card, so that it moves as one.
- Small text of an app can't be read in a reel: enlarge the part that matters (auto_zoom or scale), with a title beside it.
- Compare one frame with the design (get_frames) before you animate.`,
  },
  // ---- picture ----
  {
    id: 'lib-compositing', from: [motion('compositing-and-encoding')], name: 'Green screen and composites', about: 'People or things in another picture, so that it looks real', on: LARGE,
    words: ['green screen', 'greenscreen', 'chroma key', 'blue screen', 'replace the background', 'change the background', 'screen replacement', 'replace the screen', 'put me in front of', 'composite', 'looks pasted', 'background badlo', 'बैकग्राउंड बदलो'],
    text: `- Green or blue behind: update_clip green_screen with that colour. Hard cases: add_layer_effect "keylight", then "spillSuppressor" for the green edge on skin and hair, "simpleChoker" only if a line stays. No green screen: update_clip remove_background (people, free) or cut_out_photo (uses credits: only if the user agrees).
- Edges a little soft. Check them on the new background, not on black, at hair and fast hands.
- It looks pasted because light doesn't match. In this order: brightness of the darkest parts, colour temperature, contrast, then blur the background a little (it is further away).
- Contact: a soft dark shadow under feet or product. Without it things float.
- The same grain and the same look over everything, last: one adjustment layer on top.
- A screen or sign in the shot: track_video corner_pin with target_clip_id. Look at the corners at start, middle and end.
- Light in the new picture comes from the same side as on the person; if not, flip the background.`,
  },
  {
    id: 'lib-grading-light', from: [motion('grading-colour-and-light')], name: 'Light and colour story', about: 'Day to night, matching shots, colours that follow the story', on: LARGE,
    words: ['day to night', 'night look', 'golden hour', 'light changes', 'mood lighting', 'relight', 'color story', 'colour story', 'match these shots', 'shots don\'t match', 'skin tone', 'skin tones', 'flickering light', 'raat jaisa'],
    text: `- Say what each part should feel like, then give it one colour and one brightness: calm parts weak, so that the strongest colour is left for the peak.
- Matching shots: choose the best one as the measure. For the others exposure, then temperature and tint, then contrast (update_clip color). Compare them side by side with get_frames.
- Skin first: grade_color with a secondary for skin if the look spoils it.
- Day to night: exposure down by 35, temperature -25, saturation -20, highlights -30; keep faces readable. Lamps and windows stay warm: a mask with a warm light on them.
- Golden hour: temperature 25, a weak warm "lightRays" from the side the sun is on, shadows a little lifted.
- A change of light has a cause on screen (door, lamp, music) and takes 0.5 to 2 s: keyframes on color.exposure and color.temperature together.
- Flicker in the footage: add_layer_effect "deflicker" before anything else.
- Titles keep their contrast through the whole change: check the middle too.`,
  },
  {
    id: 'lib-accessible', from: [motion('making-motion-accessible')], name: 'Easy to read for everyone', about: 'No harmful flashing, enough time and contrast, works without sound', on: EDIT,
    words: ['accessible', 'accessibility', 'easy to read', 'hard to read', 'not readable', 'can\'t read', 'readable', 'too much flashing', 'flashing lights', 'photosensitive', 'color blind', 'colour blind', 'for old people', 'without sound', 'padha nahi'],
    text: `- Flashing: never more than three bright and dark changes within one second. Look for "strobe", "flash", "glitch" and very short cuts; take them off or make them slower and weaker.
- Reading time: 0.3 s for every word plus 0.5 s, at least 1.5 s. Lengthen the clip rather than shrink the text. Text moves only while it comes in.
- Size on a reel: at least 48 px, the important words 80 or more. Not more than two lines of about 30 letters.
- Contrast through its whole time, not only at the start: over moving pictures a box behind the words or a darker picture.
- Never only by colour: red and green also get a sign or a word.
- Without sound everything important can still be read: captions for speech, a word for a sound that matters.
- Big fast zooms and turns: replace with a short fade.
- check_safe_area at the end, then get_frames of every text. Say what you changed.`,
    lite: 'Give each text at least 0.3 seconds for every word plus half a second (set_time), at least 55 pixels, and a dark box when the picture behind it is busy. White or yellow on dark. Take off effects that flash. Red and green also need a word.',
  },
  // ---- the whole video ----
  {
    id: 'lib-directing-motion', from: [motion('directing-motion'), frank('motion-director'), frank('site-motion-excellence-director')], name: 'A direction for the whole video', about: 'One idea that decides fonts, colours, movement and sound', on: ['high', 'editor', 'apps'],
    words: ['creative direction', 'art direction', 'creative concept', 'video idea', 'video concept', 'unique style', 'signature style', 'make it unique', 'looks generic', 'stand out', 'kuch alag'],
    text: `- One sentence first: who watches, what they should do afterwards, and the one feeling. Tell the user in a line.
- Take the look from the subject itself (its material, tools, colours, movements), not from a fashion. A tea shop moves like steam, a gym in hits.
- Write five rules and keep them: two fonts, three colours, one way of coming in, one kind of cut, one kind of sound. And one thing you never do.
- One hero in each scene; all else is quieter. Stillness makes the one movement strong.
- Make the most important scene first and look at it as a still picture (get_frames). A weak still doesn't get better by moving.
- Then the others by the same rules. An exception only for the peak.
- At the end: would it fit a competitor just as well? Then change the thing that decides most, not the decoration.`,
    plan: 'One idea taken from the subject itself decides the whole video. Every scene has one hero, one scene is the peak and looks different on purpose, and the others follow the same few rules.',
  },
  {
    id: 'lib-structuring', from: [motion('structuring-and-editing')], name: 'Story and pace', about: 'Order, rhythm and an ending that was worth waiting for', on: ALL,
    words: ['tell a story', 'storytelling', 'story structure', 'story video', 'better pacing', 'pacing', 'feels boring', 'video is boring', 'too boring', 'restructure', 're-edit', 'better order', 'kahani', 'boring lag', 'कहानी', 'बोरिंग'],
    text: `- Read it all first: get_transcript and get_frames. One sentence: because of what does what happen, and what comes of it?
- Join the parts with "therefore" or "but". Where only "and then" fits, cut or move the part.
- Order: the question or the strongest moment, what one needs to know, the turn, the result, a short end. What the payoff needs has been shown before.
- Cut what changes nothing: cut_ranges, all in one call. Never change what somebody meant.
- Lengths differ: short pieces (0.8 to 1.5 s) build up, a long one (3 to 4 s) lets the key moment work. All the same length feels flat.
- Something new every 2 to 4 s, then rest before and after the turn.
- Let the sound of the next scene begin 0.2 to 0.4 s before its picture.
- The last picture answers the first one. After a change of order check titles, captions and sounds: they belong to their shot.`,
    lite: 'Put the strongest video first (swap), shorten what shows nothing new (set_time length), and let lengths differ: short ones 1 to 1.5 seconds, the most important one 3 to 4. Say in one sentence what you changed in the order.', liteTools: ['swap'],
    plan: 'Scenes are joined by "therefore" or "but": a question or the strongest moment, what one needs to know, the turn, the result. Short scenes build up, the key scene is the longest, and the last one answers the first.',
  },
  {
    id: 'lib-remake-style', from: [hyper('reverse-any-video'), hyper('style-sampling')], name: 'In the style of another video', about: 'Takes over rhythm, layout and movement, not the content', on: LARGE,
    words: ['like this video', 'same style as', 'in the style of', 'copy this style', 'copy the style', 'recreate this', 'similar to this video', 'reference video', 'iske jaisa', 'is video jaisa', 'waisa hi'],
    text: `- The reference has to be in the project: ask for the file if it isn't. A link alone can't be watched.
- Watch it closely with get_frames: 12 pictures over the whole length, then 6 around two or three cuts and titles.
- Write down: number of shots and their lengths, where titles stand and how large, font type, three colours, how things come in and leave, kind of cuts, music and sounds. Tell the user in two lines what makes it.
- Take over these rules, not the content: own words, own pictures, own music. Never the logo, face, voice, footage or name of the other maker, unless it is the user's own video.
- Build one title and one cut first, compare it side by side with the reference, then the rest.
- Lengths of shots follow the reference, but words get the time they need.
- Take the reference off the timeline at the end.`,
  },
  {
    id: 'lib-experimenting', from: [motion('experimenting-with-motion')], name: 'Try out versions', about: 'Two or three really different ideas, side by side', on: LARGE,
    words: ['different versions', 'give me options', 'show me options', 'try different', 'variations', 'experimental', 'glitch art', 'something unusual', 'alag alag version', 'ab test', 'a/b test'],
    text: `- What should be found out? One question: which opening, which look, which movement.
- Three versions that differ in the idea (a still with huge words, a fast cut, one long movement), not only in colour. The same words, length and place, or they can't be compared.
- Build them one after another at the end of the timeline with a marker for each (add_marker "A", "B", "C"), 2 to 4 s long and simple. Don't touch the version that is there.
- Say in one line for each what it does well, and which one you would take. The user decides; then finish that one and remove the others.
- Broken on purpose (glitch, wrong colours, slices): one effect, in bursts of 0.2 to 0.4 s on hits, with calm in between. Faces, prices and the name stay whole.
- Never more than three flashes in a second.`,
  },
  {
    id: 'lib-syncing-to-sound', from: [motion('syncing-to-sound')], name: 'Picture that reacts to sound', about: 'Visualisers and movement driven by music or voice', on: LARGE,
    words: ['audio reactive', 'react to the music', 'reacts to the music', 'react to the bass', 'moves with the music', 'move with the voice', 'pulse with the music', 'visualizer', 'visualiser', 'music visualizer', 'waveform', 'audio spectrum', 'sound waves'],
    text: `- Decide what the picture answers to: the bass (large, slow things), the voice (words, a ring round a photo), or single hits (cuts, flashes). One for each thing.
- Drawn wave or bars: add_layer_effect "audioWaveform" or "audioSpectrum" on a solid.
- A layer that moves along: audio_to_keyframes, then set_expression on scale, e.g. 100 + Bass x 0.12. 5 to 12% is enough; more trembles.
- Up fast, down slowly: a smooth over 0.1 s takes the twitching out.
- Single hits: detect_beats, keyframes on the times that matter, not on every beat. In quiet parts almost nothing moves: that makes the loud part strong.
- Title, face and logo stay readable; only something around them moves.
- Before a cause or after it: a riser prepares, an echo follows. Not everything has to hit at once.
- Look at a loud and a quiet moment with get_frames.`,
  },
  // ---- kinds of video ----
  {
    id: 'lib-changelog-video', from: [agent('changelog-video')], category: 'business', name: 'What\'s new', about: 'An update or release as a short video', on: ALL,
    words: ['changelog', 'release notes', 'what\'s new', 'whats new', 'new features', 'feature update', 'product update', 'app update', 'weekly update', 'monthly update', 'naye features'],
    text: `Order: title (2 s), the biggest change, two or three more, where to read all of it. 30 to 60 seconds.
- Leaving out is the work: at most four themes, 7 to 12 s each, with one picture and up to three short lines. The rest is "and more".
- Show the change, don't list it: the real screen (add_device_mockup, auto_zoom, add_cursor), before and after, or a number that changes. A checklist only for small repairs.
- Never invent a screen or a number. Nothing to show: say it as a title.
- Titles say what users can do now ("Pay in two taps"), at most 6 words, not the name of the project inside the company.
- Same frame, colours and place of the title in every part; only the content changes.
- Voice first, if there is one: pictures follow its words.`,
    lite: 'The ready-made steps make the title, the list of changes and the last scene. Give each change as "emoji | title | short line", four at most, only what the user wrote.', liteTools: ['change_card'],
    plan: 'A short title, then the biggest change with its screen, two or three smaller ones, and where to read more. At most four themes, each with one picture and titles that say what users can do now.',
    recipe: {
      blanks: [{ key: 'title', about: 'the headline, e.g. "What\'s new in June"', type: 'text', needed: true }, { key: 'subtitle', about: 'one line under it', type: 'text' }, { key: 'changes', about: 'two to four, each "emoji | title | short line"', type: 'list', needed: true }, { key: 'call', about: 'last line', type: 'text', value: 'Update now' }, { key: 'url', about: 'web address', type: 'text' }, { key: 'screen', about: 'id of a picture or recording of the app', type: 'media' }, { key: 'accent', about: 'main colour as #rrggbb', type: 'color', brand: true, value: '#5b5bf6' }, { key: 'music', about: 'lofi, upbeat, cinematic, trap, corporate, ambient or none', type: 'text', value: 'corporate' }],
      steps: [
        { as: 'opening', tool: 'add_scene', args: { scene: 'hero', content: { eyebrow: null, title: '{title}', subtitle: '{subtitle}', url: '{url}' }, accent: '{accent}', media_ids: ['{screen}'], duration: 4 } },
        { as: 'changes', tool: 'add_scene', args: { scene: 'features', content: { title: '{title}', items: [{ $each: 'changes', icon: '{item_1}', title: '{item_2}', text: '{item_3}' }] }, accent: '{accent}', duration: '{changes_count*1.6+2}' } },
        { tool: 'set_transition', args: { clip_id: '$changes.clip_id', side: 'in', type: 'push', duration: 0.5 } },
        { as: 'last', tool: 'add_scene', args: { scene: 'cta', content: { title: '{call}', subtitle: null, button: 'See more', url: '{url}' }, accent: '{accent}', duration: 3.5 } },
        { tool: 'set_transition', args: { clip_id: '$last.clip_id', side: 'in', type: 'push', duration: 0.5 } },
        { if: 'music', tool: 'add_music', args: { style: '{music}' } },
      ],
    },
  },
  {
    id: 'lib-wrapped', from: [hyper('community/agent-wrapped')], category: 'social', name: 'Year in review', about: '"Wrapped": a year or a month in a few surprising numbers', on: ALL,
    words: ['my wrapped', 'wrapped video', 'year in review', 'year in numbers', 'our year', 'my year', 'recap video', 'yearly recap', 'monthly recap', 'year end video', 'saal bhar', 'साल भर'],
    text: `Order: the year as a title, three to six moments, the best one near the end, a thank you. 20 to 45 seconds, upright.
- Only facts the user gave or that are in the files. A fact is missing: the video gets shorter. Say which dates it covers.
- One moment = one picture: a number (add_motion counter), what it means in everyday words ("that is 3 a day" only if it works out), and a photo.
- Speak to people: "You ordered 1,240 cakes", not "Orders: 1,240".
- Every scene has its own full, strong colour; font, place of the number and movement stay the same.
- Scenes hang together: the number of one flies out as the next comes in, always in the same direction (set_transition "push").
- Small, larger, a joke, then the largest number: 0.5 s of stillness before it, then boom or sparkle.
- No names or messages of private people.`,
    lite: 'For every number one add_graphic counter with to, suffix and label in everyday words, 3 seconds each, one after another in the middle, with a different color. The largest number comes last. Only numbers the user gave.', liteTools: ['add_graphic', 'transition'],
    plan: 'A title with the year, then three to six number scenes with one fact each in everyday words, the largest near the end, photos between them, and a thank you. Only facts from the files or the wish.',
  },
  {
    id: 'lib-presentation', from: [hyper('slideshow')], category: 'business', name: 'Presentation as a video', about: 'Slides that people can follow without a speaker', on: ALL,
    words: ['presentation', 'pitch deck', 'slide deck', 'make slides', 'powerpoint', 'ppt', 'slideshow presentation', 'investor pitch', 'company presentation', 'प्रेजेंटेशन'],
    text: `- 16:9. One thought on each slide, its title a full statement ("Costs fell by a third"), not a heading ("Costs").
- At most 20 words on a slide besides the title; text at least 40 px at 1080 lines. The rest goes into the voice or is left out.
- Points come one at a time, when they are spoken: what has been said gets greyer. Never the whole list at once.
- Each slide stays 1.5 s longer than it takes to read, and stands still at its end.
- Same place for title, page margin and logo everywhere. Screenshots, charts and tables are shown whole, never cropped; then zoom into the part that matters (auto_zoom).
- One quiet kind of change ("push" or "dissolve"); another one only for a new chapter.
- Order: problem, idea, proof, what is asked for. Numbers and names exactly as given.
- add_scene for title, features, numbers and quotes; same theme and accent in all.`,
    lite: 'Each slide: one add_text as title at the top (80 pixels) and at most three short lines in the middle (50 pixels), each line starting 1.5 seconds after the one before. The same places on every slide, transition "push" or "dissolve" between them.', liteTools: ['transition'],
    plan: 'One thought in each scene with a full statement as its title: the problem, the idea, the proof, what is asked for. Few words, and every slide stays long enough to be read.',
  },
];

/** Everything of the originals that has no skill, and why. The page shows it. */
const CODE = 'About writing website code', THEIRS = 'About running their own program';
export const NOT_VIDEO = new Map([
  [H, 'docs/skill.md', 'Only points to their documentation'], [H, 'scripts/fixtures/registry-pinned-command/SKILL.md', 'A test file, nothing in it'], [...hyper('hyperframes'), THEIRS], [...hyper('hyperframes-cli'), THEIRS], [...hyper('hyperframes-registry'), THEIRS],
  [...hyper('remotion-to-hyperframes'), 'Turns code of one program into code of another'], [...hyper('media-use'), 'About their paid media service. Framity has its own music, sounds and voices'],
  [...motion('coordinate-motion'), 'Runs their other skills as a team. Our Assistant chooses skills by itself'], [...motion('making-motion-interactive'), 'About apps and live shows that react to people'], [...motion('generating-with-ai'), 'About making pictures and videos with other AI programs'],
  [...gsap('gsap-frameworks'), CODE], [...gsap('gsap-performance'), CODE], [...gsap('gsap-react'), CODE], [...gsap('gsap-scrolltrigger'), CODE], [...gsap('gsap-utils'), CODE],
  [...frank('generative-media-director'), 'About making pictures and videos with other AI programs'], [...frank('remotion-video-agent'), 'About writing videos as code'], [...frank('web-motion-auditor'), 'About testing websites'],
].map(([repo, path, why]) => [`${repo}/${path}`, why]));

/** Where a skill comes from, as Admin shows it (the same fields as a skill that was installed by hand). */
const sourceOf = (from) => {
  const [[repo, path]] = from, [author, licence] = ABOUT[repo], url = ([r, p]) => `https://github.com/${r}/blob/${COMMITS[r]}/${p}`;
  return { kind: 'github', ready: true, repo, path, commit: COMMITS[repo], branch: 'main', url: url([repo, path]), author, licence, licenceText: FREE_TEXT[repo], notice: null, permission: '', also: from.slice(1).map((f) => ({ repo: f[0], path: f[1], url: url(f), author: ABOUT[f[0]][0], licence: ABOUT[f[0]][1] })) };
};
export const FROM_LIBRARIES = SKILLS.map(({ from, ...s }) => ({ type: 'skill', category: 'craft', lite: '', plan: '', liteTools: [], recipe: null, ...s, source: sourceOf(from) }));
/** "repo/path" of an original -> the id of the skill it is in. */
export const COVERED = new Map(SKILLS.flatMap((s) => s.from.map(([repo, path]) => [`${repo}/${path}`, s.id])));
