/* A clip's ready-made animations (moves.js) written out as ordinary keyframes, to change by hand. */
import { animatedState, scaleSplit } from './model.js';
import { bakeMoves, plainSlots } from './moves.js';

/** Change a clip (a draft): what keyframes can do becomes keyframes; blurs, wipes and 3D stay. Gives the slots that changed. */
export function movesToKeyframes(clip, opts = {}) {
  const slots = plainSlots(clip);
  if (!slots.length) return [];
  const bare = { ...clip };
  delete bare.moves;
  const lists = bakeMoves(clip, slots, (t) => animatedState(bare, t).transform, opts);
  const same = lists.scale && !scaleSplit(clip) && lists.scale.length === lists.scaleY.length && lists.scale.every((f, i) => Math.abs(f.v - lists.scaleY[i].v) < 1e-4);
  if (same) delete lists.scaleY;
  clip.keyframes = { ...clip.keyframes, ...lists };
  if (lists.scaleY) clip.transform = { ...clip.transform, scaleY: clip.transform.scaleY ?? clip.transform.scale };
  clip.moves = Object.fromEntries(Object.entries(clip.moves).filter(([slot]) => !slots.includes(slot)));
  if (!Object.keys(clip.moves).length) delete clip.moves;
  return slots;
}
