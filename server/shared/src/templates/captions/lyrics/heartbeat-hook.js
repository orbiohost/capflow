import { defineTemplate } from '../../define.js';
import { hardShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-heartbeat-hook',
  name: 'Heartbeat Hook',
  category: 'lyrics',
  tags: ['Serif', 'Bold', 'Romantic'],
  description: 'Fat blush serif that thumps like a heartbeat on the hook',
  sample: 'you are the one i want',
  mood: ['#4c0519', '#be123c'],
  style: {
    fontFamily: 'Abril Fatface',
    fontSize: 80,
    uppercase: false,
    letterSpacing: 0.5,
    textColor: '#FFF1F2',
    highlightColor: '#FB7185',
    highlightMode: 'word-swap',
    animation: 'heartbeat',
    ...hardShadow('#881337', 0, 6),
    ...layout({ words: 3, lines: 2, chars: 18, y: 60 }),
  },
});
