/*
 * The built-in sound effects: what the Sound panel lists and what AI assistants choose from.
 * How each one is made is in sfxSounds.js (the same ids). They are calculated, so no files are
 * shipped and nobody else has a right to them.
 */
export const SOUND_CATEGORIES = [
  ['whoosh', 'Whooshes'], ['hit', 'Hits & impacts'], ['riser', 'Risers & build-ups'], ['ui', 'App & interface'], ['alert', 'Success & alerts'],
  ['typing', 'Typing & writing'], ['pop', 'Pops & cartoon'], ['magic', 'Shine & reveal'], ['tech', 'Tech & glitch'], ['real', 'Everyday'],
];

// id, name, seconds, what it is and what it suits
const LIST = {
  whoosh: [
    ['whoosh', 'Whoosh', 1.2, 'air rushing past, rising: a transition, something flying in'],
    ['swoosh', 'Swoosh down', 1, 'air rushing past, falling: something leaving, a fast cut'],
    ['whooshSoft', 'Soft whoosh', 1, 'gentle air: a card or title sliding in, calm product videos'],
    ['whooshFast', 'Fast whoosh', 0.5, 'very short: quick cuts, words flying in'],
    ['whooshDeep', 'Deep whoosh', 1.6, 'low and heavy: a big title, a cinematic change of scene'],
    ['whooshLong', 'Long whoosh', 2.4, 'slow pass from left to right: a long camera move'],
    ['whooshDouble', 'Double whoosh', 1, 'two passes: before and after, a swap'],
    ['whip', 'Whip', 0.5, 'a sharp whip pan, a snappy cut'],
    ['spin', 'Spin', 1.4, 'turning air: a rotation, a wheel, a spinning logo'],
    ['flyby', 'Fly-by', 1.8, 'something passes close and its pitch falls: an object crossing the screen'],
    ['suckIn', 'Suck in', 0.9, 'air pulled backwards into a stop: just before a cut or a hit'],
    ['zoomIn', 'Zoom in', 0.8, 'rising into the picture: a zoom in, a punch-in on a detail'],
    ['zoomOut', 'Zoom out', 0.8, 'falling away: a zoom out, showing the whole'],
  ],
  hit: [
    ['boom', 'Boom', 2.2, 'a deep hit: a big title, a reveal, a hard cut'],
    ['cinematicHit', 'Cinematic hit', 3, 'a trailer hit with a long room: the main reveal'],
    ['metalHit', 'Metal hit', 2.4, 'struck metal: sport, action, a hard logo'],
    ['subDrop', 'Sub drop', 2, 'a bass note falling away: a drop, the floor opening'],
    ['punch', 'Punch', 0.5, 'a hard short hit: a key word, a jump cut'],
    ['slam', 'Slam', 1.1, 'something heavy lands: a title slamming down, a stamp'],
    ['thud', 'Thud', 0.6, 'a soft low knock: a card or block landing'],
    ['braam', 'Braam', 3.4, 'a huge brass note: trailers, drama'],
    ['stomp', 'Stomp', 0.8, 'a foot stamping: beats of a chant, bold text word by word'],
    ['glassBreak', 'Glass break', 1.6, 'glass shattering: breaking a rule, an old way ending'],
  ],
  riser: [
    ['riser', 'Riser', 3.2, 'tension growing to its end: before a reveal or drop'],
    ['riserShort', 'Short riser', 1.4, 'a quick build: before a cut or a number'],
    ['riserLong', 'Long riser', 5.5, 'a slow build with a beat that speeds up: before the big moment'],
    ['riserTone', 'Synth riser', 3, 'a rising synth: tech and product launches'],
    ['reverseCymbal', 'Reverse cymbal', 2.2, 'a cymbal played backwards: into a chorus or a new part'],
    ['drumRoll', 'Drum roll', 3, 'a drum roll with a last hit: a winner, a price, an answer'],
    ['downlifter', 'Downlifter', 2.8, 'energy falling away: after the big moment, into a calm part'],
  ],
  ui: [
    ['click', 'Click', 0.15, 'a mouse or button click'],
    ['clickSoft', 'Soft click', 0.15, 'a quiet modern button: calm product demos'],
    ['mouseClick', 'Mouse click', 0.25, 'a real mouse: down and up, for a cursor on screen'],
    ['doubleClick', 'Double click', 0.4, 'two mouse clicks: opening a file or app'],
    ['tap', 'Tap', 0.2, 'a finger on a phone screen: app demos'],
    ['toggleOn', 'Switch on', 0.35, 'a toggle turned on: a setting, a feature enabled'],
    ['toggleOff', 'Switch off', 0.35, 'a toggle turned off'],
    ['hover', 'Hover', 0.18, 'a tiny tick: the cursor over a button, a menu row'],
    ['select', 'Select', 0.3, 'a choice is made: a plan, an option, a chip'],
    ['open', 'Open', 0.45, 'a window, menu or dialog opens'],
    ['close', 'Close', 0.4, 'a window, menu or dialog closes'],
    ['swipe', 'Swipe', 0.35, 'a finger swiping: the next card, a carousel'],
    ['refresh', 'Refresh', 0.8, 'new data loads: pull to refresh, a chart updating'],
    ['send', 'Send', 0.6, 'a message or form flies off'],
    ['delete', 'Delete', 0.5, 'something is crumpled and gone: clearing, removing'],
  ],
  alert: [
    ['notification', 'Notification', 0.9, 'two rising notes: a phone message, an alert'],
    ['ding', 'Ding', 1.6, 'a clear bell: a correct answer, a point made'],
    ['success', 'Success', 1.3, 'a short bright chord: done, saved, it works'],
    ['complete', 'Task complete', 1.6, 'three notes going up: a list ticked off, a finished step'],
    ['levelUp', 'Level up', 1.5, 'a quick run of game notes: growth, a new plan, a milestone'],
    ['correct', 'Correct', 0.8, 'two quick notes: a right answer, a tick'],
    ['error', 'Error', 0.7, 'two low buzzes: a failed form, the old way going wrong'],
    ['warning', 'Warning', 1.2, 'a repeated tone: careful, a problem, a limit reached'],
    ['message', 'Message', 0.5, 'a round bubble: a chat message arrives'],
    ['payment', 'Payment', 1.5, 'a till and a bell: a sale, a payment, revenue'],
    ['coin', 'Coin', 0.9, 'a game coin: money saved, points, rewards'],
    ['bell', 'Bell', 3, 'a large bell with a long ring: an opening, a round, an announcement'],
    ['unlock', 'Unlock', 0.8, 'a lock opens: signing in, security, access given'],
  ],
  typing: [
    ['typing', 'Typing', 2, 'keyboard typing: text being written'],
    ['typingFast', 'Fast typing', 1.6, 'very quick typing: code, an AI prompt'],
    ['keyPress', 'Key press', 0.18, 'one key: letters appearing one by one'],
    ['enterKey', 'Enter key', 0.3, 'the big key: sending a prompt or a search'],
    ['typewriter', 'Typewriter', 2.4, 'an old typewriter with its bell: quotes, stories'],
    ['pencil', 'Pencil', 1.4, 'writing on paper: notes, sketches, a signature'],
  ],
  pop: [
    ['pop', 'Pop', 0.3, 'short and friendly: an icon, sticker or bubble appears'],
    ['popBubble', 'Bubble pop', 0.25, 'a wet little pop: many small things appearing'],
    ['popCork', 'Cork pop', 0.5, 'a bottle opens: celebration, a launch'],
    ['boing', 'Boing', 1, 'a spring: a joke, something that bounces'],
    ['bounce', 'Bounce', 1.4, 'a ball bouncing to rest: a logo or button dropping in'],
    ['blip', 'Blip', 0.18, 'a tiny game sound: counting, dots appearing'],
    ['plop', 'Water drop', 0.6, 'a drop of water: a pin on a map, a soft arrival'],
    ['slideUp', 'Slide whistle up', 0.8, 'a cartoon whistle rising: something grows or flies up'],
    ['slideDown', 'Slide whistle down', 0.9, 'a cartoon whistle falling: something fails or falls'],
  ],
  magic: [
    ['sparkle', 'Sparkle', 1.6, 'small high bells: clean, new, AI magic'],
    ['shimmer', 'Shimmer', 2.6, 'a soft cloud of light: beauty, a premium product, a glow'],
    ['chime', 'Chimes', 2.4, 'wind chimes swept once: a dream, a change to something better'],
    ['magicWand', 'Magic wand', 1.6, 'a rising sweep of sparkles: an AI button, a before and after'],
    ['glow', 'Glow', 2.2, 'a warm swell without a hit: a light coming on, a calm title'],
    ['reveal', 'Reveal', 2.6, 'a swell that opens into a chord: the product on screen'],
    ['logoSting', 'Logo sting', 3, 'a hit, a chord and sparkles: the logo at the end'],
  ],
  tech: [
    ['glitch', 'Glitch', 1, 'digital noise: tech, errors, glitch transitions'],
    ['glitchShort', 'Short glitch', 0.35, 'a quick stutter: a cut, a word that breaks up'],
    ['dataStream', 'Data stream', 2, 'fast quiet blips: numbers counting, data moving, loading'],
    ['scan', 'Scan', 1.6, 'a beam passing over: scanning, searching, AI at work'],
    ['powerUp', 'Power up', 1.8, 'a machine starts: turning something on, a boost'],
    ['powerDown', 'Power down', 1.8, 'a machine stops: switching off, an outage'],
    ['static', 'Static', 1, 'an old TV between channels: a change of scene, retro'],
    ['laser', 'Laser', 0.5, 'a science fiction shot: games, playful tech'],
    ['teleport', 'Teleport', 1.4, 'something dissolves and is somewhere else: a jump, a swap'],
    ['tapeStop', 'Tape stop', 1.1, 'music slowing to a halt: wait, stop, a twist'],
  ],
  real: [
    ['camera', 'Camera shutter', 0.5, 'a photo is taken: stills, freeze frames, screenshots'],
    ['heartbeat', 'Heartbeat', 2, 'suspense, health, a tense wait'],
    ['clockTick', 'Clock ticking', 3, 'time passing: a deadline, a countdown, time wasted'],
    ['clap', 'Clap', 0.6, 'one clap: a beat, a cut on the rhythm'],
    ['applause', 'Applause', 4, 'a room clapping: a win, a customer story, the end'],
    ['pageTurn', 'Page turn', 0.8, 'paper turning: the next chapter, documents'],
    ['fingerSnap', 'Finger snap', 0.4, 'a snap: just like that, an instant change'],
    ['vinylScratch', 'Record scratch', 0.8, 'a record pulled back: wait, a joke, an interruption'],
    ['knock', 'Door knock', 1, 'three knocks: a visitor, a delivery, attention'],
    ['lightSwitch', 'Light switch', 0.3, 'a wall switch: an idea, dark to light mode'],
  ],
};

