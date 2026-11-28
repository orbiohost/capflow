import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-midnight-karaoke',
  name: 'Midnight Karaoke',
  category: 'lyrics',
  tags: ['Karaoke', 'Glow', 'Caps'],
  description: 'Slate caps that fill hot pink as they are sung, with a club-light glow',
  mood: ['#0f0a1e', '#581c87'],
  style: {
    fontFamily: 'Montserrat',
    fontSize: 60,
    uppercase: true,
    letterSpacing: 2,
    textColor: '#475569',
    highlightColor: '#F472B6',
    highlightMode: 'karaoke',
    animation: 'none',
    ...glow('#EC4899', 10),
    ...layout({ words: 4, lines: 2, chars: 22, y: 70 }),
  },
});
