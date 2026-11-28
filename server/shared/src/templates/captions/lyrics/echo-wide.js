import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-echo-wide',
  name: 'Echo Wide',
  category: 'lyrics',
  tags: ['Karaoke', 'Caps', 'Minimal'],
  description: 'Widely spaced caps that light up white as they are sung',
  mood: ['#0f172a', '#1e293b'],
  style: {
    fontFamily: 'Josefin Sans',
    fontSize: 54,
    uppercase: true,
    letterSpacing: 10,
    textColor: '#64748B',
    highlightColor: '#FFFFFF',
    highlightMode: 'karaoke',
    animation: 'none',
    ...glow('#FFFFFF', 6),
    ...layout({ words: 4, lines: 2, chars: 20, y: 50 }),
  },
});
