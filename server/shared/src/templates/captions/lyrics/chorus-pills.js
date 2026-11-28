import { defineTemplate } from '../../define.js';
import { softShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-chorus-pills',
  name: 'Chorus Pills',
  category: 'lyrics',
  tags: ['Box', 'Lowercase', 'Pop'],
  description: 'Lowercase chorus with a violet pill hopping word to word',
  mood: ['#2e1065', '#6d28d9'],
  style: {
    fontFamily: 'Figtree',
    fontSize: 62,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#A78BFA',
    highlightMode: 'box',
    animation: 'popup',
    ...softShadow,
    ...layout({ words: 4, lines: 2, chars: 24, y: 74 }),
  },
});
