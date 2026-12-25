// The pages at /features/<slug>, one per thing people search for ("Hindi AI voice", "MOV to MP4").
// Plain data, drawn by app/features/[slug]/page.jsx, listed on /features, in the sitemap and in the footer.
// Only for server pages (it counts the app's own lists). Every claim must be true of the product: keep it in step with faqs.js.
//
// screen: the large picture at the top. parts: a heading, a text and a picture beside it. points: short facts.
// lists: [heading, [names]]. steps: [title, text]. captions: the /caption-generator pages that fit.
import { FORMATS } from '@/features/tools/convert/formats';
import { NUMBERS as n } from './numbers';

const namesOf = (kind) => FORMATS.filter((f) => f.kind === kind).map((f) => f.name);

/** /features/ai-editor: a page of its own, shown once the AI Editor is open to everyone (lib/launch.js). */
export const AI_EDITOR_PAGE = {
  slug: 'ai-editor',
  nav: 'AI Editor',
  about: 'Upload photos, clips or a voice recording and get a finished video to change or post.',
  title: 'AI Video Maker from Photos, Clips & Voice | Framity',
  description: 'Upload product photos, clips or a voice recording. The AI Editor finds prices and offers, plans the scenes and makes a video you can edit. Hindi and English.',
  keywords: ['AI video maker', 'AI video editor', 'product video maker', 'photo to video AI', 'promo video maker', 'Diwali offer video maker', 'AI reel maker', 'video maker for shop'],
  h1: 'The AI video maker that shows you the plan first',
  intro: 'Upload product photos, clips or a voice recording and say what you want in one line. You see every scene before the video is made.',
  screen: { name: 'ai-editor', phone: 'ai-editor-phone', alt: 'The AI Editor in Framity: a plan with scenes, the products and prices it found, and a button to make the video' },
  parts: [
    {
      title: 'A finished video, not a mystery',
      text: 'Titles, price tags, music, sounds and an AI voice are placed on a normal timeline. Open it in the Studio and change any clip, word or colour, or type what should be different.',
      screen: { name: 'ai-result', alt: 'A finished shop video in the AI Editor, with buttons to open it in the Studio, export it or make other versions' },
    },
  ],
  lists: [
    ['Styles', ['Promotion', 'Product showcase', 'Many products', 'Festival', 'Talking video', 'Voice story', 'Explainer', 'Fast reel', 'Customer review', 'Before and after', 'Property or place', 'Cinematic', 'Your own']],
    ['What you can give it', ['Product photos', 'Video clips', 'A voice recording', 'Your logo', 'Your own music', 'A product link', 'A list of products (CSV)', 'Only an idea']],
  ],
  points: [
    ['It reads your prices', 'Prices come from your photos, your words or your product page. It asks when two of them differ.'],
    ['You approve first', 'Change the scenes, prices and words in the plan. Nothing is charged until you press Make.'],
    ['Cuts what nobody needs', 'In a talking video, long pauses and "um"s go, and your other clips cover the cuts.'],
    ['Speaks your language', 'Text and AI voice in Hindi, Hinglish, English and other Indian languages.'],
    ['More versions', 'The same video square, shorter, with another opening or in another language.'],
    ['Post text included', 'A caption and hashtags are written with the video, ready to copy.'],
  ],
  steps: [
    ['Upload and describe', 'Add your files, write one line or choose a style. Or leave it on Auto.'],
    ['Check the plan', 'See each scene and the prices it found. Change what you like.'],
    ['Make and post', 'Watch the preview, change it by typing or in the Studio, then export.'],
  ],
  faqs: [
    { q: 'What does an AI video cost?', a: 'It uses credits from your plan. You choose between Lune Lite, on every plan, and Lune High, which plans more carefully and comes with every paid plan. The exact number is shown on the button before you confirm, and the first plan is free.' },
    { q: 'Can I edit the video afterwards?', a: 'Yes. It is an ordinary Framity project with clips, titles, voice and music on a timeline. Nothing is locked.' },
    { q: 'Will it make up prices or offers?', a: 'It only uses numbers from your files, your words and your product page. If a price is not certain, it is marked and you confirm it before the video is made.' },
    { q: 'Do I need video clips?', a: 'No. A few photos are enough, and with only an idea it makes a video from text, graphics, an AI voice and music.' },
    { q: 'Where do my files go?', a: 'They are stored in your Framity account. To understand them, small copies are sent to Google\u2019s Gemini service and removed from there after they have been looked at. With Lune Lite, a description of them goes to Cueito, which writes the plan. When the background of a product photo is removed, that photo is sent to Cueito, the service that does it.' },
  ],
  captions: ['instagram-reels', 'hindi'],
};

