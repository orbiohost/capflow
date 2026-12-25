# Plan: a landing page for the whole app, not only captions

Status: 2026-12-24. All 5 phases are built; 1 to 3 are live. Launch is 2027-01-01.
Speed: public pages load one font for the site (`client/src/app/fonts`); the list of video fonts is only on the editing pages (`client/src/components/VideoFonts.jsx`).
How to take the app screens again: `client/scripts/landing/README.md`.

## 1. What the page is today (checked on framity.com)

| Finding | Detail |
|---|---|
| It sells only captions | Title, main heading, all 6 feature cards, the three steps and the last call to action are about captions. "Studio" is one line in the data for Google |
| No app screen at all | One phone with captions, icons and text. Nobody sees the editor |
| Missing completely | Video editor, AI voice, music and sound effects, transitions, motion graphics, effects, AI assistants, converter, apps |
| Hero video | Shows the old name "CapFlow" as a watermark, and a real person in branded clothes. Without that person's permission it suggests an endorsement: replace it |
| Old numbers | "3 languages" and "2 speech engines" undersell it |
| Long texts for Google | Description is 245 characters (about 155 are shown), title is 70 (about 60 are shown) |
| Weight | 14 font files, about 700 KB, before any app screens are added |

## 2. The message

**Main heading (H1):** The AI video editor for Reels, Shorts and everything after
**Under it:** Cut, caption, voice and animate your video in one place. Captions in Hindi, Hinglish and English,
AI voices, motion graphics and effects, right in your browser.
**Buttons:** Start for free · See what it does
**Small line:** Free plan, no credit card · Works in the browser, on Windows and Android

Captions stay the first feature shown, because they are the strongest reason people come. They stop being the only one.

## 3. The new page, top to bottom

Every feature section has the same parts: a heading people search for, one or two short sentences, three facts,
**a real screen of the app**, and a link to its own page.

| # | Section | Heading (H2) | App screen |
|---|---|---|---|
| 1 | Hero | (H1 above) | The Studio with a finished Reel on the timeline, playing; a phone in front with the result |
| 2 | Feature bar | none | Tabs: Captions, Edit, Voice, Motion, Effects, AI assistants. They jump to the sections |
| 3 | Captions | AI captions in Hindi, Hinglish and English | Caption editor, words lighting up, live template switcher (exists: `TemplateShowcase`) |
| 4 | Editor | A full video editor in your browser | Timeline with video, titles, sound and keyframes |
| 5 | AI voice and sound | Text to speech, music and 100 sound effects | Sound panel: voices with **play buttons**, speed and pitch |
| 6 | Motion graphics | Motion graphics without After Effects | Motion panel and a scene: charts, maps, device frames, lower thirds |
| 7 | Transitions and effects | 280+ transitions and 190+ effects | Grid of transitions that move on hover or tap |
| 8 | AI assistants | Let Claude or ChatGPT edit with you | Chat on the left, the timeline changing on the right |
| 9 | More tools | Everything around the edit | Small cards: media converter, brand kit, reel templates, share and comment, background removal, export formats |
| 10 | Who it is for | Made for the way you post | Reels creators, podcasters, agencies, SaaS and product videos, teachers |
| 11 | How it works | From raw clip to finished video in three steps | Upload, edit with AI, export |
| 12 | Where it runs | On your computer and your phone | Browser, installed from the browser as an app, phone (no store downloads named: there are none public yet) |
| 13 | Prices | Plans for every creator | Exists; stays as it is |
| 14 | Questions | Questions, answered | Exists, plus 6 new ones about the editor, voice, assistants and devices |
| 15 | Last call | Make your next video here | Start for free |

Real numbers, read from the code so they never get old: 67 caption templates, 281 transitions, 192 layer effects,
32 AI voices, 100 sound effects, 32 motion graphics.
No invented reviews, user counts or "number one" claims. Sections 8 and 12 name only what is
tested and can be downloaded on the day it goes live; each plan's limits are said honestly (free: 720p, watermark).

## 4. The app screens

- Made from **one demo project of our own**, with our own clips and drawings. No real people, brands or user data.
- Taken by a script from the real editor, at 2x, so they can be made again after a design change.
- Desktop and phone version of each. On a phone, a zoomed part of the screen is shown, not a tiny full screen.
- Stills in AVIF / WebP. Three or four become short silent loops (4 to 6 s, under 600 KB) that load only when
  they come into view, and stay still for people who ask for less movement.
- Each has a real description (alt text) and a fixed size, so the page doesn't jump.

## 5. Google (SEO)

The rule: **one page per search**. The home page aims at the wide search; the caption searches keep their own pages, so what ranks today isn't thrown away.

| Page | Aims at |
|---|---|
| `/` | AI video editor, online video editor, video editor for Reels |
| `/caption-generator` + 6 pages (exist) | AI caption generator, Hindi / Hinglish captions |
| `/features` (new) | Overview, links to all |
| `/features/ai-voice` | text to speech for videos, Hindi AI voice |
| `/features/motion-graphics` | online motion graphics, After Effects alternative in the browser |
| `/features/video-editor` | online video editor, Reels editor |
| `/features/transitions-effects` | video transitions online, video effects |
| `/features/ai-assistant` | edit videos with Claude / ChatGPT, video editing MCP |
| `/features/media-converter` | MOV to MP4, video to MP3, compress for WhatsApp |

- **Title:** `Framity: AI Video Editor with Captions, Voice & Motion` (54 characters)
- **Description:** `Edit Reels, Shorts and videos in your browser. AI captions in Hindi, Hinglish and English, AI voices, motion graphics and effects. Start free.` (about 140)
- "Best ... 2027" moves to the caption page's title, where it is used now by the home page.
- The app's data for Google (`softwareLd`), FAQ data, share picture, sitemap, footer, menu and the app's own description change together.
- Feature pages need 400 to 700 words of their own each, with steps, questions and screens. Copies of the home page would hurt.
- All text is in the page from the server, not only after scripts run.
- Honest limits: "AI video editor" is a hard search, held by CapCut and VEED. The quicker wins are Hindi and
  Hinglish captions, Hindi AI voice, After Effects alternative in the browser, and editing with AI assistants.
  I have no search volumes; Search Console will show them after launch. A changed home page can move up and down for some weeks.

## 6. Speed

- Goal on a phone: main picture in under 2.5 s, no jumping, smooth taps (Google's "good" values).
- The hero picture loads first; everything below loads when it is near.
- The editor's code is never loaded here: screens are pictures and small loops.
- The public pages load only the fonts they use. The caption demo loads its fonts when it comes into view.

## 7. Phases

| Phase | What | Done when |
|---|---|---|
| 1 | Demo project and app screens, taken by a script | All screens exist, desktop and phone |
| 2 | New home page: hero, feature bar, sections 3 to 12 | Works at 375, 768 and 1440 wide, by keyboard, and with less movement |
| 3 | Titles, descriptions, Google data, share picture, FAQ, menu, footer, sitemap | Google's rich results test passes, no two pages share a title |
| 4 | `/features` and its six pages | Each has its own text, screens and questions |
| 5 | Speed and checks | Goals in part 6 are met on the production build |

Phases 1 to 3 are what the launch needs. Phases 4 and 5 can follow within days without harm.

## 8. What stays

Colours, logo, dark look, prices, templates page, guides, all addresses that exist today, and the admin's
hero video setting (the phone in the hero still uses it).
