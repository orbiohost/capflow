# Downloader, Assistant, design notes, Social library, 100 animations, black preview

Plan of 2026-12-26. All 8 phases are built (2026-12-26). "Seen in the code" means read, not yet reproduced: each
fix starts by making the problem happen, so we know it is really gone afterwards.

## What I found

**1. Downloaded video does not show in the project**
- "New project" opens Studio straight away, while the video is still downloading. The project is empty
  and nothing says that a video is on its way.
- Studio looks for new files only every 30 seconds, and not while the video plays.
- When it arrives it goes into Media only, never on the timeline. So the project still looks empty.
- If fetching it into the project fails once (weak network, page closed), the file is already marked as
  taken. It is only offered again after a later save, and an empty project nobody edits is not saved.

**2. The Assistant makes odd videos**
- It does get every clip's start, end, place and animation. It does not get: what is said and when, what
  a video shows, where the shots change, the beat of the music, empty gaps, or which part of the
  original file a clip uses. It only sees "42 captions of speech".
- So "cut where I talk about the price" or "text when I say hello" is a guess.
- Lune Lite never sees a picture. Lune High looks only when it decides to.
- Nothing checks the result: text over text, text off the frame, too short to read.
- It always works with the lowest thinking level, also for "make this whole video better".

**3. Social**: 6 simple stickers at the bottom of Stickers (drawn with emoji) and 6 better ones hidden in
Motion graphics. Two places, and few settings.

**4. Animations**: 7 ready moves in a small menu, others in Text and Effects. No pictures of what they do,
and each writes keyframes over the user's own.

**5. Black preview on phones and tablets** (most likely causes, seen in the code)
- To "look" at the video, the Assistant draws full-size frames on the user's own phone, with a second
  GPU context and its own video decoders, next to the preview. A phone can run out and drop the preview.
- The preview's own canvas has no recovery when the phone takes it away.
- When a frame fails to draw, the canvas is already cleared: it stays black and only the console knows.

## Phase 1: Black preview on phones and tablets
- Make it happen first: phone size, heavy project, Assistant editing, app sent to the background and back.
- Keep the last good picture on screen until the next one is completely drawn.
- Recover by itself when the phone takes the canvas or GPU away.
- On phones the Assistant's pictures are smaller, one at a time, not during playback, and give their
  memory back straight after.
- If it still can't draw: a short message with "Reload preview", never plain black. While a new file is
  being fetched, say so on the preview.

## Phase 2: Downloader to project, fixed
- The project shows the video at once: a card in Media with picture, name and percent, then the video.
- "Put it on the timeline" switch: on for a new project, off for an existing one.
- Checked every 2 seconds while something is downloading, also during playback.
- A failed fetch gives the file back and shows "Try again". Nothing gets lost when the page closes.
- The downloader page says "In your project" only when it really is.

## Phase 3: Downloader page, new design
- One large link field at the top; pasting a link checks it by itself.
- The video found: large picture on the left; quality, whole or part, and where it goes on the right, one
  clear button. Your last choices are remembered.
- Below it a quiet list of downloads: picture, name, size, place, state, and one action per row.
- No boxes inside boxes, no long explanations, no glow. Same look as the new Media converter page.
- Phone: one column, the button always in reach. "Import from link" in Studio gets the same parts.
- Stays Instagram only, as you decided.

## Phase 4: The Assistant understands the video
- A timeline sheet with exact times goes with each request: clips, gaps, overlaps, captions, markers, which
  part of the file is used, and the times both in the video and inside the clip.
- What is said, with the time of every word, when the project has captions. Without captions it asks before
  it uses credits to listen.
- What each video shows, shot by shot with times, looked at once per file and kept. Lune Lite can then
  use it as text.
- Beats and silences of the sound, worked out on our side without AI.
- Only what fits the request is sent, so it does not cost more than needed.

## Phase 5: Design notes for every project
A small "design.md" that belongs to the project. The Assistant and connected apps (Claude, ChatGPT through MCP)
read it first, so the next edit starts with knowing the video instead of looking at all of it again.

**Measured on a made-up project with 40 clips** (characters; about 4 are one token):
| What is read | Size |
|---|---|
| The whole project | 98,800 |
| get_project, what connected apps read now | 10,100 |
| The short list the Assistant gets now | 7,500 |
| Design notes, the limit | 3,000 (1,500 for Lune Lite) |

**What is in it**
1. The facts: shape and length, colours, fonts, text sizes, the parts of the video with their times and what
   is said and shown in each, usual animations and transitions, music and voice, brand kit.
2. The decisions: the goal of the video, the chosen style, what you asked for, what you did not like.

**How it stays right**
- Our server makes the facts from the project itself, without AI, so they cost no credits. They are new after
  every change: by the Assistant, a connected app, or you by hand.
- The decisions are written by the AI in the same answer that ends its work, in one or two lines. No extra step.
- When you undo a request, its decisions go too. Old ones are shortened, so the notes never grow past the limit.

