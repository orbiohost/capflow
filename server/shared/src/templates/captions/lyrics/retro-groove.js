import { defineTemplate } from '../../define.js';
import { hardShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-retro-groove',
  name: 'Retro Groove',
  category: 'lyrics',
  tags: ['Script', 'Outline', 'Retro'],
  description: '70s brush script in orange with a chunky brown shadow',
  mood: ['#431407', '#c2410c'],
  style: {
    fontFamily: 'Pacifico',
    fontSize: 78,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FDBA74',
    highlightColor: '#FFF7ED',
    highlightMode: 'word-swap',
    animation: 'bounce',
    ...outline('#7C2D12', 4),
    ...hardShadow('#431407', 5, 5),
    ...layout({ words: 3, lines: 2, chars: 20, y: 66 }),
  },
});
