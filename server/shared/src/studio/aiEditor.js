/*
 * The AI Editor (/ai-editor): what a file can be, the options, the limits, and the styles. A style
 * is a recipe, not a template: which scenes in which order, how fast, which titles, transitions,
 * sounds and music. The page shows its name and words; the server plans and builds with the rest
 * (server/api/src/lib/ai).
 */

/** What an uploaded file is for: [id, label, kinds]. The first that fits a kind is not always the default: see roleFor. */
export const AI_ROLES = [
  ['main', 'Main video', ['video']],
  ['clip', 'Extra clip', ['video']],
  ['voice', 'Voice', ['audio']],
  ['music', 'Music', ['audio']],
  ['photo', 'Product photo', ['image']],
  ['logo', 'Logo', ['image']],
  ['like', 'Make it like this', ['video']],
];
export const rolesFor = (kind) => AI_ROLES.filter(([, , kinds]) => kinds.includes(kind));

/** A first guess from the name and size; the user can change it, and the AI looks for itself. */
export function roleFor({ kind, name = '', duration = 0 }, others = []) {
  const n = name.toLowerCase();
  if (kind === 'audio') return /music|song|beat|bgm|track|instrumental/.test(n) || (duration > 90 && !/voice|rec|audio|whatsapp|ptt/.test(n)) ? 'music' : 'voice';
  if (kind === 'image') return /logo/.test(n) && !others.some((f) => f.role === 'logo') ? 'logo' : 'photo';
  return others.some((f) => f.role === 'main') ? 'clip' : 'main';
}

export const AI_LIMITS = { files: 20, footageSeconds: 30 * 60, wish: 2000, atOnce: 4, products: 50 };