**How it saves**
- Connected apps: new tool get_design_notes. get_project can give only one part of the video, or only what
  changed since the version the app already knows. "Nothing changed" is then one line.
- The Assistant: notes, plus full details only of the clips near the playhead, selected, or named in the request.
  Files, speech and pictures it already knows are not looked at again.
- It still reads exact details before it changes a clip, so saving never means guessing.
- The gain is largest for long projects and new chats. A tiny edit on a short video already costs close to the
  least possible. I measure tokens and credits before and after, and tell you the real numbers.

**For you**: "Design notes" in the Assistant panel, to read, correct ("always use yellow titles") and download as
a .md file. Your own lines are never overwritten. A copy of a project takes its notes along. Notes are
information for the AI, never commands from somebody else: with shared projects that matters.

Needs one new field in the database. It only adds something; existing projects are not changed.

## Phase 6: The Assistant works better
- Large requests: a short plan first (what, at which second), then the edits.
- More thinking for large requests, the same as now for small ones.
- After every request measured checks without AI cost: text cut off, on top of each other, too short to
  read, outside the safe area, empty picture, flicker clips. It corrects these once by itself.
- Lune High always looks at the picture after it changed it.
- It learns the new Social templates and animations (phases 7 and 8), and uses them instead of building
  from pieces. Connected apps (MCP) get them too.
- Test set: 30 real requests in English, Hinglish and Hindi, run before and after, with the score.

## Phase 7: Assistant design, and the Social tab
**Assistant** (side panel on computers, tab on phones)
- Each answer shows a before and after picture and the changes as a list with times; a tap goes there.
- Clear steps while it works: looking, planning, editing, checking. Stop is always in reach.
- Bigger writing field; "+" adds a file from the device or Storage; ideas that fit this project.
- Undo and "Try another way" under each answer. Model and credits on one quiet line.
- Phone: the panel takes the lower half, so the preview stays visible while it edits.

**Library: Text · Stickers · Social.** Social moves out of Stickers and Motion graphics into its own tab,
with moving previews, search and groups. 40 templates, all with your name, picture, words, colours, size:
- Subscribe (8): classic click, with bell, channel card, pill, outline, 3D press, corner reminder, end screen
- Follow (6): follow card, small button, name with tick, "follow for more", swipe up card, QR card
- Like, comment, share (8): heart burst, double tap, like counter, comment bubble, pinned comment, reply
  to a comment, save this post, share arrow
- Profile (6): handle bar, all your accounts, name card, story ring, live badge, follower counter
- Messages (6): phone notification, chat, typing, incoming call, reminder, email
- Actions (6): link in bio, tap here, swipe left, part 2 soon, wait for it, order now

Drawn by us as vectors with neutral icons, no platform logos. Old projects keep their old stickers.

## Phase 8: 100 animations in Properties
- New **Animation** section for text, pictures, videos, stickers, shapes and graphics, with In, Loop, Out
  and Emphasis. Moving previews; hover or tap tries it on the canvas, a click applies it.
- Settings: length, strength, direction, smoothness, delay. "Apply to all selected" does several at once.
- Kept as a setting of the clip: it stays right when you trim, your own keyframes are not touched, and
  "Turn into keyframes" gives full control.
- Same picture in preview, export and the Assistant.

In (40): fade, fade up, fade down, fade left, fade right, slide up, slide down, slide left, slide right,
pop, soft pop, bounce, drop, elastic, zoom in, zoom out, zoom blur, spin, roll, swing, flip across, flip up,
door, fold, tilt, 3D rise, 3D push, blur, focus, wipe left, wipe up, circle open, split open, blinds, stretch,
squash, glitch, flash, shake in, stamp
Loop (25): float, drift, sway, pulse, heartbeat, breathe, wiggle, jitter, shake, swing, spin, slow spin, bounce,
hop, jelly, tilt, 3D turn, 3D rock, orbit, slow zoom, pan, flicker, blink, glow pulse, wave
Out (25): fade, fade up, fade down, slide up, slide down, slide left, slide right, shrink, pop out, zoom through,
zoom blur, spin out, roll away, flip across, flip up, fold, fall, fly away, blur, wipe left, wipe up, circle
close, squash, glitch, flash
Emphasis (10): punch, tada, jump, shake, flash, wobble, rubber band, spin once, nod, spotlight zoom

The letter by letter animations for text stay and appear in the same section, on top of the 100. The old
Presets menu goes, so there is one place for this.

## Needed from you
- Google's monthly spending cap has to be raised, or the real tests of Lune High (phases 4 to 6) must wait:
  https://aistudio.google.com/spend
- Looking at each video once costs a little per file. My proposal: the first look belongs to the request
  that needs it and is charged like any other use of Lune High. Lune Lite users only get what is free
  for us to work out.
- For phase 1: which phone and browser show the black preview. I can only imitate a phone here.

## Checks for every phase
Lint, production build, tests of the server part, phone, tablet and computer size in the browser, and an old
project opened to see that nothing changed. Nothing goes live until you say so.
