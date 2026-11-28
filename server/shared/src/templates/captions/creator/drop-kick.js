import { defineTemplate } from '../../define.js';
import { softShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-drop-kick',
  name: 'Drop Kick',
  category: 'creator',
  tags: ['Box', 'Caps', 'Hype'],
  description: 'Tall condensed caps that drop in, an orange box on the spoken word',
  mood: ['#0c0a09', '#9a3412'],
  style: {
    fontFamily: 'Anton',
    fontSize: 88,
    uppercase: true,
    letterSpacing: 1,
    textColor: '#FFFFFF',
    highlightColor: '#F97316',
    highlightMode: 'box',
    animation: 'drop-in',
    ...softShadow,
    ...layout({ words: 3, lines: 1, chars: 16, y: 64 }),
  },
});
