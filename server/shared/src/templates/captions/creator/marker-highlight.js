import { defineTemplate } from '../../define.js';
import { softShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-marker',
  name: 'Marker Highlight',
  category: 'creator',
  tags: ['Box', 'Caps', 'Tight'],
  description: 'Tight heavy caps with a yellow highlighter on the spoken word',
  mood: ['#0f172a', '#1e40af'],
  style: {
    fontFamily: 'Inter Tight ExtraBold',
    fontSize: 64,
    uppercase: true,
    letterSpacing: -0.5,
    textColor: '#FFFFFF',
    highlightColor: '#FDE047',
    highlightMode: 'box',
    animation: 'wobble',
    ...softShadow,
    ...layout({ words: 4, lines: 2, chars: 20, y: 74 }),
  },
});
