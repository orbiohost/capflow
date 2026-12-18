/*
 * "Convert to text layers": asks how to split the captions, then converts them
 * (actions.convertCaptionsToText). Used by the Captions panel, the caption lane's menu, the
 * canvas menu on the caption layer, the command palette and the Graphics menu.
 */
import { convertCaptionsToText } from '../actions';
import { askChoice } from './ui';

export async function askConvertCaptions() {
  const split = await askChoice({
    title: 'Convert captions to text layers',
    message: 'Each piece becomes a normal text layer you can edit, move, keyframe and add effects to. The highlighted spoken word keeps working. The auto captions are hidden, not deleted (Ctrl+Z undoes it all).',
    options: [
      { value: 'caption', label: 'One layer per caption', description: 'Every caption on screen becomes one text layer', primary: true },
      { value: 'line', label: 'One layer per line', description: 'Two-line captions become two layers, stacked as before' },
      { value: 'word', label: 'One layer per word', description: 'For word-by-word kinetic edits: each word shows while it is spoken' },
    ],
  });
  if (split) return convertCaptionsToText(split);
  return null;
}
