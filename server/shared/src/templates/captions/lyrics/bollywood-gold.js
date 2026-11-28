import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-bollywood-gold',
  name: 'Bollywood Gold',
  category: 'lyrics',
  tags: ['Karaoke', 'Glow', 'Hindi'],
  description: 'Golden karaoke fill for Hindi songs, with a warm glow',
  sample: 'तुम ही हो, अब तुम ही हो',
  mood: ['#451a03', '#b45309'],
  style: {
    fontFamily: 'Anek Devanagari ExtraBold',
    fontSize: 76,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#A8A29E',
    highlightColor: '#FDE68A',
    highlightMode: 'karaoke',
    animation: 'none',
    ...glow('#F59E0B', 16),
    ...layout({ words: 3, lines: 2, chars: 20, y: 66 }),
  },
});
