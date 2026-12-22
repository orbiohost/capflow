/* UI strings. English text is the key; other languages map it. Missing entries fall back to English. */
import { useStudio } from './store';

const HI = {
  // home
  'Studio': 'स्टूडियो', 'New project': 'नया प्रोजेक्ट', 'Recent projects': 'हाल के प्रोजेक्ट', 'Templates': 'टेम्पलेट',
  'Open': 'खोलें', 'Duplicate': 'डुप्लिकेट', 'Rename': 'नाम बदलें', 'Delete': 'हटाएँ', 'Create': 'बनाएँ', 'Cancel': 'रद्द करें',
  'Project name': 'प्रोजेक्ट का नाम', 'Aspect ratio': 'आस्पेक्ट रेशियो', 'Resolution': 'रेज़ोल्यूशन', 'Frame rate': 'फ़्रेम रेट',
  'No projects yet': 'अभी कोई प्रोजेक्ट नहीं', 'Saved on this device': 'इस डिवाइस पर सेव', 'My templates': 'मेरे टेम्पलेट', 'Use template': 'टेम्पलेट इस्तेमाल करें',
  // header
  'Undo': 'पूर्ववत', 'Redo': 'फिर से करें', 'Export': 'एक्सपोर्ट', 'Edit': 'एडिट', 'Pages': 'पेज', 'Settings': 'सेटिंग्स', 'Shortcuts': 'शॉर्टकट', 'Saved': 'सेव हो गया', 'Saving…': 'सेव हो रहा है…', 'Unsaved changes': 'बिना सेव बदलाव',
  'Language': 'भाषा', 'Theme': 'थीम', 'Dark': 'डार्क', 'Light': 'लाइट', 'Tour': 'टूर', 'Save as template': 'टेम्पलेट के रूप में सेव करें', 'Back to projects': 'प्रोजेक्ट पर वापस',
  // panels
  'Media': 'मीडिया', 'Audio': 'ऑडियो', 'Text': 'टेक्स्ट', 'Stickers': 'स्टिकर', 'Effects': 'इफ़ेक्ट', 'Transitions': 'ट्रांज़िशन', 'Filters': 'फ़िल्टर',
  'Captions': 'कैप्शन', 'Motion': 'मोशन', 'Record': 'रिकॉर्ड', 'AI tools': 'AI टूल्स', 'Overlays': 'ओवरले', 'Inspector': 'इंस्पेक्टर',
  'Import': 'इम्पोर्ट', 'Search': 'खोजें', 'Folder': 'फ़ोल्डर', 'All': 'सभी', 'New folder': 'नया फ़ोल्डर', 'Sort': 'क्रम', 'Name': 'नाम', 'Date': 'तारीख़', 'Duration': 'अवधि', 'Size': 'साइज़',
  'Drop files here or click to import': 'फ़ाइलें यहाँ छोड़ें या इम्पोर्ट के लिए क्लिक करें', 'Optimize for smooth playback': 'स्मूद प्लेबैक के लिए ऑप्टिमाइज़ करें', 'Add to timeline': 'टाइमलाइन में जोड़ें',
  'Add text': 'टेक्स्ट जोड़ें', 'Title templates': 'टाइटल टेम्पलेट', 'Emoji': 'इमोजी', 'Shapes': 'आकृतियाँ', 'Social': 'सोशल', 'Import PNG / GIF / Lottie': 'PNG / GIF / Lottie इम्पोर्ट करें',
  'Music': 'संगीत', 'Sound effects': 'साउंड इफ़ेक्ट', 'Voiceover': 'वॉइसओवर', 'Apply to all cuts': 'सभी कट पर लगाएँ', 'Adjustment layer': 'एडजस्टमेंट लेयर',
  // inspector
  'Video': 'वीडियो', 'Color': 'रंग', 'Animation': 'एनिमेशन', 'Speed': 'गति', 'Mask': 'मास्क', 'Position': 'स्थिति', 'Scale': 'स्केल', 'Rotation': 'घुमाव', 'Opacity': 'अपारदर्शिता',
  'Flip horizontal': 'क्षैतिज पलटें', 'Flip vertical': 'ऊर्ध्वाधर पलटें', 'Crop': 'क्रॉप', 'Blend mode': 'ब्लेंड मोड', 'Background': 'बैकग्राउंड', 'Volume': 'वॉल्यूम',
  'Fade in': 'फ़ेड इन', 'Fade out': 'फ़ेड आउट', 'Reverse': 'उल्टा', 'Freeze frame': 'फ़्रीज़ फ़्रेम', 'Brightness': 'चमक', 'Contrast': 'कंट्रास्ट', 'Saturation': 'संतृप्ति',
  'Exposure': 'एक्सपोज़र', 'Highlights': 'हाइलाइट्स', 'Shadows': 'छाया', 'Temperature': 'तापमान', 'Tint': 'टिंट', 'Vibrance': 'वाइब्रेंस', 'Sharpness': 'शार्पनेस', 'Vignette': 'विनेट',
  'Auto color': 'ऑटो कलर', 'Auto enhance': 'ऑटो एन्हांस', 'Copy color': 'रंग कॉपी करें', 'Paste color': 'रंग पेस्ट करें', 'Reset': 'रीसेट', 'Nothing selected': 'कुछ चयनित नहीं',
  'Select a clip on the timeline to edit it.': 'संपादित करने के लिए टाइमलाइन पर क्लिप चुनें।', 'Project settings': 'प्रोजेक्ट सेटिंग्स', 'Keyframes': 'कीफ़्रेम', 'Copy keyframes': 'कीफ़्रेम कॉपी करें', 'Paste keyframes': 'कीफ़्रेम पेस्ट करें',
  // text panels
  'Styles': 'स्टाइल', 'Font & size': 'फ़ॉन्ट और आकार', 'Colour': 'रंग', 'Stroke': 'आउटलाइन', 'Shadow': 'छाया', 'Spacing': 'दूरी', 'Presets': 'प्रीसेट', 'Timing': 'समय', 'Animations': 'एनिमेशन',
  'Show all': 'सभी दिखाएँ', 'Show fewer': 'कम दिखाएँ', 'Search text styles': 'टेक्स्ट स्टाइल खोजें', 'Nothing found for': 'कुछ नहीं मिला:',
  // timeline
  'Split': 'विभाजित करें', 'Copy': 'कॉपी', 'Cut': 'कट', 'Paste': 'पेस्ट', 'Ripple delete': 'रिपल डिलीट', 'Group': 'ग्रुप', 'Ungroup': 'अनग्रुप', 'Compound clip': 'कंपाउंड क्लिप',
  'Break apart': 'अलग करें', 'Detach audio': 'ऑडियो अलग करें', 'Add marker': 'मार्कर जोड़ें', 'Add track': 'ट्रैक जोड़ें', 'Lock': 'लॉक', 'Hide': 'छिपाएँ', 'Mute': 'म्यूट', 'Solo': 'सोलो',
  'Fit': 'फ़िट', 'Snapping': 'स्नैपिंग', 'Ripple': 'रिपल', 'Magnetic main track': 'मैग्नेटिक मेन ट्रैक', 'Move up': 'ऊपर ले जाएँ', 'Move down': 'नीचे ले जाएँ', 'Remove track': 'ट्रैक हटाएँ',
  // preview
  'Play': 'चलाएँ', 'Pause': 'रोकें', 'Loop': 'लूप', 'Fullscreen': 'फ़ुलस्क्रीन', 'Safe area': 'सेफ़ एरिया', 'Grid': 'ग्रिड', 'Quality': 'क्वालिटी', 'Export frame': 'फ़्रेम एक्सपोर्ट करें',
  'Preparing effect': 'इफ़ेक्ट तैयार हो रहा है', 'Show effects': 'इफ़ेक्ट दिखाएँ', 'Your export keeps them.': 'एक्सपोर्ट में ये रहेंगे।',
  'This project froze last time, so the preview hides its effects.': 'पिछली बार यह प्रोजेक्ट अटक गया था, इसलिए प्रीव्यू में इफ़ेक्ट छिपे हैं।',
  'These effects are too heavy for this phone, so the preview hides them.': 'ये इफ़ेक्ट इस फ़ोन के लिए बहुत भारी हैं, इसलिए प्रीव्यू में छिपे हैं।',
  // export
  'Format': 'फ़ॉर्मेट', 'Bitrate': 'बिटरेट', 'Preset': 'प्रीसेट', 'Range': 'रेंज', 'Whole timeline': 'पूरी टाइमलाइन', 'Selected range': 'चयनित रेंज', 'Start export': 'एक्सपोर्ट शुरू करें',
  'Run in background': 'बैकग्राउंड में चलाएँ', 'Download': 'डाउनलोड', 'Exporting': 'एक्सपोर्ट हो रहा है',
  // captions
  'Auto captions': 'ऑटो कैप्शन', 'Import SRT / VTT': 'SRT / VTT इम्पोर्ट करें', 'Export SRT': 'SRT एक्सपोर्ट', 'Export VTT': 'VTT एक्सपोर्ट', 'Translate': 'अनुवाद करें', 'Caption style': 'कैप्शन स्टाइल', 'Add caption': 'कैप्शन जोड़ें',
  // record
  'Screen': 'स्क्रीन', 'Webcam': 'वेबकैम', 'Screen + webcam': 'स्क्रीन + वेबकैम', 'Microphone': 'माइक्रोफ़ोन', 'Start recording': 'रिकॉर्डिंग शुरू करें', 'Stop': 'रोकें',
  // ai
  'Remove silence': 'साइलेंस हटाएँ', 'Remove filler words': 'फ़िलर शब्द हटाएँ', 'Remove background': 'बैकग्राउंड हटाएँ', 'Auto reframe': 'ऑटो रीफ़्रेम', 'Scene detection': 'सीन डिटेक्शन',
  'Detect beats': 'बीट्स पहचानें', 'Stabilize': 'स्थिर करें', 'Blur faces': 'चेहरे धुंधले करें', 'Track motion': 'मोशन ट्रैक करें', 'Highlights reel': 'हाइलाइट्स रील', 'Audio ducking': 'ऑडियो डकिंग',
  'Keyboard shortcuts': 'कीबोर्ड शॉर्टकट', 'Close': 'बंद करें', 'Next': 'आगे', 'Back': 'पीछे', 'Done': 'हो गया', 'Skip tour': 'टूर छोड़ें',
};

const DICTS = { hi: HI };

export function translate(lang, text) {
  return DICTS[lang]?.[text] || text;
}

/** t('English text') in the current UI language. */
export function useT() {
  const lang = useStudio((s) => s.prefs.lang);
  return (text) => translate(lang, text);
}

export const LANGUAGES = [
  ['en', 'English'],
  ['hi', 'हिन्दी'],
];
