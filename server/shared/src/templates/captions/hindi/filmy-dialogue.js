import { defineTemplate } from '../../define.js';
import { hardShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'hi-filmy-dialogue',
  name: 'Filmy Dialogue',
  category: 'hindi',
  tags: ['Outline', 'Bold', 'Filmy'],
  description: 'Heavy Devanagari stamped in with a rose spoken word, for dialogue edits',
  sample: 'पिक्चर अभी बाकी है दोस्त',
  mood: ['#18181b', '#9f1239'],
  style: {
    fontFamily: 'Anek Devanagari ExtraBold',
    fontSize: 74,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#FB7185',
    highlightMode: 'word-swap',
    animation: 'stamp',
    ...outline('#000000', 5),
    ...hardShadow('#000000', 0, 6),
    ...layout({ words: 3, lines: 2, chars: 18, y: 66 }),
  },
});
