/* AI skills (Admin -> AI skills): what the page and the server both need to know. The skills
 * themselves are on the server (api/src/lib/ai/skills). */

export const SKILL_CATEGORIES = [['social', 'Social'], ['shops', 'Shops'], ['business', 'Business'], ['craft', 'Craft'], ['directions', 'Styles'], ['jobs', 'Steps for connected apps'], ['guides', 'Guides for connected apps']];
/** Where a skill can work, and the text it needs for that. */
export const SKILL_PLACES = [
  ['high', 'Lune High', 'text', 'The Assistant with the real tools'],
  ['lite', 'Lune Lite', 'lite', 'The Assistant with its few simple tools'],
  ['editor', 'AI Editor', 'plan', 'Planning a video from the user\'s files'],
  ['apps', 'Connected apps', 'text', 'Claude, ChatGPT and others'],
];
/** Tokens a text may have. It goes along with every request that uses the skill. */
export const SKILL_LIMITS = { text: 600, lite: 300, plan: 300 };
export const GUIDE_LIMIT = 1000; // guides are only read when an app asks for them
export const BLANK_TYPES = [['text', 'Text'], ['number', 'Number'], ['color', 'Colour'], ['list', 'List of texts'], ['media', 'Files of the project']];

/** About how many tokens a text is: 4 Latin letters each, far fewer of other scripts. */
export function skillTokens(text) {
  let latin = 0, other = 0;
  for (const c of String(text || '')) if (c.codePointAt(0) < 0x250) latin++; else other++;
  return Math.ceil(latin / 4 + other / 1.6);
}
