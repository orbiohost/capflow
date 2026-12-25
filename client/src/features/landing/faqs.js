// FAQ content, plain data so server pages (the FAQ page) and client sections can both use it

export const FAQS = [
  {
    q: 'Is there a free plan?',
    a: 'Yes. Every new account is on the Free plan: 2 free AI minutes at sign-up (for captions and voices) and 200 MB of storage, no credit card required. Exports are 720p with a small Framity watermark. For more, pick a plan from ₹99/month: paid plans add more minutes, more storage (videos are kept until you delete them), higher export resolution and no watermark, and come with a GST invoice.',
  },
  {
    q: 'Is Framity only for captions?',
    a: 'No. Captions are one part of it. Framity Studio is a full video editor: a timeline with layers and keyframes, transitions and effects, titles, motion graphics, maps and charts, AI voices, music and sound effects, all in your browser.',
  },
  {
    q: 'Do I have to install anything?',
    a: 'No. Open Framity in your browser, sign in and edit. Chrome and Edge work best. If you like, install it from the browser as an app on Windows, Mac, Linux, Android or iPhone, with its own window and icon.',
  },
  {
    q: 'Can I edit on my phone?',
    a: 'Yes. The editor has its own layout for phones, with touch controls. For long videos with many layers, a computer is faster.',
  },
  {
    q: 'Which languages do the AI voices speak?',
    a: 'Hindi, Hinglish, English and about 30 languages. Every voice speaks all of them, and you can change the speed, the pitch and the mood.',
  },
  {
    q: 'How do AI assistants edit my video?',
    a: 'Connect Claude, ChatGPT or another assistant that supports connectors from your account page, then ask for what you want in plain words. The changes appear in your open project. You can pause the assistant and undo its edits at any time.',
  },
  {
    q: 'Is it a replacement for After Effects?',
    a: 'For many social videos, yes: keyframes, masks, tracking, 3D layers, expressions and ready motion graphics are built in. After Effects still goes further for heavy film work and has its own plug-ins.',
  },
  {
    q: 'Which platforms is it made for?',
    a: 'Framity is tuned for 9:16 short-form video (Instagram Reels, YouTube Shorts and similar), and handles 16:9 widescreen and 1:1 square videos too.',
  },
  {
    q: 'How does Hindi and Hinglish transcription work?',
    a: 'Framity transcribes Hindi audio in native Devanagari script. Choose Hinglish to get phonetic Roman letters instead, or translate finished captions between Hindi, English and Hinglish in one click, with the word timing kept.',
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

// Added on the FAQ page once the AI Editor is open to everyone. Its upload page links here.
export const AI_EDITOR_FAQS = [
  {
    q: 'What does the AI Editor do with my files?',
    a: 'Your files are stored in your Framity account, like any other upload. To understand them, the AI Editor sends small copies of your photos and videos, and the text of what you wrote and said, to Google\u2019s Gemini service. The copies are removed from there after they have been looked at. Only upload files you have the right to use.',
  },
  {
    q: 'What does a video by the AI Editor cost?',
    a: 'It uses AI minutes from your plan. The first plan is free, and the exact number is shown on the button before you confirm. Other versions cost less than a new video, and your first AI video is free. The Pricing page shows how many videos each plan is enough for. Changes you ask the Assistant for in the Studio are counted by how much work they are: a small one usually takes half a minute to one minute, and it asks before it uses more than four.',
  },
];

// More questions, shown on the FAQ page under the main ones
export const MORE_FAQS = [
  {
    q: 'How are minutes counted?',
    a: 'Captions take one minute for each minute of video, and an AI voice about one minute for 1,000 characters. What you ask the AI to make shows its minutes first or on your Usage page. Editing, restyling, translating and exporting do not use minutes. Your Usage page shows every charge and how many minutes you have left.',
  },
  {
    q: 'Do unused minutes carry over?',
    a: 'No. Paid plans get a fresh allowance on the 1st of every month. The 2 free minutes are a one-time credit given at sign-up.',
  },
  {
    q: 'Which languages can it transcribe?',
    a: 'Hindi, English and many more, including Bengali, Marathi, Tamil, Telugu, Gujarati, Kannada, Malayalam, Punjabi and Urdu, plus Auto-detect. Framity Studio handles the full list; Framity Nova covers Hindi, English and major world languages.',
  },
  {
    q: 'What is the difference between Framity Studio and Framity Nova?',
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
