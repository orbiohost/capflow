// Landing pages at /caption-generator/<slug>, one per thing people search for
// ("hindi caption generator", "captions for reels", "tiktok subtitles"...). Plain data, rendered by
// app/caption-generator/[slug]/page.jsx and listed in the sitemap and footer.
// Every claim here must be true of the product: keep it in step with faqs.js and guides.js.

export const USE_CASES = [
  {
    slug: 'hindi',
    nav: 'Hindi captions',
    title: 'Hindi Caption Generator: AI Subtitles in Devanagari',
    h1: 'Hindi captions, in real Devanagari',
    description:
      'Free AI Hindi caption generator for Reels and Shorts. Transcribe Hindi audio into Devanagari subtitles with correct matras, word-by-word animation and one-click Hindi to English translation.',
    keywords: ['Hindi caption generator', 'Hindi subtitle generator', 'Hindi subtitles for Reels', 'Devanagari captions', 'Hindi to English subtitles', 'auto Hindi captions'],
    intro:
      'Upload a Hindi video and Framity writes every word in Devanagari, timed to the speech. Fonts are chosen to join matras and conjuncts correctly, so captions look right on Reels and Shorts.',
    points: [
      ['Native Devanagari', 'Hindi speech is transcribed in Devanagari script, not broken transliteration.'],
      ['Translate in one click', 'Switch captions between Hindi, English and Hinglish and keep the word timing.'],
      ['Fonts that render Hindi properly', 'Devanagari-ready caption templates built for Hindi and Hinglish creators.'],
      ['More Indian languages', 'Bengali, Marathi, Tamil, Telugu, Gujarati, Kannada, Malayalam, Punjabi and Urdu too.'],
    ],
    faqs: [
      { q: 'Can Framity generate Hindi subtitles automatically?', a: 'Yes. Pick Hindi (or Auto-detect) when you upload, and Framity transcribes the audio into timed Devanagari captions you can edit word by word.' },
      { q: 'Can I convert Hindi captions to English?', a: 'Yes. Translate finished captions between Hindi, English and Hinglish in one click, with the original word timing kept.' },
    ],
  },
  {
    slug: 'hinglish',
    nav: 'Hinglish captions',
    title: 'Hinglish Caption Generator: Roman Hindi Subtitles for Reels',
    h1: 'Hinglish captions the way you actually type',
    description:
      'Generate Hinglish (Roman Hindi) captions for Instagram Reels and YouTube Shorts. AI transcription in phonetic Roman letters, animated word-by-word, with Hindi and English translation.',
    keywords: ['Hinglish captions', 'Hinglish subtitles', 'Roman Hindi subtitles', 'Hinglish caption generator', 'Hindi in English letters captions'],
    intro:
      'Most Indian audiences read Hindi in Roman letters on social media. Choose Hinglish and Framity writes the speech phonetically in English letters, timed word by word.',
    points: [
      ['Phonetic Roman letters', 'Hindi speech written the way people text it, easy to read for every viewer.'],
      ['Mixed-language friendly', 'Hindi and English in the same sentence, as creators really speak.'],
      ['Switch scripts anytime', 'Turn Hinglish into Devanagari Hindi or English with the timing kept.'],
      ['Ready to post', 'Pick a template, adjust fonts and animation, export a 9:16 MP4.'],
    ],
    faqs: [
      { q: 'What is a Hinglish caption?', a: 'Hindi speech written in English (Roman) letters, for example "kya baat hai". Framity can transcribe Hindi audio straight into Hinglish.' },
      { q: 'Can I switch from Hinglish to Devanagari later?', a: 'Yes. Translate between Hinglish, Hindi and English in one click; the word timing stays the same.' },
    ],
  },
  {
    slug: 'instagram-reels',
    nav: 'Reels captions',
    title: 'Instagram Reels Caption Generator: Animated Subtitles',
    h1: 'Animated captions for Instagram Reels',
    description:
      'Add viral word-by-word animated captions to Instagram Reels with AI. 9:16 templates, karaoke highlights, Hindi and English, burned into an MP4 ready to post.',
    keywords: ['captions for Instagram Reels', 'Reels caption generator', 'Reels subtitles', 'animated captions Reels', 'auto captions Instagram'],
    intro:
      'Reels are watched on mute. Framity turns your speech into bold, animated captions that keep people watching, and exports a vertical MP4 you can post straight away.',
    points: [
      ['Made for 9:16', 'Templates are designed for vertical short-form video.'],
      ['Hooks that pop', 'Big one-word hooks, karaoke fills, bounces and highlights, word by word.'],
      ['Edit fast', 'Click any word to fix it, split, merge or delete, with undo.'],
      ['Post-ready export', 'Burned-in MP4 up to your plan’s resolution, or caption files for other editors.'],
    ],
    faqs: [
      { q: 'How do I add animated captions to a Reel?', a: 'Upload the video, let Framity transcribe it, pick a template and export. The captions are burned into the MP4 you upload to Instagram.' },
      { q: 'Does it work for 1:1 and 16:9 too?', a: 'Yes. Framity is tuned for 9:16 but handles square and widescreen videos as well.' },
    ],
  },
  {
    slug: 'youtube-shorts',
    nav: 'Shorts captions',
    title: 'YouTube Shorts Caption Generator: Auto Subtitles with AI',
    h1: 'Captions for YouTube Shorts that hold attention',
    description:
      'AI auto subtitles for YouTube Shorts: animated word-by-word captions, SRT and YouTube SBV export, Hindi, Hinglish and English. Free to start.',
    keywords: ['YouTube Shorts captions', 'Shorts subtitle generator', 'auto captions YouTube Shorts', 'YouTube SBV', 'SRT for YouTube'],
    intro:
      'Burn styled captions into your Short, or export SRT and YouTube SBV files to upload as closed captions. Both come from the same word-timed transcript.',
    points: [
      ['Burned-in or closed captions', 'Styled MP4 for the feed, or SRT / SBV / WebVTT files for YouTube’s caption track.'],
      ['Word-level timing', 'Every word is timed, so highlights land exactly on the beat.'],
      ['Long clips too', 'Caption long videos and cut them into Shorts in the built-in Studio editor.'],
      ['Many languages', 'Hindi, English and other Indian and world languages, plus Auto-detect.'],
    ],
    faqs: [
      { q: 'Can I upload Framity subtitles to YouTube?', a: 'Yes. Export SRT, WebVTT or YouTube SBV and upload it in YouTube Studio as a subtitle track.' },
      { q: 'Do credits get used when I re-export?', a: 'No. Captions take credits once, when the video is transcribed. Restyling and exporting again are free.' },
    ],
  },
  {
    slug: 'tiktok',
    nav: 'TikTok captions',
    title: 'TikTok Caption Generator: Word-by-Word Animated Subtitles',
    h1: 'TikTok captions, animated word by word',
    description:
      'AI caption generator for TikTok videos. Animated karaoke-style subtitles, creator templates and fast word-by-word editing, exported as a vertical MP4.',
    keywords: ['TikTok captions', 'TikTok subtitle generator', 'animated TikTok captions', 'auto captions TikTok', 'karaoke subtitles'],
    intro:
      'Give every TikTok the creator-style captions viewers expect: punchy, animated and perfectly timed, in English, Hindi and many more languages.',
    points: [
      ['Creator templates', 'Outlined, sticker, neon and poster looks built for short-form video.'],
      ['Perfect timing', 'Every word lights up as it is spoken.'],
      ['Your brand', 'Save your fonts and colours and reuse them on every video.'],
      ['Every format', 'MP4, transparent WebM, green screen, SRT, ASS and more.'],
    ],
    faqs: [
      { q: 'Does Framity work for TikTok videos?', a: 'Yes. TikTok, Reels and Shorts all use 9:16 vertical video, which is exactly what Framity is built for.' },
      { q: 'Is there a free plan?', a: 'Yes. Every new account gets 50 free credits at sign-up, with no credit card required.' },
    ],
  },
  {
    slug: 'auto-subtitles',
    nav: 'Auto subtitles',
    title: 'Auto Subtitle Generator Online: SRT, VTT & Burned-in Captions',
    h1: 'Automatic subtitles for any video',
    description:
      'Online auto subtitle generator with AI. Transcribe video to SRT, WebVTT, ASS, TTML or burned-in captions in English, Hindi and many more languages, with word-level timing.',
    keywords: ['auto subtitle generator', 'video to SRT', 'subtitle generator online', 'automatic captions', 'AI transcription for video', 'WebVTT generator'],
    intro:
      'Framity transcribes your video, times every word and lets you export the subtitles in the format your workflow needs, or burn them in with a style.',
    points: [
      ['12+ export formats', 'SRT, WebVTT, ASS, LRC, YouTube SBV, TTML, TXT, CSV and word-timed JSON.'],
      ['Two speech engines', 'Studio for precise timing; Nova for music, fast speech and noisy audio.'],
      ['Works with your editor', 'Transparent WebM and green-screen exports for Premiere Pro, Final Cut, DaVinci Resolve and CapCut.'],
      ['Edit before export', 'Fix any word, split or merge lines, with keyboard shortcuts.'],
    ],
    faqs: [
      { q: 'Which subtitle formats can I export?', a: 'SRT, WebVTT, ASS (with styling), LRC and enhanced LRC, YouTube SBV, TTML, plain text, CSV and JSON with word timestamps, plus burned-in MP4 and transparent video.' },
      { q: 'Which languages are supported?', a: 'Hindi, English and many more, including Bengali, Marathi, Tamil, Telugu, Gujarati, Kannada, Malayalam, Punjabi and Urdu, plus Auto-detect.' },
    ],
  },
  {
    slug: 'podcasts',
    nav: 'Podcast captions',
    title: 'Podcast Clip Caption Generator: Captions for Talking Videos',
    h1: 'Captions for podcast clips and talking heads',
    description:
      'Turn podcast and interview clips into captioned Reels and Shorts. Precise AI word timing, clean creator templates and a built-in editor to cut long videos.',
    keywords: ['podcast captions', 'podcast clip captions', 'talking head captions', 'interview subtitles', 'captions for video podcasts'],
    intro:
      'Podcast clips live or die on readable captions. Framity times every word precisely, so long-form conversations become clips people can follow on mute.',
    points: [
      ['Precise timing', 'The Studio engine is tuned for clear speech and talking-head video.'],
      ['Clean looks', 'Minimal, readable templates as well as bold hook styles.'],
      ['Cut in Studio', 'Trim the best moment from a long recording and caption it in one place.'],
      ['Overlay anywhere', 'Export transparent captions to lay over an edit in your pro editor.'],
    ],
    faqs: [
      { q: 'Which engine should I use for podcasts?', a: 'Framity Studio. It gives the most precise word timing and is best for talking-head and interview videos.' },
      { q: 'Can I use the captions in Premiere Pro?', a: 'Yes. Export a transparent WebM or a green-screen MP4 and place it over your edit.' },
    ],
  },
  {
    slug: 'lyric-videos',
    nav: 'Lyric videos',
    title: 'Lyric Video Maker: Karaoke Captions for Songs',
    h1: 'Lyric videos with karaoke-style captions',
    description:
      'Make lyric videos with AI: karaoke fills, glowing neon and scrolling lyric templates synced word by word. Export MP4 or LRC lyric files.',
    keywords: ['lyric video maker', 'karaoke captions', 'song lyrics captions', 'LRC generator', 'lyrics video for Reels'],
    intro:
      'Framity’s Nova engine handles songs and music, then lyric templates light up each word in time with the vocals.',
    points: [
      ['Built for music', 'The Nova engine is better with songs, fast vocals and background music.'],
      ['Lyric templates', 'Karaoke fills, neon tubes, scrolling lyrics and poster drops.'],
      ['LRC export', 'Download LRC or enhanced LRC with word timing for music players.'],
      ['Hindi songs too', 'Devanagari and Hinglish lyrics for Bollywood and indie tracks.'],
    ],
    faqs: [
      { q: 'Can Framity caption songs?', a: 'Yes. Choose the Nova engine, which is better with music, songs and fast speech, then pick a Song Lyrics template.' },
      { q: 'Can I export an LRC file?', a: 'Yes. Export LRC or enhanced LRC with word-level timing.' },
    ],
  },
];

export const findUseCase = (slug) => USE_CASES.find((u) => u.slug === slug);
