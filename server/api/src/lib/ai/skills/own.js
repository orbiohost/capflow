// Our own AI skills, as they are before an admin changes anything in Admin -> AI skills. Each has:
//   words   what brings it in, in English, Hinglish and Hindi (pick.js)
//   text    for Lune High and connected apps, with the names of our tools
//   lite    for Lune Lite, with the names of its simple tools (../lite.js); liteTools: the ones it needs besides the usual ones
//   plan    for the AI Editor's plan: scenes and words, no tools
//   recipe  ready-made steps with blanks (recipe.js)
// Texts go along with a request and cost the user a little every time: short, and only what a good
// model would not do by itself. Nothing here may invent a price, a name or a review.
// The guides, styles and jobs of ../../mcp/guides.js are at the end: they are skills too.
import { FEATURES } from './features.js';
import { GUIDE_TOPICS, JOBS, STYLES, guideText } from '../../mcp/guides.js';

const text = (key, about, more) => ({ key, about, type: 'text', ...more });
const need = { needed: true };
const list = (key, about, more) => ({ key, about, type: 'list', ...more });
const media = (key, about, more) => ({ key, about, type: 'media', ...more });
/** Filled in with the first colour of the user's brand kit when nothing is given. */
const accent = (value) => ({ key: 'accent', about: 'main colour as #rrggbb', type: 'color', brand: true, value });
const music = (value) => text('music', 'lofi, upbeat, cinematic, trap, corporate, ambient or none', { value });
const scene = (as, name, content, more = {}) => {
  const { if: when, media_ids, ...args } = more;
  return { as, ...(when ? { if: when } : {}), tool: 'add_scene', args: { scene: name, content, accent: '{accent}', ...(media_ids ? { media_ids: [media_ids] } : {}), ...args } };
};
const into = (as, type, when) => ({ ...(when ? { if: when } : {}), tool: 'set_transition', args: { clip_id: `$${as}.clip_id`, side: 'in', type, duration: 0.5 } });
const MUSIC = { if: 'music', tool: 'add_music', args: { style: '{music}' } };
const CONTACT = [text('shop', 'name of the shop'), text('phone', 'phone number'), text('address', 'address or city')];
const contact = (title, more) => scene('contact', 'contact', { title, name: '{shop}', phone: '{phone}', whatsapp: null, address: '{address}', url: null, text: null }, { duration: 4, if: 'shop', ...more });

const ALL = ['high', 'lite', 'editor', 'apps'];