// Their moment is the start, although the bass or a later note is louder.
const FROM_START = new Set(['boom', 'cinematicHit', 'braam', 'bell', 'message', 'spin', 'error', 'warning', 'success', 'complete', 'levelUp', 'refresh', 'knock', 'doubleClick', 'heartbeat',
  'typing', 'typingFast', 'typewriter', 'pencil', 'clockTick', 'applause', 'dataStream', 'glitch', 'static', 'tapeStop', 'powerDown', 'vinylScratch', 'sparkle', 'chime', 'slideUp', 'slideDown', 'downlifter']);

/** hitAt: the moment to put on a cut, where it is not simply the loudest one. */
export const SOUND_EFFECTS = SOUND_CATEGORIES.flatMap(([cat]) => LIST[cat].map(([id, name, seconds, about]) => ({ id, name, cat, seconds, about, ...(FROM_START.has(id) ? { hitAt: 0 } : {}) })));

/** What a product or app video needs most, in the order of such a video. */
export const PRODUCT_SOUNDS = ['whooshSoft', 'pop', 'mouseClick', 'tap', 'typing', 'enterKey', 'toggleOn', 'select', 'open', 'swipe', 'refresh', 'dataStream', 'scan', 'notification', 'message', 'success', 'payment', 'zoomIn', 'riserTone', 'reveal', 'logoSting'];
/** The ones short videos use all the time. */
export const POPULAR_SOUNDS = ['whoosh', 'whooshFast', 'whip', 'boom', 'subDrop', 'riser', 'pop', 'ding', 'camera', 'glitch', 'vinylScratch', 'tapeStop', 'sparkle', 'suckIn', 'coin', 'error', 'punch', 'clockTick'];
