// Ready-made jobs (MCP prompts): apps show them in a menu ("/" in Claude) and send the text to the
// assistant as if the user wrote it.
import { skillsFor } from '../ai/skills/store.js';
import { badRequest } from '../errors.js';
import { blanksOf } from './skillTools.js';

const PROJECT = { name: 'project', description: 'Name of the project (default: the last one edited)', required: false };
const which = (a) => (a.project ? `the Framity project "${a.project}"` : 'my Framity project (the one I edited last: tell me its name first)');
const END = 'Work in batches with batch_edit so each step is one undo. At the end run review_video, fix what is really wrong, and tell me in a few plain sentences what you did and what I should look at. Do not export unless I ask.';

const CREATE = 'Read get_guide "creative" and "style" first, choose one direction and tell me in one sentence which and why.';

export const PROMPTS = [
  {
    name: 'tighten_talking_video',
    title: 'Tighten a talking video',
    description: 'Cut pauses, filler words, stutters and repeated takes, and keep what matters',
    arguments: [PROJECT, { name: 'length', description: 'Wanted length, e.g. "about 60 seconds"', required: false }],
    text: (a) => `Tighten the speech in ${which(a)}.
1. Save a checkpoint, then read it all with get_transcript. If nothing is transcribed, ask me to press Auto captions first.
2. Cut filler words and stutters with remove_words (preview first), then pauses with remove_silence.
3. Read the transcript again. Cut repeated takes (keep the best one, usually the last), tangents and slow starts with cut_ranges${a.length ? `, until the video is ${a.length}` : ''}. Never cut in the middle of a word or change the meaning of a sentence. Tell me what you cut out and why.
4. Hide hard jumps on the same shot with a small punch-in (scale 1.08 to 1.15) on every other piece.
${END}`,
  },
  {
    name: 'make_vertical_short',
    title: 'Make a vertical short',
    description: 'Turn a project into a 9:16 short for Reels, Shorts or TikTok',
    arguments: [PROJECT, { name: 'topic', description: 'What the short should be about', required: false }, { name: 'app', description: 'Instagram Reels, YouTube Shorts or TikTok', required: false }],
    text: (a) => `Make a vertical short (9:16, 20 to 45 seconds)${a.app ? ` for ${a.app}` : ''} from ${which(a)}${a.topic ? ` about ${a.topic}` : ''}.
1. Save a checkpoint named "Before the short".
2. Read get_transcript and look at get_frames. Pick the strongest part: a hook in the first two seconds, one idea, a clear end. Tell me your choice in one sentence.
3. Cut everything else with cut_ranges, switch the project to 9:16 and place the footage so the person or subject stays in the middle of the picture. Check with get_frames.
4. Add a short hook title at the start, turn the captions on, and show the safe area${a.app ? ` of ${a.app}` : ''}. Move everything into it.
5. Give it energy: something changes on screen every two to three seconds (a zoom on a key word, an icon, a number, b-roll), a sound effect on the important ones (add_sfx), and music under it (add_music).
${END}`,
  },
  {
    name: 'add_titles_and_graphics',
    title: 'Add titles and graphics',
    description: 'An opening title, lower thirds and graphics that fit what is said',
    arguments: [PROJECT, { name: 'style', description: 'e.g. "clean and minimal", "bold and playful", or brand colours', required: false }],
    text: (a) => `Add titles and graphics to ${which(a)}${a.style ? ` in this style: ${a.style}` : ''}.
Look at the whole video with get_frames and read get_transcript. Read get_guide "style" and choose the direction that suits the footage (one font pair, two or three colours, one way of moving); use it everywhere and tell me which one. Then add: an opening title, a lower third the first time each person speaks (ask me for names you don't know), and a graphic where a number, place, list or comparison is mentioned (look at list_catalog kind "motion" and "maps" first; add_shape for your own icons). Keep faces free, leave each text on screen long enough to read, and let every graphic come in and go out in its own way, inside that one direction.
${END}`,
  },
  {
    name: 'make_saas_promo',
    title: 'Make a SaaS promo',
    description: 'A product video from scratch: opening, features, demo, prices and a call to action',
    arguments: [PROJECT, { name: 'product', description: 'What it is called and what it does, or its web address', required: true }, { name: 'style', description: 'Brand colour, light or dark, font, length', required: false }],
    text: (a) => `Make a product video in ${which(a)} for: ${a.product}.${a.style ? ` Style: ${a.style}.` : ''}
1. If I gave a web address, read it with your own web tools. Write down in one short list: the promise in one sentence, three benefits, the main screens, the prices (only real ones), a real customer quote if there is one, the last call. Never invent numbers, customers or prices: ask me, or leave the scene out.
2. Look at the project's media with get_project. If there is a screen recording, it is the heart of the video. If there is none, use an empty mockup and tell me what to record.
3. Build 25 to 45 seconds with add_scene in one batch: hero, features, then the demo, then dashboard, logos, testimonial or pricing where there is something true to say, and cta last. Same theme, accent and font in all of them (one scene may use theme "color" to break the rhythm). Few words: titles of at most seven.
4. The demo: add_device_mockup with the recording, auto_zoom on it, or add_cursor when it is a still picture, and a short title for each step with add_text.
5. Read get_guide "style" first and keep to one direction. Transitions that carry the eye from scene to scene (push, morphZoom, tweenSoftUp), chosen to fit it. My own music from the project under the whole video, or add_music when there is none; a click with every click and a soft whoosh into the scenes (add_sfx).
6. Look at get_frames for every scene and fix words that are too small, too long or cut off.
${END}`,
  },
  {
    name: 'explainer_with_voice',
    title: 'Explainer with a voice',
    description: 'A finished video from a topic or a script: AI voice, scenes in time with it, music and sounds',
    arguments: [PROJECT, { name: 'topic', description: 'What to explain, or your script', required: true }, { name: 'language', description: 'Language of the voice, e.g. Hindi, Hinglish, English', required: false }, { name: 'length', description: 'e.g. "45 seconds"', required: false }],
    text: (a) => `Make an explainer video in ${which(a)} about: ${a.topic}.${a.language ? ` The voice speaks ${a.language}.` : ''}
1. ${CREATE} Read get_guide "voice_video" too.
2. Write the script (${a.length || '40 to 60 seconds'}): a hook, the problem, the answer, a clear end. Only true facts. Show it to me with the voice you suggest and how many credits it uses, and wait for my yes.
3. add_voiceover, one line per scene. Build every scene on the times it gives back: drawings, graphics, maps, big words, each scene with its own layout, and something that moves all the time.
4. add_music under it, add_sfx on the changes of topic, transitions only where the topic changes.
5. Look at get_frames in the middle of every line.
${END}`,
  },
  {
    name: 'kinetic_text',
    title: 'Kinetic typography',
    description: 'A video made of moving words, on the beat or with a voice',
    arguments: [PROJECT, { name: 'words', description: 'The words, quote, lyrics of your own or message', required: true }, { name: 'style', description: 'e.g. "bold and fast", "calm and elegant"', required: false }],
    text: (a) => `Make a kinetic typography video in ${which(a)} with these words: ${a.words}.${a.style ? ` Style: ${a.style}.` : ''}
1. ${CREATE}
2. Split the words into short lines of one to five words. Start with add_music (its bars_at are your times) or, if I ask for a voice, add_voiceover.
3. One line per beat or bar. Change size, place and direction from line to line: huge single words, stacked lines, words that push the old ones out. set_text_animator for the entrances, style_words for the key word, set_keyframes for camera-like moves, simple shapes behind the words.
4. add_sfx on the strongest words. Every line must be long enough on screen to be read.
${END}`,
  },
  {
    name: 'product_launch',
    title: 'Product launch',
    description: 'A short, loud teaser: tension, reveal, what is new, when and where',
    arguments: [PROJECT, { name: 'product', description: 'What is new, or its web address', required: true }, { name: 'date', description: 'When it is out, and where', required: false }, { name: 'style', description: 'Brand colours, mood', required: false }],
    text: (a) => `Make a launch teaser of 15 to 25 seconds in ${which(a)} for: ${a.product}.${a.date ? ` Out: ${a.date}.` : ''}${a.style ? ` Style: ${a.style}.` : ''}
1. ${CREATE} If I gave a web address, read it first. Only true claims.
2. Tension (3 to 5 s): dark, a few short words or details of the product, a riser. Reveal: the product or its name, large, with a boom and light (glow, lightRays, a 3D turn). Then two or three things that are new, one each, fast. The end: name, date, address.
3. add_music that suits it, cuts on its bars, add_sfx for the riser, the reveal and the cuts.
4. Look at get_frames around the reveal and make that moment stronger once more.
${END}`,
  },
  {
    name: 'add_broll',
    title: 'Add b-roll',
    description: 'Find free pictures and clips on the internet and lay them over the speech',
    arguments: [PROJECT],
    text: (a) => `Add b-roll to ${which(a)}.
Read get_transcript and list the moments where a picture would help more than the speaker's face (3 to 8 moments, 2 to 4 seconds each). For each one search the web for a file that is free to use (public domain, Creative Commons or free stock), and add it with add_media: on_top, at the moment the words are said, with source_page, credit and license. Scale it to fill the frame, add a slow zoom, and keep the speaker's sound. Check each one with get_frame. Give me a list of the files with their source and licence, and the credits I have to show.
${END}`,
  },
  {
    name: 'travel_map_intro',
    title: 'Travel map intro',
    description: 'An animated map of a route, with place names',
    arguments: [PROJECT, { name: 'places', description: 'The places in order, e.g. "Mumbai, Dubai, Paris"', required: true }],
    text: (a) => `Make an animated travel map for the start of ${which(a)}: ${a.places}. Use add_map (kind route; list_catalog kind "maps" has the settings), 5 to 8 seconds, in colours that suit the footage. Add a short title, and a soft transition into the first shot. Look at get_frames along the way to check that every place name can be read.
${END}`,
  },
  {
    name: 'review_my_video',
    title: 'Review my video',
    description: 'An honest look at the whole video, with problems and ideas. Changes nothing.',
    arguments: [PROJECT],
    text: (a) => `Review ${which(a)} like an experienced editor. Change nothing. Use review_video, then get_transcript and get_frames where you want to look closer. Tell me: the mistakes to fix before I publish (with times), the three changes that would improve it most, and what already works. Short and in plain words. Then ask me which ones you should do.`,
  },
];

