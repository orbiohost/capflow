import { defineTemplate } from '../../define.js';
import { noShadow, lineBox, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-cinema',
  name: 'Cinema Subtitle',
  category: 'lyrics',
  tags: ['Clean', 'Box', 'Landscape'],
  description: 'Film-style sentence subtitles on a soft strip, great for 16:9',
  mood: ['#09090b', '#3f3f46'],
  style: {
    fontFamily: 'Inter',
    fontSize: 44,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#FFFFFF',
    highlightMode: 'none',
    animation: 'fade-in',
    ...noShadow,
    ...lineBox('#000000', 0.55),
    ...layout({ words: 8, lines: 2, chars: 40, y: 86 }),
  },
});
