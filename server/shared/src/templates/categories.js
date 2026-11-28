// Gallery tabs, in the order they show up. `sample` is the phrase a template plays in its
// preview card unless the template brings its own.
export const TEMPLATE_CATEGORIES = [
  {
    id: 'lyrics',
    name: 'Song Lyrics',
    emoji: '🎵',
    description: 'Karaoke fills, script love songs, neon hooks and big one-word drops for music videos.',
    sample: 'we were dancing in the moonlight',
  },
  {
    id: 'creator',
    name: 'Creator',
    emoji: '🔥',
    description: 'Punchy talking-head styles: outlines, stickers, stamps, boxes and giant hooks.',
    sample: 'this changed everything for me',
  },
  {
    id: 'hindi',
    name: 'Hindi & Hinglish',
    emoji: '🇮🇳',
    description: 'Devanagari-ready fonts that join matras correctly, for Hindi and Hinglish videos.',
    sample: 'दिल की बात सुनो',
  },
];

export const findCategory = (id) => TEMPLATE_CATEGORIES.find((c) => c.id === id) ?? null;