const SKILLS = [
  // ---- Social ----
  {
    id: 'hook', name: 'Hook in 2 seconds', category: 'social', about: 'An opening that stops people from scrolling on', on: ALL,
    words: ['hook', 'strong opening', 'strong start', 'better opening', 'grab attention', 'stop the scroll', 'first 2 seconds', 'first 3 seconds', 'opening line', 'shuruaat', 'shuru mein', 'हुक', 'शुरुआत', '-cut out the first', '-cut the first', '-cut off the first', '-delete the first', '-remove the first', '-trim the first', '-mute the first'],
    text: `- The first picture is the most surprising or finished moment of the video, not a logo or a greeting. If it comes later, move it to the front.
- One line of 3 to 7 words that opens a question or names the result: "I stopped doing this", "₹499 or ₹4,999?". Take it from what is said or shown; promise nothing the video doesn't keep.
- It is on screen from 0.0 s, at the top third (y about -0.2), size 110 to 150, and stays 2 to 2.5 s.
- Something moves at once: letters that pop, plus a punch-in on the picture (scale 1 to 1.08 in 0.4 s).
- One sound on it. No fade from black, no slow intro.`,
    lite: 'The ready-made steps put one line at the top for the first 2.4 seconds, with a sound. Write the line: 3 to 7 words that open a question or name the result, taken from what the video shows. They do nothing else: say only that a line was added.',
    plan: 'The first scene is a title of 3 to 7 words over the strongest moment of the files, 2 to 2.5 seconds, never a greeting or a logo. The words open a question or name the result, and the video keeps that promise.',
    recipe: {
      blanks: [text('line', 'the opening line, 3 to 7 words', need)],
      steps: [
        { as: 'title', tool: 'add_text', args: { text: '{line}', start: '{start}', duration: 2.4, style: { preset: 'hook', size: 120 }, transform: { y: -0.2 } } },
        { tool: 'set_text_animator', args: { clip_id: '$title.clip_id', preset: 'popChars' } },
        { tool: 'add_sfx', args: { sounds: [{ sound: 'whoosh', time: '{start+0.1}' }] } },
      ],
    },
  },
  {
    id: 'talking-reel', name: 'Talking reel', category: 'social', about: 'Someone speaks to the camera: tight, with captions and small zooms', on: ['high', 'editor', 'apps'],
    words: ['talking reel', 'talking head', 'talking video', 'jump cuts', 'reel from my speech', 'speaking to the camera', 'bolne wali video', 'bolne wala video', 'bolne wali reel', 'बोलने वाला वीडियो', 'टॉकिंग'],
    text: `Cut first, decorate later: a cut moves everything after it.
1. get_transcript. None yet: make_captions (it uses credits: only when the user wants captions or agreed).
2. remove_words (fillers, repeats), then remove_silence with keep 0.15, then cut_ranges for wrong starts, repeated takes (keep the last) and side remarks, all ranges in one call. Never cut inside a word.
3. Begin with the strongest sentence, not with "hello guys".
4. Hide the jumps: every second piece gets scale 1.1 with update_clip, in one batch_edit.
5. Captions: update_captions template "hormozi", position_y about 0.72, two to four words at a time.
6. A graphic only where a number, name or list is said (add_motion: counter, lowerThird, checklist). Three at most in a minute.
Something changes on screen every 2 to 4 seconds. Music at a low volume, or none.`,
    plan: 'Use talk scenes in the order that makes sense, starting with the strongest sentence. Leave out greetings, wrong starts, repeated takes and side remarks. Captions true. A title only where a number, a name or a list is said.',
  },
  {
    id: 'podcast-clip', name: 'Podcast clip', category: 'social', about: 'One good moment of a long talk as a short', on: ['high', 'editor', 'apps'],
    words: ['podcast', 'podcast clip', 'interview clip', 'best moment', 'clip from the interview', 'short from the podcast', 'पॉडकास्ट', 'इंटरव्यू'],
    text: `1. get_transcript for all of it. Look for one part of 20 to 60 seconds that stands on its own: a clear claim, a story with an end, or a surprising number. Tell the user in one sentence which part and why.
2. cut_ranges for everything else in one call. Start with the first word of the claim and end right after the point is made.
3. remove_silence with keep 0.2. Leave a natural laugh or pause where it matters.
4. Reel or Short: the speaker stays in the middle (update_clip fit "cover", x so that the face is centred). Two people: cut to the one who speaks.
5. add_motion lowerThird with name and role the first time someone is seen. Ask for a name you don't know.
6. Captions with two to four words at a time; a line at the top for the whole clip that says what it is about.
No effects on the voice, no loud music.`,
    plan: 'One part of 20 to 60 seconds that stands on its own: a claim, a short story or a surprising number. Use talk scenes only, with a title at the start that says what it is about. Captions true, quiet music or none.',
  },
  {
    id: 'hinglish-captions', name: 'Hinglish captions', category: 'social', about: 'Captions in Hindi, Hinglish or English that are easy to read', on: ['high', 'lite', 'apps'],
    words: ['captions', 'subtitles', 'hinglish captions', 'caption lagao', 'captions lagao', 'subtitle lagao', 'captions daalo', 'कैप्शन', 'सबटाइटल', '-remove the captions', '-delete the captions'],
    text: `- get_captions first. There are some already: change those with update_captions, don't make them again (that costs credits).
- make_captions: writing "roman" for Hinglish (Hindi in Latin letters, English words stay English), "native" for Devanagari, "english" to translate. Say which one if the user didn't.
- Look: update_captions template "hormozi" for reels, "hi-diya-glow" for festive Hindi, "fx-clean-focus" for calm videos.
- Reels and Shorts: position_y 0.68 to 0.75, so that the app's own buttons don't cover them; wide videos 0.85. Two to four words at a time, no more than two lines.
- Read them once: names, prices and brands are what goes wrong. Correct them with edits.`,
    lite: 'Captions are made with use_tool: tool "make_captions", args {"writing":"roman"} for Hinglish, "native" for Devanagari, "english" for English. Change their look or place with use_tool "update_captions", args {"template":"hormozi","position_y":0.72}. Is there a captions line in the list already? Then only use update_captions.',
  },
  {
    id: 'before-after', name: 'Before and after', category: 'social', about: 'Two pictures or clips that show the change', on: ALL,
    words: ['before and after', 'before after', 'transformation', 'makeover', 'pehle aur baad', 'pehle baad', 'पहले और बाद', 'पहले बाद'],
    text: `- Side by side is clearest: one scene, before on the left (top in a reel), after on the right (bottom), with a label on each. Both cropped to the same part and the same size.
- More drama: before alone for 1.5 s, slightly cold and flat (update_clip color saturation -20), then a wipe (set_transition "wipeLeft") to the after in full colour, with a sound on the wipe. The after stays longest.
- Never change the after picture itself, and don't make the before look worse than it was.`,
    lite: 'Use the ready-made steps when there are two files. By hand: the before clip first, then the after clip, transition "wipeLeft" between them, and a text "Before" and "After" at the top of each.', liteTools: ['transition'],
    plan: 'A compare scene with the before and the after file is the heart of the video; before it a short title, after it one or two scenes that show only the after. The before file is never shown again.',
    recipe: {
      blanks: [media('pictures', 'ids of two files: before, then after', need), text('title', 'a short line above'), text('before', 'label', { value: 'Before' }), text('after', 'label', { value: 'After' }), accent('#ff5a36')],
      steps: [scene('compare', 'compare', { before: '{before}', after: '{after}', title: '{title}' }, { duration: 5, media_ids: '{pictures}' }), { tool: 'add_sfx', args: { sounds: [{ sound: 'whoosh', time: '{end+0.3}' }] } }],
    },
  },
  {
    id: 'tips-list', name: 'Tips list', category: 'social', about: '"5 tips for ...": one tip at a time', on: ALL,
    words: ['tips', 'tips video', 'tips reel', '5 tips', '3 tips', 'list video', 'top 5', 'top 3', 'steps reel', 'tarike', 'टिप्स', 'तरीके'],
    text: `- Heading with the number ("3 ways to save on rent") on screen all the time, small, at the top. It counts for people who join late.
- One tip at a time, large and in the middle, 2.5 to 3 s each, at most 8 words. The strongest comes second, the second strongest last.
- All tips come in the same way; only the number changes colour. A small sound on each one.
- Footage under it: darken it a little (update_clip color brightness -25) so that words can be read.
- The end asks for one thing: save this, or follow for more.`,
    lite: 'One heading at the top for the whole video, and each tip as its own text in the middle, one after the other, 2.8 seconds each, all with the same comes_in. The ready-made steps do all of it.',
    plan: 'A title with the number of tips, then one short scene per tip (clip with a title, or points when there are no files), all the same length, then contact or a last line. At most 8 words per tip.',
    recipe: {
      blanks: [text('title', 'heading with the number of tips', need), list('tips', 'the tips, at most 8 words each', need), accent('#ffd400')],
      steps: [
        { as: 'heading', tool: 'add_text', args: { text: '{title}', start: '{start}', duration: '{tips_count*2.8}', style: { font: 'Montserrat', weight: 800, size: 58, color: '#ffffff', background: true, bgColor: '#000000', bgMode: 'fit', bgPadding: 18, bgRadius: 14 }, transform: { y: -0.34 } } },
        { as: 'number', each: 'tips', tool: 'add_text', args: { text: '{i+1}', start: '{start+i*2.8}', duration: 2.8, style: { font: 'Anton', size: 190, color: '{accent}', shadow: true }, transform: { y: -0.12 }, animation: { in: 'pop', out: 'fade' } } },
        { as: 'tip', each: 'tips', tool: 'add_text', args: { text: '{item}', start: '{start+i*2.8}', duration: 2.8, style: { font: 'Montserrat', weight: 800, size: 88, color: '#ffffff', shadow: true, box: true, boxW: 900, boxH: 420, boxFit: 'shrink' }, transform: { y: 0.1 }, animation: { in: 'slideUp', out: 'fade' } } },
        { each: 'tips', tool: 'add_sfx', args: { sounds: [{ sound: 'pop', time: '{start+i*2.8}' }] } },
      ],
    },
  },
  // ---- Shops ----
  {
    id: 'product-offer', name: 'Product offer', category: 'shops', about: 'One product with its price, the offer and how to order', on: ALL,
    words: ['product offer', 'product video', 'product reel', 'product ad', 'sell this product', 'product promo', 'promote my product', 'shop ad', 'advert for my shop', 'product ki video', 'product ka ad', 'प्रोडक्ट', 'dukaan ka ad', 'दुकान'],
    text: `Order: the product large, its price with the old one crossed out, one reason to buy, how to order. 10 to 20 seconds.
- Photo with a busy background: cut_out_photo first (uses credits: only if the user agrees), then it stands on a clean colour.
- The price is on screen within 4 seconds and again near the end. A discount in % only when both prices are known.
- One accent colour for price, button and badge. Product name in at most 4 words.
- The last scene stays 4 seconds: shop name, phone or WhatsApp, city. Leave out what you don't know; don't put in a stand-in.`,
    lite: 'The ready-made steps make the product card, the offer and the contact scene. Fill in only what the user gave; leave the rest out. Change words afterwards with change_card.', liteTools: ['change_card'],
    plan: 'Order: title with the offer or the buyer\'s question, the product (photo, name, price, old price), one reason to buy, contact. The price is said within 4 seconds and again near the end.',
    recipe: {
      blanks: [text('name', 'product name', need), text('line', 'one true line about it'), text('price', 'price with ₹'), text('was', 'old price with ₹, only if there is one'), text('offer', 'the offer in 1 to 3 words, e.g. "Flat 30% off"'), text('until', 'last day of the offer'), media('photo', 'id of the photo'), ...CONTACT, accent('#e11d2e'), music('upbeat')],
      steps: [
        scene('product', 'product', { name: '{name}', text: '{line}', price: '{price}', was: '{was}', badge: '{off}% OFF' }, { duration: 4.5, media_ids: '{photo}' }),
        scene('offer', 'offer', { small: '{name}', big: '{offer}', text: null, until: '{until}' }, { duration: 3.5, if: 'offer', theme: 'color' }), into('offer', 'zoomPunch', 'offer'),
        contact('Order now'), into('contact', 'push', 'shop'), MUSIC,
      ],
    },
  },
  {
    id: 'price-drop', name: 'Price drop', category: 'shops', about: 'The old price, the new price and what is saved, over a clip', on: ALL,
    words: ['price drop', 'new price tag', 'price tag', 'discount tag', 'show the discount', 'sale price', 'price cut', 'daam kam', 'price kam', 'discount dikhao', 'दाम कम', 'छूट'],
    text: `- Over the clip that shows the product: the old price for a moment, then the new one, larger, in the accent colour, with the old one crossed out.
- "% off" is always worked out from the two prices: round((1 - new / old) x 100). Without an old price there is no %.
- Beside the product, never on top of it. It stays at least 2.5 s.
- If the old price is shown or said anywhere else in the project, change it there too (get_hooks, set_hook; update_voiceover for a voice).`,
    lite: 'Put the price tag on with the ready-made steps: they work out the % themselves. Then change every other place that shows the old price with change_text or change_card.', liteTools: ['change_card'],
    plan: 'The product with its old and new price comes in the first 4 seconds, and an offer scene follows only when the wish names an end date or a discount.',
    recipe: {
      blanks: [text('price', 'new price with ₹', need), text('was', 'old price with ₹', need), text('label', 'word above it', { value: 'Now only' }), accent('#e11d2e')],
      steps: [
        scene('price', 'price', { label: '{label}', price: '{price}', was: '{was}' }, { start: '{start}', duration: 3.5 }),
        scene('badge', 'badge', { top: '{off}%', bottom: 'OFF' }, { start: '{start+0.4}', duration: 3.1, if: 'off' }),
        { tool: 'add_sfx', args: { sounds: [{ sound: 'pop', time: '{start+0.1}' }, { sound: 'ding', time: '{start+0.5}' }] } },
      ],
    },
  },
  {
    id: 'new-arrival', name: 'New arrival', category: 'shops', about: 'A new product or collection has come in', on: ALL,
    words: ['new arrival', 'new arrivals', 'new collection', 'just arrived', 'now in stock', 'launch my product', 'naya maal', 'naya collection', 'naya stock', 'नया माल', 'नया कलेक्शन', 'नया स्टॉक'],
    text: `Order: "New" with the name, two or three close looks, name and price, where to get it. 10 to 15 seconds.
- Hold back a little: a detail first, the whole product at 2 to 3 seconds.
- Each look has its own movement: one push-in, one slide, one slow turn. Not the same twice.
- Say what is new about it in one line, only from what the user wrote or the photo shows.
- Light and clean: the product has the strongest colour in the picture.`,
    lite: 'The ready-made steps make the opening, the product card and the contact scene. Then put the user\'s clips between them if there are some.', liteTools: ['transition'],
    plan: 'Title "New" with the name, close looks at different parts, the product with its price if known, contact. A detail first, the whole product afterwards.',
    recipe: {
      blanks: [text('name', 'product or collection', need), text('line', 'what is new, one line'), text('price', 'price with ₹'), media('photo', 'id of the photo'), text('small', 'small line above', { value: 'New arrival' }), ...CONTACT, accent('#0f766e'), music('upbeat')],
      steps: [
        scene('opening', 'offer', { small: '{small}', big: '{name}', text: '{line}', until: null }, { duration: 3, theme: 'color' }),
        scene('product', 'product', { name: '{name}', text: '{line}', price: '{price}', was: null, badge: 'NEW' }, { duration: 4.5, media_ids: '{photo}' }), into('product', 'push'),
        contact('Visit us today'), into('contact', 'push', 'shop'), MUSIC,
      ],
    },
  },
  {
    id: 'menu', name: 'Menu or price list', category: 'shops', about: 'Dishes or services with their prices', on: ALL,
    words: ['menu', 'menu video', 'price list', 'rate list', 'restaurant video', 'cafe video', 'food menu', 'dishes', 'salon services', 'khane ka menu', 'मेन्यू', 'मेनू', 'रेट लिस्ट'],
    text: `- Four to six lines on one picture at most; more go into a second scene. Name on the left, price on the right, same size, lined up.
- The dish that sells best comes first and gets its own close-up of 2 s.
- Food: warm colours (update_clip color temperature 15, saturation 12). Never cold or green.
- Prices exactly as given, with one currency sign. No "starting from" unless the user said so.
- Each list stays long enough to read: 0.6 s for every line, plus one second.`,
    lite: 'The ready-made steps make the list: give every dish as "Name | ₹price". Six at most; run it again for the next six.',
    plan: 'Title with the name of the place, the best dish close up, products scenes with two to six dishes each (names and exact prices), contact with address and phone.',
    recipe: {
      blanks: [text('title', 'heading', { value: 'Our menu' }), list('items', 'two to six, each "Name | ₹price"', need), media('photos', 'ids of photos in the same order'), ...CONTACT, accent('#c2410c'), music('lofi')],
      steps: [
        scene('list', 'products', { title: '{title}', items: [{ $each: 'items', name: '{item_1}', price: '{item_2}', was: '{item_3}' }] }, { duration: '{items_count*0.7+2}', media_ids: '{photos}' }),
        contact('Come and taste'), into('contact', 'dissolve', 'shop'), MUSIC,
      ],
    },
  },
  {
    id: 'festival-offer', name: 'Festival offer', category: 'shops', about: 'Diwali, Eid, Holi, Rakhi, New Year: a greeting, the offer, the shop', on: ALL,
    words: ['festival offer', 'festival reel', 'festival video', 'diwali', 'diwali offer', 'eid', 'eid offer', 'holi', 'holi offer', 'rakhi', 'raksha bandhan', 'navratri', 'durga puja', 'ganesh chaturthi', 'christmas offer', 'christmas sale', 'new year offer', 'new year sale', 'tyohar', 'दिवाली', 'दीवाली', 'होली', 'ईद', 'राखी', 'नवरात्रि', 'त्योहार'],
    text: `Order: greeting (2.5 to 3.5 s), the products or clips, the offer, the shop with a wish. 12 to 25 seconds.
- The greeting names the festival the user named, in the language of the video. One festival only.
- Deep red, gold and warm light for Diwali and weddings; bright powder colours for Holi; green and gold for Eid; green and red for Christmas.
- Ornaments at the edges, slow; the offer in the middle, still.
- Gods and religious signs only when the user has them in their files, never cut, tilted, or under a price.
- Say until when the offer runs, if it is known.`,
    lite: 'The ready-made steps make the greeting, the offer and the shop scene in festive colours. Give the festival as the user wrote it. Then add the user\'s own clips between them.', liteTools: ['transition'],
    plan: 'Greeting with the festival the user named, the products or clips, an offer scene if there is an offer, contact with a wish. Festive colours, slow ornaments, the offer itself is still.',
    recipe: {
      blanks: [text('festival', 'the greeting, e.g. "Happy Diwali"', need), text('offer', 'the offer in 1 to 3 words', need), text('line', 'what it is for, e.g. "on all sarees"'), text('until', 'last day'), ...CONTACT, accent('#f5c542'), music('cinematic')],
      steps: [
        scene('greeting', 'greeting', { small: null, title: '{festival}', from: '{shop}' }, { duration: 3.5, theme: 'festive' }),
        scene('offer', 'offer', { small: '{festival}', big: '{offer}', text: '{line}', until: '{until}' }, { duration: 4, theme: 'festive' }), into('offer', 'leakGold'),
        contact('Visit us', { theme: 'festive' }), into('contact', 'dissolve', 'shop'), MUSIC,
      ],
    },
  },
  {
    id: 'whatsapp-status', name: 'WhatsApp status', category: 'shops', about: 'A short upright video that works without sound', on: ALL,
    words: ['whatsapp status', 'status video', 'whatsapp video', 'status ke liye', 'whatsapp story', 'व्हाट्सएप', 'व्हाट्सऐप', 'स्टेटस'],
    text: `- 9:16, 10 to 25 seconds; a status is cut after a while, so the offer comes first.
- Most people watch it without sound: every fact is on screen, large. Nothing is only said.
- Three scenes at most: what it is, the price or offer, how to reply. "Reply YES to order" fits a status better than a web address.
- Large files get squeezed: strong colours, thick letters, no fine lines, nothing important in the lowest 12% or the top 10%.`,
    lite: 'Three scenes at most, large words, everything can be understood without sound. The ready-made steps make the offer and the last scene.',
    plan: 'At most three or four scenes and 25 seconds. The offer comes first, every fact is on screen in large words, and the last scene asks for a reply on WhatsApp.',
    recipe: {
      blanks: [text('offer', 'the message in 1 to 4 words', need), text('small', 'small line above'), text('line', 'one line below'), text('until', 'last day'), text('reply', 'what to do', { value: 'Reply YES to order' }), ...CONTACT, accent('#128c7e'), music('upbeat')],
      steps: [
        scene('offer', 'offer', { small: '{small}', big: '{offer}', text: '{line}', until: '{until}' }, { duration: 5, theme: 'color' }),
        scene('contact', 'contact', { title: '{reply}', name: '{shop}', phone: null, whatsapp: '{phone}', address: '{address}', url: null, text: null }, { duration: 5 }), into('contact', 'push'), MUSIC,
      ],
    },
  },
  {
    id: 'brand-look', name: 'Brand kit look', category: 'shops', about: 'The user\'s own colours, fonts and logo on the video', on: ['high', 'lite', 'apps'],
    words: ['brand kit', 'my brand', 'brand colors', 'brand font', 'brand fonts', 'my logo', 'our logo', 'company colors', 'mera logo', 'hamara logo', 'apna logo', 'ब्रांड', 'मेरा लोगो', '-logo reveal', '-animate my logo', '-logo animation'],
    text: `- use_tool apply_brand_kit does it in one call: fonts, colours and, with logo "top right" (or another corner), the logo. No need to read the kit first.
- Only the logo: { "fonts": false, "colors": false, "logo": "top right" }. Only the colours: { "fonts": false }.
- No brand kit yet: say that they can make one in Library, Brand kit, and ask for their main colour meanwhile. Don't guess it.
- Look once with get_frames afterwards: words that can't be read any more on the new colour get white or black.`,
    lite: 'Call use_tool with tool "apply_brand_kit" and args {} for colours and fonts; add "logo":"top right" when they want the logo; {"fonts":false,"colors":false,"logo":"top right"} for only the logo.',
  },
  // ---- Business ----
  {
    id: 'app-demo', name: 'App demo', category: 'business', about: 'A screen recording that people can follow', on: ['high', 'editor', 'apps'],
    words: ['app demo', 'demo video', 'screen recording', 'product tour', 'walkthrough', 'show my app', 'app ka demo', 'how my app works', 'डेमो', 'स्क्रीन रिकॉर्डिंग'],
    text: `- The recording goes on a device: add_device_mockup with media_id (phone for an app, browser for a website). auto_zoom on it finds the clicks by itself: zoom 1.6 to 1.9, hold until the result is seen.
- A still picture instead: add_cursor with stops that end on the button, then the next screen.
- Cut out waiting and typing (cut_ranges), or speed them up with update_clip speed 3.
- One title per step, at most 5 words, starting with a verb: "Pick a plan". Beside the device, not over it.
- A click sound on every click (add_sfx mouseClick or tap), "success" at the result.
- Show the result within 8 seconds, then how it was done. Nothing private on screen: names, mails, keys.`,
    plan: 'Show the result first, then two to four steps of how it is done, each a part of the recording with a title of at most 5 words that starts with a verb. Leave out waiting and typing. End with where to get it.',
  },
  {
    id: 'saas-promo', name: 'SaaS promo', category: 'business', about: 'Opening, features, a quote and the call to action', on: ALL,
    words: ['saas', 'saas promo', 'saas video', 'startup video', 'software video', 'launch video', 'product launch', 'promo for my app', 'promo for our app', 'website promo', 'app promo', 'सास'],
    text: `Order: the promise in one sentence, the product on a screen, two to four benefits, proof, one call. 25 to 45 seconds.
- Same theme, accent and font in every scene; one scene in theme "color" breaks the rhythm.
- Titles say what the customer gets ("Invoices that send themselves"), at most 7 words, not what the feature is called.
- Proof only if it is real: a number, customer or review that the user gave. Otherwise leave the scene out.
- Transitions that carry the eye in one direction: push, morphZoom, tweenSoftUp. Two kinds in the whole video.
- Things rise 40 px while they fade in, 0.5 to 0.8 s, "spring(170, 26, 1)". Nothing bounces.`,
    lite: 'The ready-made steps make the opening, the feature cards, the quote and the last scene. Give features as "icon | title | line" with an emoji as icon. Fill in a quote only when the user gave one.', liteTools: ['transition', 'change_card'],
    plan: 'Title with the promise in at most 7 words, the product on screen, points with two to four benefits, a quote or number only if it is in the files or the wish, contact with the web address.',
    recipe: {
      blanks: [text('title', 'the promise, at most 7 words', need), text('subtitle', 'one line under it'), list('features', 'two to six, each "emoji | title | short line"'), text('features_title', 'heading of the features', { value: 'Why teams like it' }), text('quote', 'a real customer quote'), text('person', 'who said it'), text('role', 'their role and company'), text('call', 'last line', need), text('button', 'button text', { value: 'Get started' }), text('url', 'web address'), media('screen', 'id of a picture or recording of the app'), text('theme', 'light or dark', { value: 'light' }), accent('#5b5bf6'), music('corporate')],
      steps: [
        scene('hero', 'hero', { eyebrow: null, title: '{title}', subtitle: '{subtitle}', url: '{url}' }, { duration: 5, theme: '{theme}', media_ids: '{screen}' }),
        scene('features', 'features', { title: '{features_title}', items: [{ $each: 'features', icon: '{item_1}', title: '{item_2}', text: '{item_3}' }] }, { duration: 6, theme: '{theme}', if: 'features' }), into('features', 'push', 'features'),
        scene('quote', 'testimonial', { quote: '{quote}', name: '{person}', role: '{role}' }, { duration: 5, theme: 'color', if: 'quote' }), into('quote', 'morphZoom', 'quote'),
        scene('last', 'cta', { title: '{call}', subtitle: null, button: '{button}', url: '{url}' }, { duration: 4, theme: '{theme}' }), into('last', 'push'), MUSIC,
      ],
    },
  },
  {
    id: 'testimonial', name: 'Customer review', category: 'business', about: 'What a customer really said', on: ALL,
    words: ['testimonial', 'customer review', 'review video', 'customer quote', 'google review', 'feedback video', 'client review', 'grahak ka review', 'रिव्यू', 'ग्राहक'],
    text: `- Their exact words. You may leave out parts, never add or improve any. No review given: ask for it.
- One thought on screen, at most 25 words, with the strongest three to five words in the accent colour (style_words).
- Name and what they are (city, company, "customer since 2023") only as given. Their photo if there is one.
- It stays 0.35 s for every word, at least 4 s. Calm: a slow push-in, soft music, no effects.
- A video of the customer speaking: keep their own sound, captions on, cut only between sentences.`,
    lite: 'Use the customer\'s exact words. The ready-made steps make the scene. Never write a review yourself.',
    plan: 'A quote scene with the customer\'s exact words from the files or the wish, before it the product in use, after it contact. Never write or improve a review.',
    recipe: {
      blanks: [text('quote', 'the customer\'s exact words', need), text('person', 'their name', need), text('role', 'city, company or product'), media('photo', 'id of their photo'), text('theme', 'light, dark, color or luxury', { value: 'light' }), accent('#0f766e')],
      steps: [scene('quote', 'testimonial', { quote: '{quote}', name: '{person}', role: '{role}' }, { duration: 6, theme: '{theme}', media_ids: '{photo}' })],
    },
  },
  {
    id: 'numbers', name: 'Numbers and charts', category: 'business', about: 'Results, growth and comparisons that can be understood at once', on: ALL,
    words: ['chart', 'graph', 'bar chart', 'growth chart', 'show the numbers', 'statistics', 'our results', 'sales report', 'data video', 'infographic', 'aankde', 'चार्ट', 'ग्राफ', 'आंकड़े'],
    text: `- One number per picture. First what it means, then the number, then the chart as proof.
- add_motion: counter for one number, bars for a comparison (up to 6), lineChart for time, pie for parts of a whole (up to 4), stat for a card. add_data_chart when the project already has a table (set_data).
- Give every setting that shows words (title, label, values, labels, prefix, suffix): the examples are not the user's.
- Only the last or most important bar is in the accent colour, the others are grey.
- Bars start at 0. Exact numbers, rounded for the eye ("2.4 lakh", not "2,41,387"). No number that was not given.
- The counter ends 1 s before the scene does, with a "ding" on the end.`,
    lite: 'One number: add_graphic counter (from 0, to the number, prefix, suffix, label). Comparison: bars with title, values "20, 45", labels "Jan, Feb". Parts of a whole: pie. Give all words; only numbers the user gave.', liteTools: ['add_graphic', 'change_graphic'],
    plan: 'Number scenes with one number each and a few words that say what it means. Only numbers from the files or the wish.',
    recipe: {
      blanks: [{ key: 'value', about: 'the number', type: 'number', needed: true }, text('prefix', 'e.g. ₹'), text('suffix', 'e.g. + or %'), text('label', 'what it is, a few words', need), text('chart_title', 'title of a chart after it'), text('values', 'its numbers: "20, 45, 80"'), text('labels', 'their names: "Jan, Feb, Mar"'), accent('#5b5bf6')],
      steps: [
        scene('number', 'number', { value: '{value}', prefix: '{prefix}', suffix: '{suffix}', label: '{label}' }, { duration: 3.5, theme: 'dark' }),
        { as: 'bars', if: 'values', tool: 'add_motion', args: { type: 'bars', settings: { title: '{chart_title}', values: '{values}', labels: '{labels}', suffix: '', color: '#8a8f98', highlight: '{accent}' }, start: '{end+3.5}', duration: 5 } },
      ],
    },
  },
  {
    id: 'event-invitation', name: 'Event invitation', category: 'business', about: 'What, when, where and how to come', on: ALL,
    words: ['invitation', 'invite video', 'event video', 'wedding invitation', 'birthday invitation', 'opening ceremony', 'grand opening', 'workshop invite', 'nimantran', 'shaadi ka card', 'निमंत्रण', 'शादी का कार्ड', 'आमंत्रण'],
    text: `Order: who invites to what, date and time, place, how to answer. 12 to 20 seconds.
- Date, time and place each have their own moment and stay at least 3 s. Weekday with the date, if it was given.
- Check the words twice: names, date, place exactly as the user wrote them. Ask when one is missing; don't leave a blank on screen.
- Wedding: luxury or festive colours, thin serif letters, slow fades, no jokes. Birthday: bright, bouncy. Business: clean, one colour.
- The last scene says how to answer, with a number or an address, and stays 4 s.`,
    lite: 'The ready-made steps make the opening, the date with the place, and the answer scene. Names, date and place exactly as the user wrote them.',
    plan: 'Greeting with who invites to what, a title with date and time, a title or clip with the place, contact with how to answer. Names, date and place exactly as in the wish or the files.',
    recipe: {
      blanks: [text('event', 'what it is, e.g. "Riya & Aman are getting married"', need), text('from', 'who invites'), text('date', 'date, with weekday if given', need), text('time', 'time'), text('place', 'place', need), text('answer', 'what to do', { value: 'We hope to see you there' }), text('phone', 'number to answer to'), text('theme', 'festive, luxury, light, dark or color', { value: 'luxury' }), accent('#c8a96a'), music('ambient')],
      steps: [
        scene('greeting', 'greeting', { small: null, title: '{event}', from: '{from}' }, { duration: 4, theme: '{theme}' }),
        scene('date', 'offer', { small: '{time}', big: '{date}', text: '{place}', until: null }, { duration: 4.5, theme: '{theme}' }), into('date', 'dissolve'),
        scene('answer', 'contact', { title: '{answer}', name: '{from}', phone: '{phone}', whatsapp: null, address: '{place}', url: null, text: null }, { duration: 4, theme: '{theme}' }), into('answer', 'dissolve'), MUSIC,
      ],
    },
  },
  // ---- Craft ----
  {
    id: 'smooth-motion', name: 'Smooth, professional motion', category: 'craft', about: 'Animation that looks made by a professional', on: ['high', 'lite', 'editor', 'apps'],
    words: ['smooth', 'smoother', 'professional', 'more professional', 'polish', 'looks cheap', 'motion design', 'after effects style', 'better animation', 'high quality', 'accha banao', 'acchi animation', 'प्रोफेशनल', 'अच्छा बनाओ', 'एनिमेशन', '-slow motion', '-slow-mo', '-smooth slow'],
    text: `- One way of moving for the whole video: the same ease, the same length, one main direction. Two kinds of transition at most.
- In: 0.4 to 0.6 s, ease [0.16, 1, 0.3, 1]. Out: a quarter shorter, "easeIn". Never "linear" for something that starts or stops. No bounce, unless the video is playful.
- Several things: 0.06 to 0.1 s apart, in the order they are read, all within half a second.
- Move two things at once at most: opacity with y (40 px), or scale from 0.92. Not everything from every side.
- Nothing stands still for more than 3 s: a push-in of 3 to 5% over the whole clip, ease "linear".
- Fewer looks: one font pair, two colours and white, the same margins everywhere. Take away before you add.
Look with get_frames once, then send all changes in one batch_edit.`,
    lite: 'Give all texts the same comes_in ("slideUp") and goes_out ("fade"). One kind of transition everywhere: transition "dissolve" or "push". A slow zoom on each video: animate size 1 to 1.05 over the whole clip. One font for all texts. Take away effects that fight with each other.', liteTools: ['transition', 'animate'],
    plan: 'One look for all scenes: the same way of coming in, two kinds of cut at most, short titles, no two scenes with the same layout in a row.',
  },
  {
    id: 'beat-cuts', name: 'Cuts on the beat', category: 'craft', about: 'Pictures and movement that hit the music', on: ['high', 'apps'],
    words: ['on the beat', 'to the beat', 'beat sync', 'beat ke saath', 'cuts on the beat', 'sync to the music', 'with the music', 'music ke saath', 'beat', 'beats', 'बीट', 'म्यूज़िक के साथ'],
    text: `- detect_beats with clip_id of the music gives the exact times. Music from add_music: its bars_at are the bars, no need to detect.
- Cut on bars or every second beat, not on every beat: pieces of 1 to 2 s. A short run of cuts on every beat only at the drop.
- trim_clip and move_clip so that a cut lies within 0.03 s of the beat, all in one batch_edit. The picture may change one frame early, never late.
- Hits: scale 1 to 1.12 at the beat and back to 1 within 0.25 s (set_keyframes), on one layer only.
- The best shot lands on the drop. Leave half a second still before it.
- Speech goes first: never cut a word for a beat.`,
  },
  {
    id: 'sound-design', name: 'Sound design', category: 'craft', about: 'Music and effects at the right level and the right moment', on: ['high', 'lite', 'apps'],
    words: ['sound effects', 'sound design', 'add sounds', 'sfx', 'whoosh', 'background music', 'add music', 'music lagao', 'music daalo', 'sound lagao', 'म्यूज़िक लगाओ', 'संगीत', 'साउंड'],
    text: `- add_music once for the whole video, volume left alone: it gets quieter under speech by itself. upbeat for shops, corporate for apps, lofi for talks, cinematic for stories and festivals, trap for fast reels, ambient for calm ones. There is music already: keep it.
- add_sfx, all in one call, align "peak". Things that fly in or a transition: whoosh, whooshSoft. Icons and list items: pop. A point made or a price: ding. Before a reveal: riser; on it: boom. Clicks: mouseClick or tap.
- One sound per event, about one per cut, and vary them. None under an important word, none for small movements.
- The last sound ends before the picture does. A clean end: fade_out of 1 s on the music.`,
    lite: 'Use use_tool: "add_music" with {"style":"upbeat"} (or lofi, corporate, cinematic, trap, ambient) once, and "add_sfx" with {"sounds":[{"sound":"whoosh","time":2.5},{"sound":"pop","time":4}]} in one call: whoosh on cuts, pop on icons, ding on a price. Not more than one per cut.', liteTools: ['sound'],
  },
  {
    id: 'colour-look', name: 'Colour look', category: 'craft', about: 'One look for all clips, with natural skin', on: ['high', 'lite', 'apps'],
    words: ['color look', 'color grade', 'color grading', 'grade', 'cinematic look', 'cinematic color', 'fix the colors', 'match the colors', 'looks dull', 'too dark', 'film look', 'rang theek', 'color theek', 'रंग', 'कलर'],
    text: `- First even out, then the look. Clip by clip: exposure, then temperature, then contrast (update_clip color, -100 to 100; 10 to 25 is a lot). Clips of one place must match.
- Look for all of them: one adjustment layer on top (add_layer adjustment) with set_filter or grade_color, so it can be changed in one place. Intensity 0.4 to 0.7.
- Skin decides: if faces turn orange, green or grey, take the look back.
- teal-orange for travel and stories, warm for food, homes and weddings, vivid for products, film or fade for a calm mood, bw only on request.
- Titles, logos and product photos stay above the adjustment layer. Never change the colour of a product.
- Compare before and after with get_frames.`,
    lite: 'Use look on "videos" with one filter for all of them: warm for food and weddings, vivid for products, teal-orange for travel, cinematic for stories. Too dark: brightness 15, contrast 8. Never on texts or logos.', liteTools: ['look'],
  },
  {
    id: 'clean-speech', name: 'Clean up speech', category: 'craft', about: 'Pauses, fillers and noise out, a clear voice', on: ['high', 'apps'],
    words: ['clean up my speech', 'remove the pauses', 'remove pauses', 'remove silence', 'cut the silence', 'remove ums', 'filler words', 'ums and uhs', 'background noise', 'clear voice', 'voice saaf', 'awaaz saaf', 'khamoshi hatao', 'आवाज़ साफ', 'शोर'],
    text: `- remove_words (fillers and repeats) needs captions: get_captions first; none: make_captions, only if the user agrees to the credits. remove_silence works without them.
- remove_silence: min_pause 0.45, keep 0.15 for a reel; 0.7 and 0.25 for a calm talk. Leave the pause before a punchline.
- Noise and clarity: update_clip audio denoise true, enhance_voice true. Then loudness, not before.
- Voice volume 1, music under it as it is (it gets quieter by itself).
- Everything after a cut moves. Do this before titles, music and sounds; if there are some already, check them with get_frames afterwards.
- Say how many seconds were taken out.`,
  },
  {
    id: 'logo-reveal', name: 'Logo reveal', category: 'craft', about: 'A short opening or ending with the logo', on: ALL.filter((p) => p !== 'editor'),
    words: ['logo reveal', 'logo animation', 'logo intro', 'logo outro', 'animate my logo', 'animate the logo', 'logo sting', 'intro banao', 'logo ka intro', 'लोगो इंट्रो', 'लोगो एनिमेशन'],
    text: `- 2 to 3.5 s in all; the logo stands complete and still for at least 1 s at the end.
- An SVG: import_svg with layers "parts", parts come in 0.08 s apart (scale 0.8 to 1 and opacity), lines draw themselves with shape.trimEnd. A picture: scale 0.86 to 1 with a short blur, once.
- Never stretch, recolour, tilt or cut a logo, and leave room around it: half its height.
- Plain background in a brand colour. One effect at most: a light sweep or a faint glow.
- Sound: riser 0.8 s before, "logoSting" or "boom" exactly when it lands (align "peak").
- The user's logo is in their brand kit (get_brand_kit) or the project's media. None there: ask for it, don't draw one.`,
    lite: 'The ready-made steps bring the logo in and hold it. Give the id of the logo\'s file from the project. No logo in the project: say that they can add it first.',
    recipe: {
      blanks: [media('logo', 'id of the logo picture', need), text('line', 'a short line under it'), accent('#111318')],
      steps: [
        { as: 'back', tool: 'add_layer', args: { kind: 'solid', color: '{accent}', start: '{end}', duration: 3.2 } },
        { as: 'logo', each: 'logo', tool: 'add_media_clip', args: { media_id: '{item}', start: '{end}', duration: 3.2, on_top: true, transform: { scale: 0.45, y: -0.04 } } },
        { tool: 'set_keyframes', args: { clip_id: '$logo.clip_id', property: 'scale', keyframes: [{ time: 0, value: 0.38 }, { time: 0.8, value: 0.45, ease: 'easeOut' }] } },
        { tool: 'set_keyframes', args: { clip_id: '$logo.clip_id', property: 'opacity', keyframes: [{ time: 0, value: 0 }, { time: 0.4, value: 1, ease: 'easeOut' }] } },
        { as: 'line', if: 'line', tool: 'add_text', args: { text: '{line}', start: '{end+0.7}', duration: 2.5, style: { font: 'Montserrat', weight: 600, size: 46, color: '#ffffff' }, transform: { y: 0.24 }, animation: { in: 'fade' } } },
        { tool: 'add_sfx', args: { sounds: [{ sound: 'logoSting', time: '{end+0.5}', align: 'peak' }] } },
      ],
    },
  },
];

