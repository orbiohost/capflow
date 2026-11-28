import { defineTemplate } from '../../define.js';
import { hardShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-sunset-ballad',
  name: 'Sunset Ballad',
  category: 'lyrics',
  tags: ['Serif', 'Bold'],
  description: 'Fat editorial serif in cream with a burnt-orange drop',
  mood: ['#431407', '#c2410c'],
  style: {
    fontFamily: 'Abril Fatface',
    fontSize: 84,
    uppercase: false,
    letterSpacing: 0.5,
    textColor: '#FFF7ED',
    highlightColor: '#FDE047',
    highlightMode: 'word-swap',
    animation: 'slide-up-fade',
    ...hardShadow('#9A3412', 0, 6),
    ...layout({ words: 3, lines: 2, chars: 20, y: 62 }),
  },
});
