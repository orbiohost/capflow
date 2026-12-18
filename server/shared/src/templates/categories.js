// Gallery tabs, in the order they show up. `sample` is the phrase a template plays in its
// preview card unless the template brings its own.
export const TEMPLATE_CATEGORIES = [
  {
    id: 'lyrics',
    name: 'Song Lyrics',
    emoji: '🎵',
    description: 'Scrolling lyrics, glowing karaoke, neon tubes and poster drops for music videos.',
    sample: 'we were dancing in the moonlight',
  },
  {
    id: 'creator',
    name: 'Creator',
    emoji: '🔥',
    description: 'Font pairings, soft focus, stickers, posters and big one-word hooks for talking videos.',
    sample: 'this changed everything for me',
  },
  {
    id: 'hindi',
    name: 'Hindi & Hinglish',
    emoji: '🇮🇳',
    description: 'Devanagari-ready fonts that join matras correctly, for Hindi and Hinglish videos.',
    sample: 'दिल की बात सुनो',
  },
  {
    id: 'classic',
    name: 'Classic',
    emoji: '📼',
    description: 'The original lyric and creator styles: outlines, glows, boxes and karaoke fills.',
    sample: 'this changed everything for me',
  },
];

export const findCategory = (id) => TEMPLATE_CATEGORIES.find((c) => c.id === id) ?? null;
