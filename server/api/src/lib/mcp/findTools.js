// The tools about the tools: find_tools, get_guide, and use_tool for the short list of tools.
import { badRequest } from '../errors.js';
import { ABOUT } from './about.js';
import { didYouMean } from './closest.js';
import { searchTools } from './finder.js';
import { GUIDE_TOPICS, STYLES, guide } from './guides.js';
import { obj, oneOf, str } from './helpers.js';
import { jobSteps, styleParts } from '../ai/skills/own.js';
import { changedTexts, skillsForRequest, skillsFor } from '../ai/skills/store.js';
import { blanksOf } from './skillTools.js';

/** The skill for a whole job: steps with their tools, or how it is done well. */
const jobOf = (s) => {
  const steps = s.type === 'job' ? jobSteps(s.text) : null;
  return { job: s.name, ...(steps ? { in_order: steps } : { how: s.text }), ...(s.recipe ? { ready_made: `One call of use_skill makes it: skill "${s.id}", fill: ${blanksOf(s.recipe).join('; ')}` } : {}) };
};

/** What use_skill has: the ones with ready-made steps, and the ones that say how it is done well. */
async function skillList() {
  const all = (await skillsFor('apps')).filter((s) => s.type === 'skill'), line = (s) => ({ skill: s.id, about: s.about });
  return { ready_made: all.filter((s) => s.recipe).map(line), more_skills: { how: 'use_skill with the id and without fill gives the instructions', list: all.filter((s) => !s.recipe).map(line) } };
}

export const findTools = (allTools) => {
  const listed = () => allTools().filter((t) => t.name !== 'use_tool' && t.name !== 'find_tools');
  return [
    {
      name: 'find_tools',
      title: 'Find the right tool',
      description: 'Say in plain words what should happen on screen or in the sound ("make the logo pop on the beat", "text behind the person", "avatar speaks Hindi") and get the tools for it, best first, with what they need and an example call. Use it whenever you are not sure, before you build something from pieces or say that it can\'t be done. For a whole job it also gives the steps in order.',
      scope: 'read',
      inputSchema: obj({ goal: { type: 'string', description: 'What you want to do, in a few words' } }, ['goal']),
      annotations: { readOnlyHint: true },
      run: async (_u, a) => {
        const goal = str(a.goal, 'goal', 500);
        const found = searchTools(listed(), goal);
        const [job, also] = await skillsForRequest(goal, 'apps', 2);
        return {
          ...(job ? { steps: jobOf(job) } : {}),
          ...(also?.type === 'skill' ? { also_fits: { skill: also.id, about: also.about, how: 'use_skill with this id and without fill says how it is done well' } } : {}),
          tools: found.map(({ tool }) => ({
            tool: tool.name, for: ABOUT[tool.name]?.for, does: firstPart(tool.plain ?? tool.description), needs: tool.inputSchema.required || [],
            ...(ABOUT[tool.name]?.not ? { use_instead: ABOUT[tool.name].not } : {}), ...(ABOUT[tool.name]?.eg ? { example: ABOUT[tool.name].eg } : {}),
          })),
          ...(found.length ? {} : { note: 'Nothing matches these words. Try others (what it looks like, or the After Effects name), or build it: add_shape and set_keyframes, set_custom_shader, generate_sound or run_script can make almost anything.' }),
          guides: 'get_guide has more on how to do it well',
        };
      },
    },
    {
      name: 'get_guide',
      title: 'How to do it well',
      description: `Short, practical guides for this editor: ${GUIDE_TOPICS.join(', ')}. Read "creative" and "style" before you make a video or design from nothing: style has ${STYLES.length} creative directions, each with fonts, colours, movement, transitions, sounds and the tools to use. Without a topic: the list.`,
      scope: 'read',
      inputSchema: obj({ topic: { type: 'string', enum: GUIDE_TOPICS }, style: { type: 'string', enum: STYLES.map((s) => s.id), description: 'With topic "style": only this direction' } }),
      annotations: { readOnlyHint: true },
      run: async (_u, a) => {
        const topic = a.topic === undefined ? undefined : oneOf(a.topic, GUIDE_TOPICS, 'topic'), style = a.style === undefined ? undefined : oneOf(a.style, STYLES.map((s) => s.id), 'style');
        const changed = new Map([...(await changedTexts())].map(([id, c]) => [id, c && { ...c, parts: styleParts(c.text) }]));
        return { ...guide(topic, style, changed), ...(topic ? {} : await skillList()) };
      },
    },
    {
      name: 'use_tool',
      title: 'Use any other tool',
      description: 'Runs a tool of Framity Studio that is not in your list. find_tools gives the name, what it needs and an example. The same permissions apply as for a direct call.',
      scope: 'read', // the tool it runs is checked for its own rights (routes/mcp.js)
      inputSchema: obj({ tool: { type: 'string', description: 'Name from find_tools' }, args: { type: 'object', description: 'Its arguments, with project_id' } }, ['tool', 'args']),
      annotations: { readOnlyHint: false },
      run: async (_u, a) => { throw badRequest(`Unknown tool "${String(a.tool).slice(0, 60)}".${didYouMean(a.tool, listed().map((t) => t.name))}`); },
    },
  ];
};

function firstPart(text) {
  const flat = String(text).split('\n')[0];
  if (flat.length <= 260) return flat;
  const cut = flat.slice(0, 260), end = cut.lastIndexOf('. ');
  return end > 80 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

/** For apps that take few tools: the everyday ones; use_tool reaches the others. */
export const SHORT_LIST = [
  'find_tools', 'get_guide', 'use_tool', 'list_projects', 'get_project', 'get_editor_state', 'list_catalog', 'create_project', 'get_frames', 'batch_edit', 'add_text', 'add_shape', 'add_motion', 'add_scene',
  'add_media', 'add_media_clip', 'add_voiceover', 'add_music', 'add_sfx', 'update_clip', 'animate_clips', 'set_keyframes', 'set_transition', 'delete_clips', 'make_captions', 'get_transcript', 'review_video',
];
/** Apps that load tools only when needed keep these at hand from the start. */
export const ALWAYS = ['find_tools', 'get_guide', 'list_projects', 'get_project', 'list_catalog', 'get_frames', 'batch_edit', 'add_text', 'add_scene', 'add_voiceover', 'update_clip', 'review_video'];