export const AI_SHAPES = [['9:16', 'Reel or Short'], ['1:1', 'Square post'], ['4:5', 'Tall post'], ['16:9', 'Wide']];
export const AI_LENGTHS = [[0, 'Auto'], [15, '15 s'], [30, '30 s'], [45, '45 s'], [60, '1 min'], [90, '1½ min']];
export const AI_LANGUAGES = [['auto', 'Same as my files'], ['hi', 'Hindi'], ['hinglish', 'Hinglish'], ['en', 'English'], ['bn', 'Bengali'], ['mr', 'Marathi'], ['gu', 'Gujarati'], ['ta', 'Tamil'], ['te', 'Telugu'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['pa', 'Punjabi']];
export const languageName = (id) => AI_LANGUAGES.find(([k]) => k === id)?.[1] || id;
/** Languages Montserrat and the other Latin fonts can't write, with a font of ours that can. */
export const AI_SCRIPT_FONTS = { hi: 'Mukta', mr: 'Mukta' };

export const AI_DEFAULTS = { shape: '9:16', seconds: 0, language: 'auto', captions: 'auto', voice: 'auto', music: 'auto', cutout: 'auto' };

/** Photos cut out for one video, at most: they are part of its price. */
export const AI_CUTOUTS = 8;
/** The styles that show a shop's products on cards: their photos are cut out unless the user says no. */
export const CUTOUT_STYLES = ['promo', 'showcase', 'catalogue', 'festival', 'review'];

/** The scenes a plan can use: [id, name, what it is]. */
export const AI_SCENES = [
  ['title', 'Opening line', 'big words over a clip, a photo or a colour'],
  ['clip', 'Clip', 'a part of a video, or a photo that slowly moves, with a short title if it helps'],
  ['talk', 'Speaking', 'a part of a video in which someone speaks to the camera, with its own sound'],
  ['product', 'Product card', 'one product: photo, name, one line, price'],
  ['products', 'Product list', 'two to six products with photo, name and price'],
  ['offer', 'Offer', 'the discount or offer in very large type, with its end date'],
  ['points', 'Points or steps', 'two to five short points or steps with an icon each'],
  ['number', 'Number', 'one number that counts up, with a few words'],
  ['quote', 'Customer quote', 'what a customer says, with the name'],
  ['compare', 'Before and after', 'two pictures or clips side by side: before, after'],
  ['greeting', 'Greeting', 'a festival or occasion greeting in festive colours'],
  ['contact', 'Call to action', 'the last scene: what to do now, shop name, phone, address, logo'],
];
export const AI_SCENE_IDS = AI_SCENES.map(([id]) => id);
export const sceneName = (id) => AI_SCENES.find(([k]) => k === id)?.[1] || id;

/*
 * recipe: words for the AI that writes the plan. The rest is used by the code that builds it:
 * pace: usual seconds of a scene; theme / accent / font: used when the user has no brand of their own;
 * grade: a colour look for footage; cuts: transitions, used in turn ('' = a straight cut);
 * title: how words come in; captions: a caption template; music: our own styles, best first.
 */
export const AI_STYLES = [
  { id: 'auto', name: 'Auto pick', about: 'I look at your files and choose', icon: 'wand', colors: ['#ff6b35', '#ff3377'] },
  { id: 'promo', name: 'Promotion', about: 'Offer, price tag, order now', icon: 'tag', colors: ['#ff3d2e', '#ffb800'],
    pace: 2.6, theme: 'color', accent: '#e11d2e', font: 'Montserrat', grade: 'vivid', cuts: ['whipLeft', '', 'zoomPunch', ''], title: 'pop', captions: 'hormozi', music: ['upbeat', 'trap'], voice: ['veer', 'An excited, friendly shop advert'],
    recipe: 'A shop promotion. Order: title (the offer or a question the buyer has), the product shown close (clip or product), its price with the old price if there is one, offer (only when there is a real discount), one or two reasons to buy, contact. Fast. Say the price early and again near the end.' },
  { id: 'showcase', name: 'Product showcase', about: 'One product, slow and beautiful', icon: 'gem', colors: ['#c8a96a', '#3b2f22'],
    pace: 3.4, theme: 'luxury', accent: '#c8a96a', font: 'DM Serif Display', grade: 'cinematic', cuts: ['dissolve', 'dissolve', ''], title: 'fade', captions: 'cr-luxe', music: ['ambient', 'corporate'], voice: ['neha', 'Calm, elegant, confident'],
    recipe: 'One product, shown with care. Order: title (what it is, in a few words), close shots of different parts, each with one feature as a short title, product (name and price if known), contact. Slow, few words.' },
  { id: 'catalogue', name: 'Many products', about: 'One card each, on the beat', icon: 'grid', colors: ['#ff8a00', '#e6007e'],
    pace: 2.2, theme: 'light', accent: '#e6007e', font: 'Poppins', grade: 'vivid', cuts: ['push', 'cardSwipe', ''], title: 'pop', captions: 'hormozi', music: ['upbeat', 'lofi'], voice: ['priya', 'Lively and friendly'],
    recipe: 'A catalogue or menu. Order: title (what is on offer), then one product scene for every product (up to 8; use products scenes for more), all with name and price, then contact. Every product gets the same time.' },
  { id: 'talking', name: 'Talking video', about: 'Cuts pauses, captions, small zooms', icon: 'mic', colors: ['#2dd4bf', '#1d4ed8'],
    pace: 6, theme: 'dark', accent: '#ffd400', font: 'Montserrat', grade: '', cuts: [''], title: 'pop', captions: 'hormozi', music: ['lofi', 'corporate'],
    recipe: 'Someone speaks to the camera. Use talk scenes for nearly all of it, in the order it makes sense, starting with the strongest sentence. Leave out wrong starts, repeated sentences and side remarks. Extra clips and photos go on top of a talk scene (cover) where the words are about them. Give a talk scene a title only for its key word or number. Pauses are cut by themselves.' },
  { id: 'voice', name: 'Voice story', about: 'Pictures that follow your voice', icon: 'wave', colors: ['#8b5cf6', '#0ea5e9'],
    pace: 4, theme: 'dark', accent: '#8b5cf6', font: 'Outfit', grade: '', cuts: ['dissolve', '', 'tweenSoftZoomIn', ''], title: 'fade', captions: 'fx-clean-focus', music: ['ambient', 'cinematic'],
    recipe: 'A voice recording tells the story. The voice plays from start to end without a gap. Each scene covers the sentences it belongs to (voiceFrom, voiceTo) and shows the clip, photo or graphic that fits those words.' },
  { id: 'reel', name: 'Fast reel', about: 'Cuts on the beat, bold titles', icon: 'zap', colors: ['#d9ff00', '#111111'],
    pace: 1.6, theme: 'dark', accent: '#d9ff00', font: 'Anton', grade: 'teal-orange', cuts: ['', 'zoomPunch', '', 'whipLeft', ''], title: 'pop', captions: 'cr-mega-hook', music: ['trap', 'upbeat'],
    recipe: 'A fast reel. Many short pieces (1 to 2 seconds) of the best moments, the best one first. Two to four bold titles of one to four words in the whole video, no more. No cards, except a contact scene if there is something to order or follow.' },
  { id: 'festival', name: 'Festival', about: 'Diwali, Eid, Holi, weddings', icon: 'spark', colors: ['#f5c542', '#6b0f1a'],
    pace: 3.2, theme: 'festive', accent: '#f5c542', font: 'Khand', grade: 'warm', cuts: ['leakGold', 'dissolve', 'leakGold'], title: 'fade', captions: 'hi-diya-glow', music: ['cinematic', 'upbeat'], voice: ['asha', 'Warm and festive'],
    recipe: 'A festival or occasion. Order: greeting (the festival by name, only if the user named it or it is in the files), the products or clips, the offer if there is one, contact with a wish. Festive and warm.' },
  { id: 'review', name: 'Customer review', about: 'Their words, your product', icon: 'quote', colors: ['#ffd148', '#0f766e'],
    pace: 3.6, theme: 'light', accent: '#0f766e', font: 'Plus Jakarta Sans', grade: '', cuts: ['dissolve', ''], title: 'fade', captions: 'fx-clean-focus', music: ['corporate', 'lofi'],
    recipe: 'What a customer says. Only real words from the files or the wish: if there is no review, choose another way to show the product and say so in "why". Order: title (the strongest words of the review), quote or talk, product shots, contact.' },
  { id: 'beforeafter', name: 'Before and after', about: 'Salon, repair, interiors', icon: 'split', colors: ['#64748b', '#22c55e'],
    pace: 3, theme: 'dark', accent: '#22c55e', font: 'Montserrat', grade: '', cuts: ['wipeLeft', ''], title: 'pop', captions: 'hormozi', music: ['upbeat', 'lofi'],
    recipe: 'A change people can see. Order: title (what changed), the before, the work if there is footage of it, compare (before and after side by side), the after in full, contact.' },
  { id: 'explainer', name: 'Explainer', about: 'Steps, icons, a clear voice', icon: 'list', colors: ['#5b5bf6', '#22d3ee'],
    pace: 4.2, theme: 'light', accent: '#5b5bf6', font: 'Inter Tight', grade: '', cuts: ['push', 'dissolve'], title: 'fade', captions: 'fx-clean-focus', music: ['corporate', 'lofi'], voice: ['neha', 'Clear, friendly, not too fast'],
    recipe: 'Explains a service or an app. Order: title (the problem), the answer in one line, points (how it works, three steps at most), proof or a number if there is a real one, contact. Every scene has a voice line unless the user has their own voice.' },
  { id: 'place', name: 'Property or place', about: 'Homes, hotels, restaurants', icon: 'pin', colors: ['#d6b98c', '#14532d'],
    pace: 3.2, theme: 'luxury', accent: '#d6b98c', font: 'Playfair Display', grade: 'warm', cuts: ['dissolve', 'tweenSoftLeft', 'dissolve'], title: 'fade', captions: 'cr-luxe', music: ['ambient', 'corporate'], voice: ['neha', 'Warm and inviting'],
    recipe: 'A home, hotel, shop or restaurant. Order: title (what and where), the best view, then room by room or dish by dish with its name as a short title, the facts (size, price, distance) as points, contact with address and phone.' },
  { id: 'cinematic', name: 'Cinematic', about: 'Calm, film colours, few words', icon: 'film', colors: ['#0f4c5c', '#e36414'],
    pace: 4.4, theme: 'dark', accent: '#e8d9b5', font: 'Playfair Display', grade: 'cinematic', cuts: ['dissolve', '', 'dissolve'], title: 'fade', captions: 'lyric-cinema', music: ['cinematic', 'ambient'],
    recipe: 'A calm film. Long, beautiful shots, each held 3 to 6 seconds. At most three titles in the whole video, a few words each. No cards, no prices unless the user asks.' },
  { id: 'own', name: 'My own', about: 'Only what you write', icon: 'pen', colors: ['#a3a3a3', '#404040'],
    pace: 3, theme: 'dark', accent: '#ff6b35', font: 'Montserrat', grade: '', cuts: ['', 'dissolve'], title: 'fade', captions: 'hormozi', music: ['lofi', 'upbeat'],
    recipe: 'Follow the user\'s words exactly. Add nothing they did not ask for: no price, no call to action, no captions, no music unless their words or files point to it.' },
];
export const styleOf = (id) => AI_STYLES.find((s) => s.id === id) || AI_STYLES.at(-1);

/** The steps shown while a video is made. */
export const AI_STEPS = [
  ['prepare', 'Opening your files'],
  ['look', 'Looking and listening'],
  ['plan', 'Writing the plan'],
  ['voice', 'Recording the voice'],
  ['cutout', 'Preparing product photos'],
  ['build', 'Building your video'],
  ['check', 'Checking the result'],
  ['sound', 'Adding music and sounds'],
  ['preview', 'Making a preview'],
];

// ---- prices ---

/** 1299 -> "₹1,299" (India counts 1,00,000). */
export function priceText(value, currency = '₹') {
  const n = Number(value);
  if (!(n >= 0)) return '';
  const cents = Math.round((n % 1) * 100);
  const whole = Math.floor(n + 1e-9).toLocaleString(currency === '₹' ? 'en-IN' : 'en-US');
  return `${currency}${whole}${cents ? `.${String(cents).padStart(2, '0')}` : ''}`;
}

/** Whole percent off, or 0 when there is none. Rounded down, so an advert never promises more than it gives. */
export const percentOff = (was, now) => (Number(was) > Number(now) && Number(now) > 0 ? Math.floor(((was - now) / was) * 100 + 1e-9) : 0);
