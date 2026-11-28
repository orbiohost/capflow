import { defineTemplate } from '../../define.js';
import { hardShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-mega-hook',
  name: 'Mega Hook',
  category: 'creator',
  tags: ['Big', 'Caps', 'Hook'],
  description: 'Two giant condensed words at a time, zooming in lime',
  mood: ['#052e16', '#166534'],
  style: {
    fontFamily: 'Saira Condensed ExtraBold',
    fontSize: 128,
    uppercase: true,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#A3E635',
    highlightMode: 'word-swap',
    animation: 'zoom-in',
    ...hardShadow('#000000', 0, 8),
    ...layout({ words: 2, lines: 1, chars: 14, y: 55 }),
  },
});
