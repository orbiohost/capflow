// Skills for the features of our own app that a model has a tool for but no idea of: the ready animations,
// social stickers, reel templates, Storage, voices, cutting out, tracking, the sound mix. The last one says where
// the user finds what no tool does. Written like those in own.js. A new feature in the app needs one here, or a
// line in ASKS of scripts/check-skills.js that shows it is found without.
export const FEATURES = [
  {
    id: 'animate-all', name: 'Animate everything the same way', category: 'craft', about: 'Ready-made entrances, exits and loops for many clips at once', on: ['high', 'lite', 'apps'],
    words: ['animate all', 'animate every', 'animate everything', 'animate the clips', 'animate the photos', 'animate the pictures', 'entrance animation', 'exit animation', 'ready animation', 'loop animation', 'animations to all', 'animation to every', 'sab clips animate', 'sab par animation', 'animation lagao', 'एनिमेशन लगाओ', 'सब एनिमेट'],
    text: `- One call of animate_clips with all clip_ids: in, loop, out, emphasis, and stagger for things that come one after another (0.08 to 0.15 s). Never set_keyframes for what a ready-made one does: it stays right when a clip is trimmed.
- One family for the whole video. Calm: "fadeUp" in, "fade" out. Social: "pop" or "slideUp" in, "popOut" out. Shops: "softPop" or "stamp" for the price only. Elegant: "blur" or "focus". Film: no entrance, loop "slowZoom" on photos.
- In 0.4 to 0.6 s, out a quarter shorter. A clip under 1.5 s gets an entrance only.
- A loop on one thing at a time, strength 0.3 to 0.6. Never on words that have to be read.
- Clips that fill the frame and follow each other: a transition between them instead of in and out, or black shows in the gap.
- Clips that already have an animation or keyframes keep it, unless the user wants all of them changed.`,
    lite: 'One call of ready_animation with clips "texts" or "videos" (or their names): comes_in "pop" or "fadeUp", goes_out "fade", the same for all; one_by_one 0.1 when they stand on screen together. always "slowZoom" only for photos. Give only the parts that were asked for.', liteTools: ['ready_animation'],
  },
  {
    id: 'social-stickers', name: 'Subscribe, follow, like, comment', category: 'social', about: 'The ready-made stickers of the Social tab', on: ['high', 'lite', 'apps'],
    words: ['subscribe', 'subscribe button', 'follow button', 'follow me', 'follow card', 'follow sticker', 'like button', 'like sticker', 'comment bubble', 'comment sticker', 'pinned comment', 'reply to a comment', 'save this post', 'share button', 'social sticker', 'social stickers', 'youtube end screen', 'end screen for', 'instagram handle', 'my handle', 'follower counter', 'link in bio', 'bell icon', 'subscribe karo', 'follow karo', 'सब्सक्राइब', 'फॉलो', '-delete the', '-remove the', '-move the', '-bigger', '-smaller', '-text to'],
    text: `- add_motion has them finished; don't build one from shapes and text, and look up at most the one you take. Subscribe: "subscribe", "subBell", "subCorner" (quiet, in the middle of a video), "subEnd" (the last 5 to 20 s, fills the frame). Follow: "follow" (card), "followSmall" (beside a face), "followMore" (end of a reel). "doubleTap" or "likeCount" for likes, "commentBubble", "replyComment" (top of an answer video), "savePost" for tips, "sharePost", "handleBar" for a credit, "tapHere", "partTwo", "orderNow" for shops.
- One at a time, two in a whole video. In a reel after the first good moment and at the end, never in the first 3 seconds. It stays 3 to 4 s.
- Name, handle and numbers are the user's: from the request, the design notes or get_brand_kit. Unknown: ask, or take a sticker that needs none. Never make up followers, likes or a viewer's comment.
- Place: transform y 0.15 to 0.25, not over a face or the captions; then move_into_safe_area for reels.
- Its colour follows the video, not the app's logo. A click sound only when the user wants sound: add_sfx "pop" as a call of its own afterwards, never inside batch_edit.`,
    lite: 'One add_graphic: kind subscribe, followMore, follow, likeCount, doubleTap, commentBubble, savePost, sharePost, tapHere, partTwo, orderNow or subEnd (end screen). Always give start and a duration of 4, never the whole video: middle = half its length minus 2, end = its length minus 4. place "bottom" unless the user says where. Fill in the name and handle the user gave; without one take subscribe, savePost or doubleTap. Never make up a number or a comment.', liteTools: ['add_graphic'],
  },
  {
    id: 'reel-template', name: 'Use a reel template', category: 'social', about: 'A finished design with the user\'s clips and words', on: ['high', 'lite', 'apps'],
    words: ['reel template', 'reel templates', 'trending template', 'trending reel', 'use a template', 'apply a template', 'ready made reel', 'ready-made reel', 'trending design', 'template lagao', 'template use karo', 'टेम्पलेट', 'ट्रेंडिंग रील'],
    text: `1. list_reel_templates: choose by what it is for and by how many clips or photos it needs, close to what the project has. The user named one: take that. Say which and why in one sentence.
2. add_reel_template once. It answers with its empty places and its words, with ids and comp_id.
3. Fill every place with replace_media and that comp_id, the best moment of each file, no file twice while there are others. Too few files: ask, or search_storage; never leave an empty place.
4. Change every example text with update_clip and comp_id: the user's facts, about as many letters as the example. A line with nothing true to say is removed.
5. Keep its times, music and movement: that is what makes it work. No own effects on top.
6. get_frames at each place: faces inside the frame, no example word left.
No template fits: say so and offer to build it, don't force one.`,
    lite: 'You can do this. 1. use_template: leave template out unless the user named one; it puts the user\'s own files in. 2. Its answer lists the example words: write all of them new with one template_words, short, in the language of the project, only facts that are in the project or the request; "" for a line with nothing true to say. Then it is finished: no other changes on top.', liteTools: ['use_template', 'template_words'],
  },
  {
    id: 'from-storage', name: 'Use my files from Storage', category: 'craft', about: 'Files the user keeps in Framity, also from other projects', on: ['high', 'apps'],
    words: ['from storage', 'from my storage', 'in my storage', 'my storage', 'from my files', 'my saved files', 'from my other project', 'from another project', 'file i uploaded', 'files i uploaded', 'my uploads', 'converted file', 'downloaded video', 'storage se', 'meri file', 'dusre project se', 'स्टोरेज', 'मेरी फाइल'],
    text: `- Look in the project's own media first (get_project): it may be there already.
- search_storage with one or two words of the file or folder name and the type; nothing found: once more with fewer words, then without words for the newest ones.
- One clear match: add_storage_file with place. Several: name the likely ones with their date and ask. Never guess between files of different people or products.
- place {} puts it at the end of the main row; on_top true for a logo, sticker or b-roll over speech; source_in and duration for only a part.
- It takes no more room: the project uses the same file. Don't look for a link and don't ask the user to upload it again.
- Not found: say which words you looked for, and that Import in the Media panel adds it.`,
  },
  {
    id: 'ai-voice', name: 'AI voice that sounds real', category: 'craft', about: 'Which voice, which mood, how fast, in which language', on: ['high', 'lite', 'editor', 'apps'],
    words: ['ai voice', 'voiceover', 'voice over', 'text to speech', 'narration', 'narrator', 'add a voice', 'hindi voice', 'voice in hindi', 'voice emotion', 'change the voice', 'another voice', 'sad voice', 'excited voice', 'voice mood', 'female voice', 'male voice', 'read this text', 'awaaz lagao', 'awaaz badlo', 'awaaz mein', 'आवाज़ लगाओ', 'आवाज़ बदलो', 'वॉइसओवर', '-mute', '-unmute', '-louder', '-quieter', '-delete the', '-remove the', '-move the'],
    text: `- It uses the user's credits: only when they asked for a voice. Write the whole script first, then one add_voiceover with all lines, one per sentence or scene, before titles and cuts are timed: each comes back with its start and length.
- Voice: shops and offers "veer" or "leo"; reels "zara" or "kiara"; apps "riya" or "ethan"; calm, health, homes "ananya"; news "vikram" or "james"; stories "mohan" or "henry"; else "asha" or "kabir". One voice in a video, two only for a dialogue.
- Mood: emotion and style once for all lines (offer: "excited" with "advert"; app: "confident" with "saas"; story: "calm" with "story"), and at one or two turning points in the text itself: "[excited] It is here!". strength 0.5; higher sounds acted.
- Speed 1.05 to 1.15 for reels, 0.9 to 0.95 for calm ones. About 2.5 words a second: a 20 s reel has 45 to 50 words.
- Hindi in Devanagari; in Hinglish the English words stay in Latin letters. Prices and short forms as they are said: "आठ सौ निन्यानवे रुपये", "W W W".
- A pause is a full stop, a comma or 0.4 s between lines, not dots.
- To change one: update_voiceover on that clip with only what is new; never delete it and make it again. Too flat: another seed first.
- Never the voice of a real person, and no promise the user didn't give.`,
    lite: 'New: use_tool "add_voiceover", args {"lines":[{"text":"…","start":0},{"text":"…"}],"voice":"asha","emotion":"MOOD","style":"STYLE"}: one line per sentence, Hindi in Devanagari. MOOD is one word, what the user asked for: "excited", "calm", "sad", or "friendly" when they said nothing. STYLE is one word: "advert" (offers, shops), "story", "news" or "reel" (all else). Voices: asha or kabir (warm), veer (promo), riya (apps), ananya (calm), vikram (news). Change one that is there: use_tool "update_voiceover", args {"clip_id":"a1","emotion":"calm"} with only what is new. Both cost credits: once, not twice.',
    plan: 'With a voice: one short sentence per scene, about 2.5 words a second, spoken words that add to the title instead of repeating it. Prices as they are said. The first sentence is the hook, the last one asks for one thing.',
  },
  {
    id: 'cut-out', name: 'Cut out a person or thing', category: 'craft', about: 'Background away, with an edge and a shadow that look right', on: ['high', 'apps'],
    words: ['cut out the person', 'cut out the product', 'cut out the photo', 'cut out this photo', 'cut out the man', 'cut out the woman', 'cut out the car', 'cut out the dog', 'cut me out', 'photo cutout', 'remove the background', 'remove background', 'background remove', 'background remover', 'without background', 'transparent background', 'isolate the', 'background hatao', 'background nikalo', 'बैकग्राउंड हटाओ'],
    text: `- A person in a video or photo: update_clip remove_background true. Free, tried first.
- A photo of a product, animal, car or fine hair: cut_out_photo with clip_id, 3 credits a photo; say so when there are several. The clip keeps its place and movement.
- Another thing in a video: track_video "cut_out" with 2 or 3 points well inside it, at a time where it is seen whole; look with get_frames at the start, middle and end, and call it again at the bad moment with a point in without. Trim the clip first: it takes minutes.
- A plain green or blue wall: update_clip green_screen, no AI.
- Then make it belong: the new background goes on the row below; colour temperature and brightness of the two alike; a soft shadow under a product (add_layer_effect "dropShadow", weak, 20 to 40 px soft).
- It stands on something or is cut by the edge of the frame; it doesn't float, unless that is the idea.
- Photo or plain colour behind it: calmer and darker or lighter than the subject.`,
  },
  {
    id: 'follow-object', name: 'Follow something, or blur a face', category: 'craft', about: 'Words that stick to a moving thing, hidden faces and number plates', on: ['high', 'lite', 'apps'],
    words: ['blur the face', 'blur a face', 'blur his face', 'blur her face', 'blur faces', 'hide the face', 'face blur', 'blur the number plate', 'number plate', 'license plate', 'censor', 'motion tracking', 'track the face', 'track the car', 'track the person', 'track the ball', 'track the object', 'follow the car', 'follow the person', 'follow the object', 'follow the ball', 'text follows', 'stick to the', 'chehra blur', 'chehra chupao', 'चेहरा', 'नंबर प्लेट'],
    text: `Trim or split to the part it is about first: tracking runs to the end of the clip and takes minutes.
**Words or a picture that follow**: get_frames to find the thing; track_video "point" with one point on it that has contrast (an edge, a logo, an eye), at a time where it is sharp. It makes a null. Then set_layer parent of the title: that null, placed beside the thing, not on it. It comes nearer or turns: "two_points".
**Hide a face**: 1. the same file once more on top with add_media_clip (on_top, the same start, source_in and duration, volume 0). 2. track_video "face_mask" on that upper clip. 3. add_layer_effect "mosaic" (15 to 20 blocks) or "gaussianBlur" (60 or more) on it. 4. set_mask with its mask_id: expansion 25, feather 15.
**Number plate or screen**: the same with set_mask around it and track_video "mask"; to put a picture on it, "corner_pin" with its four corners.
Check with get_frames at five moments. It slips: call it again at the moment it goes wrong. For privacy one bad frame is too many: tell the user to watch it once in full before they post it.`,
    lite: 'Hiding a face: one call of hide_face with the videos the user means; "the last clip" is the last video of the main row. It does everything and says when it did not work: believe it, and tell the user. Never blur a whole clip in place of a face. Anything else that has to be followed or hidden (a number plate, a logo, words that stick to a thing): change nothing and answer only TOO_HARD.', liteTools: ['hide_face'],
  },
  {
    id: 'sound-mix', name: 'Sound mix', category: 'craft', about: 'A clear voice with music under it, nothing too loud', on: ['high', 'lite', 'editor', 'apps'],
    words: ['mix the audio', 'mix the sound', 'audio mix', 'sound mix', 'audio levels', 'balance the sound', 'balance the audio', 'music under the voice', 'music under voice', 'lower the music when', 'music too loud', 'can\'t hear the voice', 'cannot hear the voice', 'voice is too quiet', 'voice not clear', 'ducking', 'even out the volume', 'same volume', 'awaaz sunai nahi', 'awaaz dab', 'music zyada tez', 'आवाज़ सुनाई', 'म्यूज़िक तेज़'],
    text: `All of it is update_clip audio, in one batch_edit. The voice decides, everything else goes round it.
- Voice: role "voice", volume 1, enhance_voice true, denoise only when there is noise. All speakers equally loud. Muffled: eq mid 2, high 3, low -3.
- Music: role "music", duck true: it goes down by itself while someone speaks, so no keyframes for it. Volume 0.35 to 0.5; eq mid -3 makes room for the voice. fade_in 0.3, fade_out 1.5.
- Effects: role "sfx", 0.4 to 0.7, never on an important word. Sound of the place: role "ambience", 0.15 to 0.3.
- Clips with nothing to say (b-roll, screen recordings): volume 0.
- Cuts that click: fade_in and fade_out 0.03 on both sides.
- review_video afterwards measures the loudness. Too quiet everywhere: raise the voice first, then the others by as much.
- Only one thing is too loud: change that one and leave the rest.`,
    plan: 'Speech first: music is quiet under every spoken scene and only full in scenes without words. No sound effect on an important word. Clips whose own sound says nothing are silent.',
    lite: 'Voice and music together: one call of mix_sound with the clips in which someone speaks (a voice, or a video of a person talking) and the music clips. It sets loudness, clear voice and quieter music while someone speaks. Only one thing too loud or too quiet and no voice in the video: sound, volume 0.5 or 1.5, only on that one.', liteTools: ['mix_sound', 'sound'],
  },
  {
    id: 'app-places', name: 'Where it is in the app', category: 'craft', about: 'What only the user can do, and where the button is: converting, recording, sharing, comments, links, export', on: ['high', 'lite', 'apps'],
    words: ['convert to mp4', 'to mp4', 'mov to mp4', 'to mp3', 'convert this file', 'convert the file', 'convert the video to', 'compress the video', 'compress this video', 'file smaller', 'file size', 'record my screen', 'record the screen', 'record myself', 'record my voice', 'record my webcam', 'record with the webcam', 'share this project', 'share the project', 'share my project', 'share with my', 'invite my', 'work together', 'leave a comment for', 'comments from my client', 'download this instagram', 'download this youtube', 'video from a link', 'video from this link', 'import from instagram', 'import from youtube', 'export the video', 'export this video', 'download the video', 'download my video', 'save as mp4', 'video export karo', 'video download karo', 'project share karo', 'screen record karo', 'file chhoti', 'एक्सपोर्ट', 'डाउनलोड करो', 'स्क्रीन रिकॉर्ड'],
    text: `No tool here does these; the user does them in the app. Change nothing in the project for them. Say in one or two sentences where it is. If you do have a tool for one of them, use it instead.
- Another format, or a smaller file to edit with: Media panel, the arrow beside Import, Convert and import. Without a project: Media converter, under Tools on the home page.
- A finished video as a file: the Export button at the top right. A smaller one: a lower resolution there.
- Record screen, camera or voice: the Record panel (on a computer: Window menu, Record).
- Work together or let somebody watch: File menu, Share. Only the owner of a project can do it. Remarks: the Comments panel.
- A video from a link: "Import from link" in the Media panel. Only some accounts have it; else download it where it is from and import the file. Only the user's own videos, or with permission.
The rest of the request is done as usual.`,
    lite: 'You can\'t do this yourself: change nothing for it, start with CANNOT, and say where it is. Another format or a smaller file: Media panel, arrow beside Import, "Convert and import". Finished video: Export, top right. Record screen, camera or voice: Record panel. Share: File menu, Share. Remarks: Comments panel. Video from a link: "Import from link" in the Media panel (only some accounts have it).',
  },
];
