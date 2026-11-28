// FAQ content, plain data so server pages (the FAQ page) and client sections can both use it

export const FAQS = [
  {
    q: 'Is there a free plan?',
    a: 'Yes. Every new account is on the Free plan: 2 free minutes of captions at sign-up and 200 MB of storage, no credit card required. For more, pick a plan from ₹199/month: paid plans add more minutes, more storage (videos are kept until you delete them), higher export resolution and no watermark, and come with a GST invoice.',
  },
  {
    q: 'Which platforms is it made for?',
    a: 'CapFlow is tuned for 9:16 short-form video (Instagram Reels, YouTube Shorts and similar), and handles 16:9 widescreen and 1:1 square videos too.',
  },
  {
    q: 'How does Hindi and Hinglish transcription work?',
    a: 'CapFlow transcribes Hindi audio in native Devanagari script. Choose Hinglish to get phonetic Roman letters instead, or translate finished captions between Hindi, English and Hinglish in one click, with the word timing kept.',
  },
  {
    q: 'Can I use the captions in Premiere Pro or After Effects?',
    a: 'Yes. Export a transparent WebM with an alpha channel, or a green-screen MP4, and lay the captions over your edit in any professional editor.',
  },
  {
    q: 'What subtitle formats can I download?',
    a: 'Burn the captions into an MP4, or export them alone as a transparent WebM, a green-screen video, or a caption file: SRT, WebVTT, ASS (with full styling), LRC and enhanced LRC for lyrics, YouTube SBV, TTML, plain text, CSV or JSON with exact word timestamps.',
  },
];

// More questions, shown on the FAQ page under the main ones
export const MORE_FAQS = [
  {
    q: 'How are minutes counted?',
    a: 'Minutes are counted from the length of each video when it is transcribed. Editing, restyling, translating and exporting do not use minutes. Your Usage page shows every charge and how many minutes you have left.',
  },
  {
    q: 'Do unused minutes carry over?',
    a: 'No. Paid plans get a fresh allowance on the 1st of every month. The 2 free minutes are a one-time credit given at sign-up.',
  },
  {
    q: 'Which languages can it transcribe?',
    a: 'Hindi, English and many more, including Bengali, Marathi, Tamil, Telugu, Gujarati, Kannada, Malayalam, Punjabi and Urdu, plus Auto-detect. CapFlow Studio handles the full list; CapFlow Nova covers Hindi, English and major world languages.',
  },
  {
    q: 'What is the difference between CapFlow Studio and CapFlow Nova?',
    a: 'Studio gives the most precise word timing and is best for Hindi, Hinglish and talking-head videos. Nova is better with music, songs, fast speech and noisy audio.',
  },
  {
    q: 'How do I pay, and do I get a GST invoice?',
    a: 'Pay with UPI, cards, netbanking or wallets through Razorpay. Every payment creates a GST tax invoice you can download as a PDF from Plan & Billing. Add your GSTIN in billing details to claim input tax credit.',
  },
  {
    q: 'What happens to my uploaded videos?',
    a: 'Uploaded source videos are deleted automatically after a short retention window. Your captions, styles and finished exports stay in your projects until you delete them.',
  },
  {
    q: 'Can I renew or extend my plan early?',
    a: 'Yes. Renewing the same plan adds a full billing period on top of your current one, so you never lose paid days.',
  },
];
