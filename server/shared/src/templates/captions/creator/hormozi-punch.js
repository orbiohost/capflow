import { defineTemplate } from '../../define.js';
import { hardShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'hormozi',
  name: 'Hormozi Punch',
  category: 'creator',
  tags: ['Outline', 'Caps', 'Bold'],
  description: 'Thick black outline, yellow spoken word, pops on every beat',
  mood: ['#0a0a0a', '#404040'],
  isDefault: true,
  style: {
    fontFamily: 'Montserrat',
    fontSize: 70,
    uppercase: true,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#FFE600',
    highlightMode: 'word-swap',
    animation: 'pop',
    ...outline('#000000', 5),
    ...hardShadow('#000000', 0, 6),
    ...layout({ words: 3, lines: 2, chars: 18, y: 70 }),
  },
});