// ---- the guides, styles and jobs connected apps already had ----

const STYLE_WORDS = {
  bold_social: ['bold style', 'bold look', 'bold social'], clean_saas: ['clean look', 'clean style'], cinematic: ['cinematic', 'like a movie', 'film jaisa', 'सिनेमैटिक'], playful: ['playful', 'fun style', 'for kids', 'bachchon ke liye'],
  luxury: ['luxury', 'premium look', 'royal look', 'elegant', 'लग्जरी', 'शाही'], news: ['news style', 'breaking news', 'news channel'], indian_festive: ['festive look', 'desi style', 'traditional indian'], retro: ['retro', 'vintage', 'old school', '90s'],
  tech: ['futuristic', 'tech style', 'cyberpunk'], handmade: ['handmade', 'paper style', 'scrapbook'], minimal: ['minimal', 'minimalist', 'simple and clean'],
};
const LINES = { fonts: 'Fonts', colours: 'Colours', movement: 'Movement', text: 'Text', transitions: 'Transitions', sound: 'Sound', tools: 'Tools' };
const plainOne = { lite: '', plan: '', liteTools: [], recipe: null };

/** A style's text and back: "Fonts: Anton …" on a line of its own. */
export const styleText = (s) => Object.entries(LINES).filter(([k]) => s[k]).map(([k, label]) => `${label}: ${s[k]}`).join('\n');
export function styleParts(content) {
  const parts = {};
  let last = null;
  for (const line of content.split('\n')) {
    const at = Object.entries(LINES).find(([, label]) => line.startsWith(`${label}:`));
    if (at) parts[(last = at[0])] = line.slice(at[1].length + 1).trim();
    else if (line.trim()) parts[last || 'more'] = `${parts[last || 'more'] ? `${parts[last || 'more']} ` : ''}${line.trim()}`;
  }
  return parts;
}
export const jobText = (steps) => steps.map(([tool, why]) => `${tool}: ${why}`).join('\n');
/** The steps of a job, or null when an admin wrote it another way. */
export function jobSteps(content) {
  const steps = content.split('\n').filter((l) => l.trim()).map((l) => l.match(/^([a-z_]+): (.+)$/)).map((m) => m && { tool: m[1], why: m[2] });
  return steps.length && steps.every(Boolean) ? steps : null;
}

export const OWN = [
  ...[...SKILLS, ...FEATURES].map((s) => ({ type: 'skill', lite: '', plan: '', liteTools: [], recipe: null, ...s })),
  ...STYLES.map((s) => ({ ...plainOne, id: `style-${s.id}`, type: 'style', category: 'directions', name: s.name, about: s.suits, words: STYLE_WORDS[s.id] || [], text: styleText(s), on: ['high', 'apps'] })),
  ...JOBS.map((j) => ({ ...plainOne, id: `job-${j.id}`, type: 'job', category: 'jobs', name: j.title, about: 'Steps that find_tools gives for a whole job', words: j.words, text: jobText(j.steps), on: ['apps'] })),
  ...GUIDE_TOPICS.filter((t) => t !== 'style').map((t) => ({ ...plainOne, id: `guide-${t}`, type: 'guide', category: 'guides', name: `Guide: ${t.replace(/_/g, ' ')}`, about: guideText(t).about, words: [], text: guideText(t).text, on: ['apps'] })),
];
