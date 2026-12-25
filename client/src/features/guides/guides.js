// Help guides shown at /guides. Plain data so the list page and each article share it.
// Blocks: { p }, { h }, { steps: [] }, { list: [] }, { tip }, { table: { head, rows } }
// Keep these in step with the app: engines (shared/engines.js), editor shortcuts
// (studio/shortcuts.js) and export formats (captions/editor/subtitleFormats.js).

export const GUIDE_CATEGORIES = ['Getting started', 'Editing', 'Exporting', 'Account & billing'];

export const GUIDES = [
  {
    slug: 'caption-your-first-video',
    category: 'Getting started',
    icon: 'rocket',
    title: 'Caption your first video',
    summary: 'From sign-up to a finished, captioned Reel in a few minutes.',
    minutes: 3,
    body: [
      { p: 'This walks through the whole flow once. Every step after this is just tweaking the look.' },
      {
        steps: [
          'Create a free account. You get 50 free credits straight away, with no card needed.',
          'In Projects, click New Project and choose your video. 9:16, 1:1 and 16:9 all work.',
          'Pick the spoken language (or leave Auto-detect) and a speech engine. Framity Studio is the recommended default.',
          'Wait while Framity transcribes. You can leave the page; the project keeps processing and shows its progress on the card.',
          'Open the project. Pick a template from the Templates tab and play the video to see it.',
          'Fix any word in the transcript by clicking it, then click Export.',
        ],
      },
      { tip: 'Minutes are only used when a video is transcribed. Restyling and exporting again are free.' },
    ],
  },
  {
    slug: 'choose-a-speech-engine',
    category: 'Getting started',
    icon: 'audio',
    title: 'Studio or Nova: which engine to pick',
    summary: 'The two speech engines and when each one does better.',
    minutes: 2,
    body: [
      { p: 'You choose the engine when you upload a video. Both create word-level timing, so every caption animation works with either.' },
      {
        table: {
          head: ['', 'Framity Studio', 'Framity Nova'],
          rows: [
            ['Best for', 'Hindi, Hinglish, talking heads', 'Music, songs, fast speech, noisy audio'],
            ['Strength', 'Precise word timing', 'Next-gen recognition'],
            ['Languages', 'Full list, incl. Indian languages', 'Hindi, English and major world languages'],
          ],
        },
      },
      { tip: 'Not sure? Start with Studio. If a song or a noisy clip comes out wrong, duplicate the project and try Nova.' },
    ],
  },
  {
    slug: 'hindi-and-hinglish-captions',
    category: 'Getting started',
    icon: 'languages',
    title: 'Hindi, Hinglish and translation',
    summary: 'Devanagari or Roman letters, and switching languages after the fact.',
    minutes: 3,
    body: [
      { p: 'Hindi audio can be written two ways. Pick the one your audience reads best.' },
      {
        list: [
          'Hindi (Devanagari): captions in हिन्दी script, drawn with bundled Indic fonts.',
          'Hinglish: the same words in Roman letters, the way most people type Hindi on their phones.',
          'English: a translation of what was said.',
        ],
      },
      { h: 'Translate finished captions' },
      {
        p: 'Already transcribed? Translate the captions to English, Hindi or Hinglish from the editor. The word timing is kept, so the animation still lands on the beat.',
      },
      { tip: 'You can also choose English translation at upload, and the captions arrive already translated.' },
    ],
  },
  {
    slug: 'edit-the-transcript',
    category: 'Editing',
    icon: 'edit',
    title: 'Edit the transcript word by word',
    summary: 'Fix spellings, split and merge words, and the keyboard shortcuts.',
    minutes: 3,
    body: [
      { p: 'Open Captions in the editor’s left toolbar: the transcript lists every word with its timing. Click a word to jump the video to that moment.' },
      {
        list: [
          'Fix a spelling by editing the word. Its timing stays the same.',
          'Split a word that was heard as one, merge two that belong together, or delete filler words.',
          'Undo and redo keep a full history, so experimenting is safe.',
        ],
      },
      { h: 'Keyboard shortcuts' },
      {
        table: {
          head: ['Action', 'Keys'],
          rows: [
            ['Play / pause', 'Space (or K)'],
            ['Back 2 s / play', 'J / L'],
            ['Previous / next frame', '← / →'],
            ['Back / forward 1 second', 'Shift + ← / →'],
            ['Jump to start / end', 'Home / End'],
            ['Split clip at playhead', 'S'],
            ['Full screen', 'F'],
            ['Undo / redo', 'Ctrl (⌘) + Z / Ctrl (⌘) + Shift + Z'],
            ['All shortcuts', '?'],
          ],
        },
      },
      { tip: 'Shortcuts pause while you are typing in a field, so editing a word never moves the video.' },
    ],
  },
  {
    slug: 'style-your-captions',
    category: 'Editing',
    icon: 'palette',
    title: 'Style your captions',
    summary: 'Templates, fine-tuning the look, and how words are grouped into lines.',
    minutes: 4,
    body: [
      { p: 'Click the captions on the video (or Style in the Captions panel): the inspector on the right has three tabs. Drag the captions on the video to move them.' },
      {
        list: [
          'Templates: ready-made looks for creators, lyric videos and Hindi content. One click applies the font, colours, animation and layout.',
          'Style: change the font, size, colours, outline, shadow, highlight colour, position and animation.',
          'Grouping: decide how many words and lines show at once, from one punchy word at a time to full sentences.',
        ],
      },
      { h: 'Save your own look' },
      { p: 'On plans that include custom presets, save a style you like and reuse it on every new project.' },
      { tip: 'The preview uses the same fonts and effects as the export, so what you see is what you get.' },
    ],
  },
  {
    slug: 'export-your-video',
    category: 'Exporting',
    icon: 'download',
    title: 'Export video and caption files',
    summary: 'Burned-in MP4, transparent overlays, and every subtitle format.',
    minutes: 3,
    body: [
      { p: 'Click Export in the editor. The video is made in your browser, with every edit, effect and caption exactly as in the preview.' },
      { h: 'Video' },
      {
        list: [
          'Burned-in MP4: the captions drawn into your video, ready to post.',
          'Transparent WebM: only the captions, on a see-through background, to lay over your edit in Premiere Pro, Final Cut, DaVinci Resolve or CapCut.',
          'Green screen: the captions on solid green, for editors that prefer chroma key.',
        ],
      },
      { p: 'The highest export resolution and whether transparent and green-screen exports are included depend on your plan. The Pricing page lists what each plan gets.' },
      { h: 'Captions only' },
      {
        p: 'In the Captions panel, the download button gives you just the text and timing: SRT, WebVTT, ASS, LRC and enhanced LRC for lyrics, YouTube SBV, TTML / DFXP, plain text, CSV or JSON with exact word timestamps.',
      },
      { tip: 'Free plan exports carry a small watermark. Any paid plan removes it.' },
    ],
  },
  {
    slug: 'minutes-plans-and-invoices',
    category: 'Account & billing',
    icon: 'receipt',
    title: 'Credits, plans and GST invoices',
    summary: 'How credits are counted, upgrading, and downloading invoice PDFs.',
    minutes: 3,
    body: [
      {
        list: [
          'Captions take 10 credits for each minute of video, an AI voice 1 credit for every 200 characters, a photo cutout 3. Changes by the Assistant are counted by how much work they are. Editing by hand, translating and exporting are free.',
          'Your credits left are always in the top bar. The Usage page shows a daily chart and every charge.',
          'Paid plans reset on the 1st of each month. Unused credits do not carry over, but credits you buy extra never expire.',
        ],
      },
      { h: 'Upgrade or renew' },
      {
        steps: [
          'Open Plan & Billing and add your billing details. Your state decides the GST on the invoice; add a GSTIN to claim input tax credit.',
          'Choose monthly or yearly (yearly gets two months free) and pay with UPI, card, netbanking or a wallet.',
          'Your plan switches on as soon as the payment is confirmed.',
        ],
      },
      { h: 'Invoices' },
      { p: 'Every payment creates a GST tax invoice. Open Invoices to view it or download it as a PDF.' },
      { tip: 'Renewing the same plan early adds a full period on top of your current one, so no paid days are lost.' },
    ],
  },
];

export const findGuide = (slug) => GUIDES.find((g) => g.slug === slug);