export const FEATURE_PAGES = [
  {
    slug: 'video-editor',
    nav: 'Video editor',
    about: 'A timeline with layers, colour, keyframes and AI clean-up, in your browser.',
    title: 'Online Video Editor for Reels, Shorts & YouTube | Framity',
    description: 'Edit videos in your browser: a real timeline, layers, keyframes, colour tools and AI that cuts pauses and steadies footage. Start free, no install.',
    keywords: ['online video editor', 'video editor for Reels', 'browser video editor', 'YouTube video editor online', 'free online video editor', 'video editor with keyframes', 'remove silence from video'],
    h1: 'An online video editor with a real timeline',
    intro: 'Cut, layer, colour and mix in your browser. Start with the simple view, and open the deeper tools on the day you need them.',
    screen: { name: 'studio', phone: 'phone', alt: 'Framity Studio with a travel video: the transitions panel, the video, its settings and the timeline' },
    parts: [
      {
        title: 'Tall, wide or square',
        text: 'Choose 9:16 for Reels and Shorts, 16:9 for YouTube or 1:1 for posts. The workspace changes with it, so a tall video gets a tall preview. Auto reframe follows the face when you turn a wide video into a tall one.',
        screen: { name: 'reel', phone: 'phone', alt: 'A vertical reel in the Framity editor, with the tall preview on the left and the timeline below' },
      },
      {
        title: 'Colour that you can measure',
        text: 'Fix a clip in one click with Auto colour, or set temperature, exposure, curves and wheels by hand. Load your own .cube LUT, and check the result on waveform, parade, vector and histogram scopes.',
        screen: { name: 'colour', alt: 'The Colour workspace in Framity: scopes on the left, a lake in the preview, exposure and contrast controls on the right' },
      },
    ],
    points: [
      ['Remove silence', 'Finds the pauses in your speech and cuts them out of the timeline.'],
      ['Steady shaky clips', 'Stabilise footage you filmed while walking.'],
      ['Pin things to movement', 'Track an object and let a title or sticker follow it.'],
      ['Keyframes for everything', 'Move, scale, turn and fade over time, with smooth curves.'],
      ['Cut to the beat', 'Mark every beat of the music, then place your cuts on them.'],
      ['Edit together', 'Share a project, comment on the exact moment, or work in it at the same time.'],
    ],
    steps: [
      ['Add your clips', 'Drop in videos, photos and music from your phone or computer.'],
      ['Cut and arrange', 'Trim, split and move clips, then add titles, captions and transitions.'],
      ['Export', 'Save an MP4 in the shape and size you need.'],
    ],
    faqs: [
      { q: 'Is the video editor free?', a: 'Yes, you can start on the Free plan without a credit card. It has 200 MB of storage and exports in 720p with a small Framity watermark. Paid plans remove the watermark and export in higher resolution.' },
      { q: 'Can I edit videos without installing software?', a: 'Yes. Framity runs in your browser. Chrome and Edge work best. You can also install it from the browser as an app with its own window.' },
      { q: 'Can I export in 4K?', a: 'Yes, on the plans that include it. The Pricing page shows the export resolution of each plan.' },
      { q: 'Does editing use my credits?', a: 'No. Cutting, colour, effects and exporting use none. Credits are for captions, AI voices and what you ask the AI to do.' },
    ],
    captions: ['instagram-reels', 'youtube-shorts'],
  },
  {
    slug: 'ai-voice',
    nav: 'AI voice',
    about: `Text to speech with ${n.voices} voices in Hindi, Hinglish and English, plus music and sounds.`,
    title: 'AI Voice Generator in Hindi, Hinglish & English | Framity',
    description: `Turn text into a natural Hindi, Hinglish or English voice. ${n.voices} AI voices with speed, pitch and mood, ready on your video timeline. Listen to them free.`,
    keywords: ['AI voice generator', 'Hindi AI voice', 'Hindi text to speech', 'Hinglish AI voice', 'text to speech for videos', 'AI voiceover', 'Indian AI voice', 'voiceover for Reels'],
    h1: 'AI voices that speak Hindi, Hinglish and English',
    intro: 'Type your script, choose a voice and put it on the timeline. No microphone, no studio, and a changed line is made again in a moment.',
    voices: true,
    screen: { name: 'sound', phone: 'panel-sound', alt: 'The Sound panel in Framity: a script, a list of AI voices, and the finished voice on the timeline under the video' },
    parts: [
      {
        title: 'Say it your way',
        text: `Choose from ${n.voiceEmotions} emotions, from excited to whisper, and ${n.voiceStyles} styles, like reel, advert, story or news. Change the emotion in the middle of a sentence, describe it in your own words, and set the speed and the pitch.`,
        screen: { name: 'panel-sound', narrow: true, alt: 'Text to speech in Framity: the text, how many credits it uses, and the voices Asha and Kabir' },
      },
    ],
    points: [
      ['From captions to voice', 'Turn all your captions, or a title you selected, into speech without typing it again.'],
      ['Change one line', 'Edit the words of a voice clip and make only that clip again.'],
      ['Music that steps back', 'Music gets quieter by itself while someone speaks.'],
      ['Music that fits', 'Pick a style and a tempo, and it is made to end with your video, up to 3 minutes long.'],
      [`${n.sounds} sound effects`, 'Whooshes, hits, risers, clicks, typing and more, with search and favourites.'],
      ['Captions that match', 'Make word-by-word captions from the voice, in the script you want.'],
    ],
    steps: [
      ['Write your script', 'Type or paste it. Hindi in Devanagari, Hinglish in Roman letters and English all work.'],
      ['Choose a voice', 'Listen to the samples, then set emotion, style, speed and pitch.'],
      ['Add it to the timeline', 'It lands at the playhead, ready to line up with your pictures.'],
    ],
    faqs: [
      { q: 'Which languages can the AI voices speak?', a: 'Hindi, Hinglish, English and about 30 languages in total. Every voice can speak all of them.' },
      { q: 'How many credits does a voiceover use?', a: '1 credit for every 200 characters of text, about 15 seconds of speech. The panel shows the amount before you make the voice. New accounts start with 50 free credits.' },
      { q: 'Are there Indian voices?', a: 'Yes, more than half of them. Some sound young and lively for reels, others like a news anchor, a promo announcer or an elderly storyteller.' },
      { q: 'Can I record my own voice instead?', a: 'Yes. The Sound panel has a Record button, and you can import a recording as a file.' },
    ],
    captions: ['hindi', 'hinglish'],
  },
  {
    slug: 'motion-graphics',
    nav: 'Motion graphics',
    about: `${n.motion} animated graphics: maps, charts, counters and name tags you fill in.`,
    title: 'Motion Graphics Maker Online: Maps & Charts | Framity',
    description: `Make animated maps, charts, counters, name tags and titles in your browser. ${n.motion} ready motion graphics, no After Effects needed. Start free.`,
    keywords: ['motion graphics maker online', 'animated map maker', 'travel map animation', 'animated charts for video', 'After Effects alternative online', 'lower third maker', 'animated titles', 'number counter animation'],
    h1: 'Motion graphics you fill in, not build',
    intro: 'Choose a map, a chart or a counter, type your own words and numbers, and it moves. If you know After Effects, the deeper tools are here too.',
    screen: { name: 'motion', phone: 'motion-video', alt: 'A globe with a flight from New Delhi to Dubai and Paris, a number counter and a bar chart in the Framity editor' },
    parts: [
      {
        title: 'Animated travel maps',
        text: 'Type the places you went and a plane flies from one to the next, on a flat map or a globe. Show the distance, light up a country, or zoom in on a city.',
        screen: { name: 'motion-video', alt: 'An animated travel map with the route New Delhi, Dubai and Paris beside a bar chart called Trips a year' },
      },
      {
        title: 'Ready for social and for product videos',
        text: 'Subscribe clicks, follow cards, phone notifications and chat bubbles for reels. Phone and laptop frames, a moving mouse cursor and typing fields for software demos.',
        screen: { name: 'panel-motion', narrow: true, alt: 'The motion graphics panel in Framity with a subscribe click, a follow card, a phone notification and chat bubbles' },
      },
    ],
    lists: [
      ['Social', ['Subscribe click', 'Follow card', 'Like burst', 'Phone notification', 'Chat bubbles', 'Link in bio', 'Countdown ring', 'Star rating']],
      ['Numbers and data', ['Number counter', 'Bar chart', 'Line and area chart', 'Pie and donut chart', 'Table', 'Number card', 'Video progress bar', 'Checklist']],
      ['Point things out', ['Callout label', 'Drawn arrow', 'Hand-drawn circle', 'Highlighter swipe', 'Spotlight focus', 'Lower third', 'Location pin', 'Sale badge']],
    ],
    points: [
      ['Your colours and fonts', 'Change the text, colours, font, size and timing of every graphic.'],
      ['Text that moves', 'Animate titles by letter, word or line.'],
      ['For After Effects people', 'Shape layers, masks, mattes, 3D, cameras, cloners, compositions and expressions.'],
    ],
    steps: [
      ['Pick a graphic', 'Open Motion graphics and browse the groups, or search by name.'],
      ['Type your content', 'Change the words, numbers and colours in the panel on the right.'],
      ['Place it', 'Drag it where you want it in the picture and on the timeline.'],
    ],
    faqs: [
      { q: 'Can I make a travel map animation online?', a: 'Yes. Add the Map route graphic and type your stops. Framity draws the route and moves a plane along it, on a flat map or a globe.' },
      { q: 'Do I need to know After Effects?', a: 'No. The ready graphics only need your words and numbers. Keyframes, masks and expressions are there if you want to go further.' },
      { q: 'Can I use my brand colours?', a: 'Yes. Every graphic takes your own colours and fonts, and a brand kit keeps your logo, colours and fonts in one place.' },
    ],
    captions: ['instagram-reels', 'youtube-shorts'],
  },
  {
    slug: 'transitions-effects',
    nav: 'Transitions and effects',
    about: `${n.transitions} transitions and ${n.effects} effects, drawn live by your graphics chip.`,
    title: `${n.transitions} Video Transitions & Effects Online | Framity`,
    description: `Glass, liquid, glitch, film and AI morph transitions, plus ${n.effects} video effects. Drop one on a cut and see it live in your browser. Start free.`,
    keywords: ['video transitions online', 'video effects online', 'smooth transitions for Reels', 'glitch transition', 'morph transition', 'trending transitions 2027', 'video effects editor'],
    h1: `${n.transitions} video transitions and ${n.effects} effects`,
    intro: 'Drop one on a cut and it plays straight away. Try another, keep the one that fits, or put it on every cut in one click.',
    screen: { name: 'effects', phone: 'panel-effects', alt: 'The transitions panel in Framity next to a video in the middle of a transition from a sunset to a lake' },
    parts: [
      {
        title: 'See the real thing before you choose',
        text: 'Every transition in the list plays a small preview. Your own graphics chip draws them, so you watch the result on your clips while you edit instead of waiting for a render.',
        loop: { name: 'cuts', alt: 'Four video transitions made in Framity, one after the other, between drawn landscapes' },
      },
      {
        title: 'Find it again',
        text: 'Search by name, open a pack, or go to your favourites and the ones you used last. Switch on "Add a matching sound" and each transition brings a whoosh or a hit that suits it.',
        screen: { name: 'panel-effects', narrow: true, alt: 'The 2027 trends pack in Framity: glass lens, fluted glass, mesh gradient, blob merge and more' },
      },
    ],
    lists: [
      ['Transition packs', ['2027 trends', 'AI morph', 'Seamless zooms and spins', 'Camera moves', 'Glitch and VHS', 'Light leaks and film burn', 'Glass and liquid', 'Paper and ink', 'Particles', 'Cinema', 'Product scenes', 'Nature']],
      ['Effects', ['Blur and sharpen', 'Colour correction', 'Glow and stylise', 'Distort', 'Green screen keying', 'Shadows and outlines', 'Film grain and noise', 'Rain, snow and particles', 'Light rays', 'Depth blur and fog', 'Echo and motion blur', 'Audio effects']],
    ],
    points: [
      ['One click for all cuts', 'Apply the same transition everywhere, and set how long it lasts.'],
      ['Effects over time', 'Animate the settings of an effect with keyframes.'],
      ['Stack and reorder', 'Put several effects on one clip and change their order.'],
    ],
    steps: [
      ['Put two clips together', 'Place them side by side on the timeline.'],
      ['Drop a transition on the cut', 'Drag it from the panel, or tap the + between clips on a phone.'],
      ['Set the length', 'From a quick 0.3 seconds to a slow 1.5 seconds.'],
    ],
    faqs: [
      { q: 'How do I add a transition between two clips?', a: 'Open the Transitions panel and drag one onto the cut between the clips. On a phone, tap the + between them. You can change its length afterwards.' },
      { q: 'Do transitions work on phones?', a: 'Yes. Phones that are fast enough draw them the same way as a computer. Older phones use a simpler version so the editor stays quick.' },
      { q: 'Can I change the background with a green screen?', a: 'Yes. Pick the colour to remove with the keying effects. You can also cut out a person without a green screen.' },
    ],
    captions: ['tiktok', 'instagram-reels'],
  },
  {
    slug: 'ai-assistants',
    nav: 'AI assistants',
    about: 'Let Claude, ChatGPT or another assistant edit in your open project.',
    title: 'Edit Videos with Claude or ChatGPT (MCP) | Framity',
    description: 'Connect Claude, ChatGPT or any MCP app to Framity and edit videos by chat: cuts, captions, voice, music and motion graphics, live in your project.',
    keywords: ['edit video with ChatGPT', 'edit video with Claude', 'MCP video editor', 'AI video editing agent', 'video editor MCP server', 'edit video by chat', 'AI assistant video editing'],
    h1: 'Edit your video by asking for it',
    intro: 'Connect the AI assistant you already use. Tell it what you want in plain words, and watch the changes appear in your own project.',
    chat: true,
    screen: { name: 'reel', phone: 'phone', alt: 'A finished reel in the Framity editor, with captions, transitions, a voice and music on the timeline' },
    parts: [],
    lists: [
      ['Things to ask for', ['Make a 20 second reel from these clips', 'Cut the pauses and the "um"s', 'Add a Hindi voiceover for this script', 'Put captions on it in a bold style', 'Show the route from Delhi to Goa on a map', 'Make a square version for LinkedIn', 'Check the video for mistakes']],
      ['Works with', ['Claude', 'ChatGPT', 'Claude Code', 'Claude Desktop', 'Cursor', 'Antigravity', 'Other MCP apps']],
    ],
    points: [
      ['It can look at its work', 'If you allow it, the assistant sees frames of the video and corrects itself.'],
      ['You can stop it', 'It has its own cursor in your editor, with a pause button for you.'],
      ['Go back any time', 'It saves a checkpoint before its first edit, and Ctrl+Z works on what it did.'],
      ['It goes on without you', 'Close the editor and it carries on, then shows you a preview in the chat.'],
      ['It knows speech', 'It can cut by what is said: filler words, long pauses and repeated takes.'],
      ['You choose the access', 'Remove an assistant from your account page whenever you like.'],
    ],
    steps: [
      ['Copy the connector address', 'You find it in your Framity account, under Connectors.'],
      ['Add it to your assistant', 'In Claude: Settings, Connectors, Add custom connector. In ChatGPT: Settings, Connectors, in developer mode.'],
      ['Sign in and ask', 'Allow the access, open your project and say what you want.'],
    ],
    faqs: [
      { q: 'What is MCP?', a: 'The Model Context Protocol is an open standard that lets AI assistants use other apps. Framity has an MCP server, so any assistant that supports it can edit your projects.' },
      { q: 'Can ChatGPT really edit my video?', a: 'Yes. Once connected it uses the same tools as the editor: it adds and trims clips, writes titles and captions, makes voices and places graphics in your real project.' },
      { q: 'Do I need a paid AI plan?', a: 'That depends on the assistant. Some only allow custom connectors on certain plans, so check the settings of yours. AI voices and captions use your Framity credits as usual.' },
      { q: 'Can an assistant delete my work?', a: 'It can remove clips inside a project, as you can. A checkpoint is saved before its first edit, and you can undo its changes or pause it.' },
    ],
    captions: ['auto-subtitles'],
  },
  {
    slug: 'media-converter',
    nav: 'Media converter',
    about: 'MOV to MP4, video to MP3 or GIF, HEIC to JPG, converted on your device.',
    title: 'Free Video Converter: MOV to MP4, MP3 & GIF | Framity',
    description: 'Convert MOV to MP4, video to MP3 or GIF, and HEIC to JPG in your browser, on your own device. Save to your phone, computer or project. Free account.',
    keywords: ['MOV to MP4', 'video converter online', 'video to MP3', 'MP4 to GIF', 'HEIC to JPG', 'compress video for WhatsApp', 'WebM to MP4', 'private video converter'],
    h1: 'A video converter that works on your own device',
    intro: 'Turn MOV into MP4, a video into MP3 or GIF, or HEIC photos into JPG. Your own device does the work, and nothing is uploaded unless you save it to your account.',
    cta: 'Convert files free',
    screen: { name: 'converter', phone: 'converter-phone', alt: 'The Framity media converter with two videos in a list, and settings for format, quality and where to save' },
    parts: [],
    lists: [
      ['Video', namesOf('video')],
      ['Sound', namesOf('audio')],
      ['Pictures', [...namesOf('image'), ...namesOf('gif')]],
    ],
    points: [
      ['Private by design', 'Files are converted on your device. They are uploaded only if you save them to Storage or a project.'],
      ['Small enough for WhatsApp', 'One setting makes an MP4 of at most 16 MB.'],
      ['Ready for Reels', 'Make a wide video 9:16, up to 1080 × 1920, in one step.'],
      ['No loss when possible', 'If only the wrapper changes, the picture and sound are copied as they are.'],
      ['Save it where you need it', 'To your device, a Storage folder, or straight into a project.'],
      ['Your own settings', 'Size, shape, frame rate, quality, turning, and removing the sound.'],
    ],
    steps: [
      ['Add your files', 'Drop them in, or choose them from your phone or computer.'],
      ['Choose what you need', 'Pick a ready setting such as WhatsApp, or a format.'],
      ['Convert and save', 'To your device, Storage or a project, one file or all together.'],
    ],
    faqs: [
      { q: 'How do I convert MOV to MP4?', a: 'Open the media converter, add your MOV file, choose MP4 and press Convert. If the video inside already suits MP4, it is copied without losing quality and takes only moments.' },
      { q: 'Are my files uploaded?', a: 'Not to convert them: your browser does that on your own device, without using credits. A file is uploaded only when you choose to save it to Storage or a project, and then it counts towards your storage.' },
      { q: 'Is the converter free?', a: 'Yes. It is part of every account, the Free plan included. You need to sign in to use it.' },
      { q: 'Which files can it not read?', a: 'Browsers cannot open some older formats, such as AVI, WMV and FLV. The converter tells you when a file is one of them.' },
    ],
    captions: ['auto-subtitles'],
  },
];

export const findFeature = (slug) => FEATURE_PAGES.find((f) => f.slug === slug);