/** The skills of Admin -> AI skills, as jobs of the menu. The ones from libraries would make it too long: find_tools and get_guide give them. */
const fromSkill = (s) => ({
  name: `skill_${s.id.replace(/-/g, '_')}`, title: s.name, description: s.about, arguments: [PROJECT, { name: 'details', description: 'What it is about: names, prices, dates, wishes', required: false }],
  text: (a) => `${s.name} in ${which(a)}.${a.details ? ` Details: ${a.details}` : ''}
How to do it well:
${s.text}${s.recipe ? `
Ready-made: one call of use_skill with skill "${s.id}" makes it. fill: ${blanksOf(s.recipe).join('; ')}. Fill in only what I gave you; ask me for what is needed and missing.` : ''}
${END}`,
});
const all = async () => [...PROMPTS, ...(await skillsFor('apps')).filter((s) => s.type === 'skill' && !s.library).map(fromSkill)];
export const promptList = async () => (await all()).map(({ text, ...p }) => p);

export async function getPrompt(name, args) {
  const p = (await all()).find((x) => x.name === name);
  if (!p) throw badRequest(`Unknown prompt "${String(name).slice(0, 60)}"`);
  const given = {};
  for (const arg of p.arguments) {
    const v = typeof args?.[arg.name] === 'string' ? args[arg.name].replace(/\s+/g, ' ').trim().slice(0, 300) : '';
    if (v) given[arg.name] = v;
    else if (arg.required) throw badRequest(`"${arg.name}" is needed: ${arg.description}`);
  }
  return { description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text(given) } }] };
}
