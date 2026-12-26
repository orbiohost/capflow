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
  'Captions': 'कैप्शन', 'Motion': 'मोशन', 'Record': 'रिकॉर्ड', 'AI tools': 'AI टूल्स', 'Overlays': 'ओवरले', 'Properties': 'प्रॉपर्टीज़',
  'Import': 'इम्पोर्ट', 'Convert and import': 'बदलकर इम्पोर्ट करें', 'Adds your files as they are': 'फ़ाइलें जैसी हैं वैसी जोड़ता है', 'Changes format, size or quality first. Only the converted file is kept in the project': 'पहले फ़ॉर्मेट, साइज़ या क्वालिटी बदलता है। प्रोजेक्ट में सिर्फ़ बदली हुई फ़ाइल रहती है', 'Import, or convert first': 'इम्पोर्ट करें, या पहले बदलें', 'or convert files first': 'या पहले फ़ाइलें बदलें', 'Search': 'खोजें', 'Folder': 'फ़ोल्डर', 'All': 'सभी', 'New folder': 'नया फ़ोल्डर', 'Sort': 'क्रम', 'Name': 'नाम', 'Date': 'तारीख़', 'Duration': 'अवधि', 'Size': 'साइज़',
  'Drop files here or click to import': 'फ़ाइलें यहाँ छोड़ें या इम्पोर्ट के लिए क्लिक करें', 'Optimize for smooth playback': 'स्मूद प्लेबैक के लिए ऑप्टिमाइज़ करें', 'Add to timeline': 'टाइमलाइन में जोड़ें',
  'Add text': 'टेक्स्ट जोड़ें', 'Title templates': 'टाइटल टेम्पलेट', 'Emoji': 'इमोजी', 'Shapes': 'आकृतियाँ', 'Social': 'सोशल', 'Import PNG / GIF / Lottie': 'PNG / GIF / Lottie इम्पोर्ट करें',
  'Music': 'संगीत', 'Sound effects': 'साउंड इफ़ेक्ट', 'Voiceover': 'वॉइसओवर', 'Apply to all cuts': 'सभी कट पर लगाएँ', 'Adjustment layer': 'एडजस्टमेंट लेयर',
  // the Assistant panel
  'Assistant': 'असिस्टेंट', 'Ask the Assistant': 'असिस्टेंट से कहें', 'What should change?': 'क्या बदलना है?', 'Say it in your own words. Select a clip first to talk about that one.': 'अपने शब्दों में बताएँ। किसी एक क्लिप के लिए पहले उसे चुनें।',
  'Try again': 'फिर कोशिश करें', 'left': 'बाकी', 'See the plans': 'प्लान देखें', 'Do it with Lune High': 'Lune High से करें', 'paid plans': 'पेड प्लान में', 'AI model': 'AI मॉडल', 'Undo all of this': 'यह सब पहले जैसा करें',
  'Saving your project': 'आपका प्रोजेक्ट सेव हो रहा है', 'Ideas': 'सुझाव', 'Not about': 'इसे हटाएँ:', 'Listening…': 'सुन रहा हूँ…',
  'Make the price bigger…': 'कीमत बड़ी करो…', 'Auto': 'ऑटो', 'Lune Lite': 'Lune Lite', 'Lune High': 'Lune High',
  'The right one for each request': 'हर अनुरोध के लिए सही तरीका', 'Everyday changes, uses the fewest credits': 'रोज़ के बदलाव, सबसे कम क्रेडिट', 'Large or difficult changes. It looks at the picture and uses more credits': 'बड़े या मुश्किल बदलाव। यह तस्वीर भी देखता है और ज़्यादा क्रेडिट लेता है',
  'Lune Lite usually takes 1 to 5 credits, Lune High 15 to 40.': 'Lune Lite में आमतौर पर 1 से 5 क्रेडिट लगते हैं, Lune High में 15 से 40।', 'A change usually takes 1 to 5 credits.': 'एक बदलाव में आमतौर पर 1 से 5 क्रेडिट लगते हैं।', 'It asks before it uses more than': 'इससे ज़्यादा लगने से पहले यह पूछता है:', 'New conversation': 'नई बातचीत', 'Stop recording': 'रिकॉर्डिंग रोकें', 'Speak instead of typing': 'लिखने के बजाय बोलें',
  'Send': 'भेजें', 'Show less': 'कम दिखाएँ', 'changes': 'बदलाव', 'Show it': 'दिखाएँ',
  'Working on it': 'काम चल रहा है', 'Looking at your video': 'आपका वीडियो देख रहा हूँ', 'Go on': 'जारी रखें', 'Stop here': 'यहीं रोकें',
  'This is a bigger change. So far it has used': 'यह बड़ा बदलाव है। अब तक लगे', 'To finish it may take up to': 'पूरा करने में ज़्यादा से ज़्यादा', 'in total.': 'लग सकते हैं।', 'credit': 'क्रेडिट',
  'credits': 'क्रेडिट', 'Undone': 'पहले जैसा कर दिया', 'Free': 'मुफ़्त', 'Undo does not give credits back': 'पहले जैसा करने पर क्रेडिट वापस नहीं मिलते',
  'Make the titles bigger and bolder': 'टाइटल बड़े और मोटे करो', 'Cut the pauses and add small zooms': 'रुकावटें काटो और हल्का ज़ूम जोड़ो', 'Give every cut a smooth transition': 'हर कट पर स्मूद ट्रांज़िशन लगाओ', 'Calmer music, a little quieter': 'शांत संगीत, थोड़ा धीमा',
  'Make this bigger and bolder': 'इसे बड़ा और मोटा करो', 'Animate this letter by letter': 'इसे एक-एक अक्षर करके लाओ', 'Give this a glow': 'इसमें चमक जोड़ो', 'Write this shorter': 'इसे छोटा लिखो',
  'Add a slow zoom to this': 'इसमें धीमा ज़ूम जोड़ो', 'Give this a warm film look': 'इसे गर्म फ़िल्मी रंग दो', 'Put this in slow motion': 'इसे स्लो मोशन में करो', 'Blur the background of this': 'इसका बैकग्राउंड धुंधला करो',
  'Make this quieter': 'इसे धीमा करो', 'Fade this in and out': 'इसे धीरे-धीरे शुरू और खत्म करो', 'Lower this when someone speaks': 'कोई बोले तो इसे धीमा करो', 'Make this bounce in': 'इसे उछलते हुए लाओ',
  'Let this move a little all the time': 'इसे लगातार थोड़ा हिलाते रहो', 'Give this a soft shadow': 'इसे हल्की छाया दो', 'Make the captions bigger': 'कैप्शन बड़े करो', 'Highlight the important words': 'ज़रूरी शब्द हाइलाइट करो',
  'Move the captions higher': 'कैप्शन ऊपर करो', 'Make everything in here move in one after the other': 'यहाँ सब कुछ एक के बाद एक लाओ', 'Give this composition a cleaner look': 'इस कंपोज़िशन को साफ़ लुक दो', 'Change the colours in here to match the video': 'यहाँ के रंग वीडियो से मिलाओ',
  // the Sound panel
  'Sound': 'साउंड', 'Code': 'कोड', 'Sound from code': 'कोड से साउंड', 'Text to voice': 'टेक्स्ट से आवाज़', 'Changing': 'बदल रहे हैं', 'Replace sound': 'साउंड बदलें',
  'Listen': 'सुनें', 'Write': 'लिखें', 'Making the voice': 'आवाज़ बन रही है', 'Waking up the voice': 'आवाज़ शुरू हो रही है', 'caption lines are spoken now': 'कैप्शन लाइनें अब बोली जाती हैं',
  'The captions have no words yet': 'कैप्शन में अभी शब्द नहीं हैं', 'caption lines, each at its own time': 'कैप्शन लाइनें, हर एक अपने समय पर', 'Write instead': 'खुद लिखें',
  'Type or paste what to say, in any language…': 'जो बोलना है वह लिखें या पेस्ट करें, किसी भी भाषा में…', 'What to say': 'क्या बोलना है', 'characters': 'अक्षर',
  'about': 'लगभग', 'credits left': 'क्रेडिट बाकी', 'Select a text layer first': 'पहले कोई टेक्स्ट लेयर चुनें', 'Use selected text': 'चुना हुआ टेक्स्ट लें',
  'This project has no captions yet': 'इस प्रोजेक्ट में अभी कैप्शन नहीं हैं', 'Use all captions': 'सभी कैप्शन लें', 'Longer than their caption': 'अपने कैप्शन से लंबी',
  'AI voice': 'AI आवाज़', 'Show voices': 'आवाज़ें दिखाएँ', 'Women': 'महिला', 'Men': 'पुरुष', 'Indian': 'भारतीय', 'How to say it': 'कैसे बोलें',
  'Cut out a photo': 'फ़ोटो का बैकग्राउंड हटाएँ', 'Cut out': 'हटाएँ', 'Put background back': 'बैकग्राउंड वापस लाएँ',
  'Emotion': 'भाव', 'Style': 'शैली', 'Strength': 'असर', 'In your own words, like: telling a secret': 'अपने शब्दों में, जैसे: राज़ बताते हुए', 'How to say it, in your own words': 'कैसे बोलें, अपने शब्दों में',
  'To change it in the middle, write it in the text:': 'बीच में बदलने के लिए टेक्स्ट में लिखें:', 'Another take': 'एक और टेक',
  'Reads the same text in another way. Uses credits like a new voice.': 'वही टेक्स्ट दूसरे ढंग से बोलता है। नई आवाज़ जितने क्रेडिट लगते हैं।',
  'Happy': 'खुश', 'Excited': 'उत्साहित', 'Energetic': 'जोशीला', 'Playful': 'चंचल', 'Friendly': 'दोस्ताना', 'Loving': 'प्यार भरा', 'Proud': 'गर्व', 'Hopeful': 'उम्मीद भरा',
  'Grateful': 'आभारी', 'Surprised': 'हैरान', 'Curious': 'जिज्ञासु', 'Confident': 'आत्मविश्वासी', 'Serious': 'गंभीर', 'Sleepy': 'उनींदा', 'Sad': 'उदास', 'Disappointed': 'निराश',
  'Worried': 'चिंतित', 'Scared': 'डरा हुआ', 'Angry': 'गुस्सा', 'Annoyed': 'चिढ़ा हुआ', 'Sarcastic': 'व्यंग्य', 'Mysterious': 'रहस्यमय', 'Dramatic': 'नाटकीय', 'Urgent': 'ज़रूरी', 'Whisper': 'फुसफुसाहट',
  'Conversation': 'बातचीत', 'Reel': 'रील', 'Promo': 'प्रोमो', 'App or software': 'ऐप या सॉफ़्टवेयर', 'Cool': 'कूल', 'Film trailer': 'फ़िल्म ट्रेलर', 'Podcast': 'पॉडकास्ट', 'Audiobook': 'ऑडियोबुक',
  'Tutorial': 'ट्यूटोरियल', 'Customer support': 'कस्टमर सपोर्ट', 'Meditation': 'ध्यान', 'Sports': 'खेल',
  'Text to voice is not available right now.': 'टेक्स्ट से आवाज़ अभी उपलब्ध नहीं है।',
  'Not enough credits for this text.': 'इस टेक्स्ट के लिए क्रेडिट कम हैं।', 'Get more credits': 'और क्रेडिट लें', 'Listen and Add use your credits once for the same text. Tell your viewers when a voice is made by AI.': 'एक ही टेक्स्ट के लिए सुनना और जोड़ना, दोनों मिलाकर क्रेडिट एक बार लगते हैं। आवाज़ AI की हो तो दर्शकों को बताएँ।',
  'Normal': 'सामान्य', 'Calm': 'शांत', 'News': 'समाचार', 'Story': 'कहानी', 'Advert': 'विज्ञापन', 'Warm young woman': 'स्नेही युवती',
  'Calm young man': 'शांत युवक', 'Bright young woman': 'चहकती युवती', 'Deep-voiced man': 'भारी आवाज़ वाला पुरुष', 'Cheerful young woman': 'खुशमिज़ाज युवती',
  'Friendly young man': 'मिलनसार युवक', 'Soothing young woman': 'सुकून देने वाली युवती', 'News anchor': 'समाचार एंकर', 'Businesswoman, Indian English': 'बिज़नेस महिला, भारतीय अंग्रेज़ी',
  'Relaxed man, Indian English': 'सहज पुरुष, भारतीय अंग्रेज़ी', 'Caring older woman': 'ममता भरी बड़ी महिला', 'Elderly storyteller': 'बुज़ुर्ग कहानीकार',
  'Warm, gentle American woman': 'स्नेही, कोमल अमेरिकी महिला', 'British newsreader': 'ब्रिटिश समाचार वाचक', 'Elegant British woman': 'शालीन ब्रिटिश महिला', 'Casual American man': 'सहज अमेरिकी पुरुष',
  'Husky reel creator': 'भारी आवाज़ वाली रील क्रिएटर', 'Clear app explainer': 'साफ़ समझाने वाली', 'Startup founder': 'स्टार्टअप फ़ाउंडर', 'Playful trendsetter': 'चंचल ट्रेंडसेटर', 'Radio jockey': 'रेडियो जॉकी',
  'Fitness coach': 'फ़िटनेस कोच', 'Cool and laid-back': 'कूल और बेफ़िक्र', 'Friendly American woman': 'मिलनसार अमेरिकी महिला', 'Modern tech advert': 'आधुनिक टेक विज्ञापन', 'Sleek and cool': 'स्टाइलिश और कूल',
  'Upbeat promo': 'उत्साही प्रोमो', 'Sports commentator': 'खेल कमेंटेटर', 'Podcast host': 'पॉडकास्ट होस्ट', 'Bold promo announcer': 'दमदार प्रोमो आवाज़', 'Pitch': 'पिच', 'Normal speed and pitch': 'सामान्य गति और पिच',
  'Kind elderly woman': 'दयालु बुज़ुर्ग महिला', 'Elderly British narrator': 'बुज़ुर्ग ब्रिटिश वाचक', 'Your audio': 'आपका ऑडियो', 'Import music or audio': 'संगीत या ऑडियो इम्पोर्ट करें',
  'To the end of the video': 'वीडियो के अंत तक', 'Lower the music when someone speaks': 'कोई बोले तो संगीत धीमा करें', 'Do this for all music in the video': 'वीडियो के सारे संगीत पर लगाएँ',
  'Put the loudest moment on the playhead': 'सबसे तेज़ पल को प्लेहेड पर रखें', 'So a hit lands exactly on a cut': 'ताकि आवाज़ ठीक कट पर पड़े', 'What the kit can do': 'किट क्या कर सकता है',
  'Variation': 'रूप', 'New': 'नया', 'Another run of the same code: noise and kit.random() come out differently': 'वही कोड फिर से: शोर और kit.random() अलग आएँगे',
  'Sound effect': 'साउंड इफ़ेक्ट', 'Ambience': 'माहौल', 'Length': 'लंबाई', 'Change and make again': 'बदलकर फिर बनाएँ',
  // the cut between two clips (phones)
  'Transition': 'ट्रांज़िशन', 'Add transition': 'ट्रांज़िशन जोड़ें', 'Between two clips': 'दो क्लिप के बीच', 'Remove': 'हटाएँ',
  // inspector
  'Video': 'वीडियो', 'Animation': 'एनिमेशन', 'Speed': 'गति', 'Mask': 'मास्क', 'Position': 'स्थिति', 'Scale': 'स्केल', 'Rotation': 'घुमाव', 'Anchor point': 'एंकर पॉइंट', 'Transform': 'ट्रांसफ़ॉर्म', 'Advanced': 'एडवांस्ड', 'Opacity': 'अपारदर्शिता',
  'Flip horizontal': 'क्षैतिज पलटें', 'Flip vertical': 'ऊर्ध्वाधर पलटें', 'Crop': 'क्रॉप', 'Blend mode': 'ब्लेंड मोड', 'Background': 'बैकग्राउंड', 'Volume': 'वॉल्यूम',
  'Fade in': 'फ़ेड इन', 'Fade out': 'फ़ेड आउट', 'Reverse': 'उल्टा', 'Freeze frame': 'फ़्रीज़ फ़्रेम', 'Brightness': 'चमक', 'Contrast': 'कंट्रास्ट', 'Saturation': 'संतृप्ति',
  'Exposure': 'एक्सपोज़र', 'Highlights': 'हाइलाइट्स', 'Shadows': 'छाया', 'Temperature': 'तापमान', 'Tint': 'टिंट', 'Vibrance': 'वाइब्रेंस', 'Sharpness': 'शार्पनेस', 'Vignette': 'विनेट',
  'Auto colour': 'ऑटो कलर', 'Auto enhance': 'ऑटो एन्हांस', 'Copy colour': 'रंग कॉपी करें', 'Paste colour': 'रंग पेस्ट करें', 'Reset': 'रीसेट', 'Nothing selected': 'कुछ चयनित नहीं',
  'Select a clip on the timeline to edit it.': 'संपादित करने के लिए टाइमलाइन पर क्लिप चुनें।', 'Project settings': 'प्रोजेक्ट सेटिंग्स', 'Keyframes': 'कीफ़्रेम', 'Copy keyframes': 'कीफ़्रेम कॉपी करें', 'Paste keyframes': 'कीफ़्रेम पेस्ट करें',
  // text panels
  'Stroke, shadow, background': 'आउटलाइन, छाया, बैकग्राउंड', 'Spacing and box': 'दूरी और बॉक्स', 'In and out': 'शुरुआत और अंत', 'Add': 'जोड़ें', 'Add modifier': 'मॉडिफ़ायर जोड़ें', 'Text box': 'टेक्स्ट बॉक्स', 'Fade': 'फ़ेड', 'Rounded corners': 'गोल कोने', 'Canvas background': 'कैनवास बैकग्राउंड', 'Pan & zoom': 'पैन और ज़ूम',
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
  // Properties and Effect Controls
  'All values': 'सभी वैल्यू', 'No effects yet': 'अभी कोई इफ़ेक्ट नहीं', 'Clear': 'साफ़ करें', 'In': 'इन', 'Out': 'आउट', 'Mix': 'मिक्स', 'Type': 'प्रकार', 'Voice': 'आवाज़',
  'Audio type': 'ऑडियो का प्रकार', 'Auto-match loudness': 'आवाज़ का स्तर अपने आप मिलाएँ', 'Equalizer': 'इक्वलाइज़र', 'Colour Wheels': 'कलर व्हील',
  'Bullets and numbers, text on a path': 'बुलेट और नंबर, पाथ पर टेक्स्ट', 'Ready-made moves: zoom, pan, pop, shake': 'तैयार मूवमेंट: ज़ूम, पैन, पॉप, शेक',
  // the effects library's categories and views
  'Favourites': 'पसंदीदा', 'Recent': 'हाल के', 'Search effects': 'इफ़ेक्ट खोजें', 'Trending': 'ट्रेंडिंग', 'Blur & focus': 'ब्लर और फ़ोकस', 'Distort & warp': 'डिस्टॉर्ट और वार्प', 'Stylize & art': 'स्टाइल और आर्ट', 'Colour FX': 'कलर इफ़ेक्ट',
  'Retro & film': 'रेट्रो और फ़िल्म', 'Light & glow': 'लाइट और ग्लो', 'Motion & beat': 'मोशन और बीट', 'Keying & matte': 'कीइंग और मैट', 'Behaviours': 'बिहेवियर',
  'View': 'व्यू', 'Thumbnails': 'थंबनेल', 'Small list': 'छोटी सूची', 'List with details': 'जानकारी वाली सूची', 'Ctrl + click: open or close every category': 'Ctrl + क्लिक: सभी श्रेणियाँ खोलें या बंद करें',
  'Graphics engine': 'ग्राफ़िक्स इंजन', 'Now': 'अभी',
  // transitions
  'Search transitions': 'ट्रांज़िशन खोजें', 'Add a matching sound': 'मेल खाता साउंड जोड़ें', 'Its loudest moment lands on the cut': 'इसका सबसे तेज़ पल कट पर आता है', 'Click to add, or drag it onto a clip': 'जोड़ने के लिए क्लिक करें, या क्लिप पर खींचें',
  'No transition found. Try a word like glass, particles or wipe.': 'कोई ट्रांज़िशन नहीं मिला। glass, particles या wipe जैसा शब्द आज़माएँ।',
  '2027 trends': '2027 के ट्रेंड', '2026 trends': '2026 के ट्रेंड', 'App & SaaS': 'ऐप और SaaS', 'Liquid & glass': 'लिक्विड और ग्लास', 'Particles': 'पार्टिकल', '3D space': '3D स्पेस', 'Light & energy': 'लाइट और एनर्जी',
  'Cinema & lens': 'सिनेमा और लेंस', 'Digital & AI': 'डिजिटल और AI', 'Art & craft': 'आर्ट और क्राफ़्ट', 'Nature': 'प्रकृति',
  // the sound effects library
  'Search sounds': 'साउंड खोजें', 'Click a sound to add it at the playhead.': 'प्लेहेड पर जोड़ने के लिए साउंड पर क्लिक करें।', 'Popular': 'लोकप्रिय', 'For app & product videos': 'ऐप और प्रोडक्ट वीडियो के लिए',
  'Whooshes': 'वूश', 'Hits & impacts': 'हिट और इम्पैक्ट', 'Risers & build-ups': 'राइज़र और बिल्ड-अप', 'App & interface': 'ऐप और इंटरफ़ेस', 'Success & alerts': 'सफलता और अलर्ट', 'Typing & writing': 'टाइपिंग और लिखना',
  'Pops & cartoon': 'पॉप और कार्टून', 'Shine & reveal': 'चमक और रिवील', 'Tech & glitch': 'टेक और ग्लिच', 'Everyday': 'रोज़मर्रा',
  'Add to Favourites': 'पसंदीदा में जोड़ें', 'Remove from Favourites': 'पसंदीदा से हटाएँ', 'No sound found. Try a word like click, whoosh or bell.': 'कोई साउंड नहीं मिला। click, whoosh या bell जैसा शब्द आज़माएँ।',
  'Save its whole animation as a preset': 'इसका पूरा एनिमेशन प्रीसेट के रूप में सेव करें',
  'Every value of the clip, to animate with a stopwatch. To just change them, use Properties.': 'क्लिप की हर वैल्यू, जिसे स्टॉपवॉच से एनिमेट कर सकते हैं। सिर्फ़ बदलने के लिए प्रॉपर्टीज़ इस्तेमाल करें।',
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
