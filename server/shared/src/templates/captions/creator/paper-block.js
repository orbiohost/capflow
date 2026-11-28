import { defineTemplate } from '../../define.js';
import { noShadow, lineBox, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-paper-block',
  name: 'Paper Block',
  category: 'creator',
  tags: ['Box', 'Inverted', 'Caps'],
  description: 'Black block letters on solid white strips, red spoken word',
  mood: ['#334155', '#64748b'],
  style: {
    fontFamily: 'Archivo Black',
    fontSize: 58,
    uppercase: true,
    letterSpacing: 0,
    textColor: '#111111',
    highlightColor: '#E11D48',
    highlightMode: 'word-swap',
    animation: 'popup',
    ...noShadow,
    ...lineBox('#FFFFFF', 1),
    ...layout({ words: 4, lines: 2, chars: 20, y: 78 }),
  },
});
