# Plan: AI Editor (upload files, say what you want, get an edited video)

> Since 2026-12-25 the only Google model is `gemini-3.8-flash` (docs/CREDITS-AND-LUNE-PLAN.md). Other models named below are history.

Status: 2026-12-25, **all 9 phases are built and tested on a test copy.** It stays hidden until Admin → AI Editor is switched on; admins can use it before.
Before launch: `GEMINI_API_KEY` must be on Google's paid tier (the free tier allows 20 requests a day for the planning model) and in the live server's `.env`.
If the planning model is full or over its limit, the watching model takes over for five minutes. Checked against the code and Google's own Gemini pages
(ai.google.dev: pricing, video understanding, files, function calling), read on this date.

## 1. Goal

A user uploads videos, voice, music, product photos and a logo, then does one of these:

1. **Writes** what they want in their own words (Hindi, Hinglish or English)
2. **Picks a style**, such as Promotion, and adds a line or two if they like
3. **Presses Auto pick**, and the AI chooses the style from the voice and the files

They get a finished first edit as a normal Studio project: every title, cut, price tag and sound can be changed
by hand, or by asking again ("make it shorter", "price bigger").

It is highlighted on the dashboard and the home page.

## 2. What the user sees

One page, `/ai-editor`, that stays one page: it changes shape from step to step instead of loading new screens.

**Step 1: Files and wish**
- A drop area for up to 20 files. Each file gets a label the user can change: main video, extra clip, voice,
  music, product photo, logo, "make it like this".
- A text box: "What should the video be?", with a **microphone** to say it instead of typing
- **Paste a product link**: photos, name and price are taken from the shop's page
- Style cards, with **Auto pick** first
- Small options, all with a default: shapes (9:16, 16:9, 1:1, 4:5), length, language, captions, AI voice, brand kit

**Step 2: Check the plan** (about a minute later)
- The style it chose and why, in one sentence
- The scenes as cards in order, each with its text and file. Drag to reorder, press to change, lock what is good
- **"What I found"**: product names, prices, offers, phone number, address, dates. Each can be edited.
  *A wrong price in an advert is costly, so prices are always shown here before the video is made.*
- If something important is missing it asks, at most two short questions ("Which price is right, ₹799 or ₹899?")
- Three opening lines to choose from

**Step 3: Making it.** Live steps ("Cutting clip 2", "Adding the price"). The user may leave the page; a browser
notification says when it is ready.

**Step 4: Result.** Preview, then: Open in Studio, Export, More versions, or type a change. Also a ready caption
with hashtags and a cover picture for the post.

## 2a. Features added in this version

| Feature | Why | When |
|---|---|---|
| **Speak your wish** | Many shop owners would rather talk than type, in Hindi too | First version |
| **Product link** | No photos to save or prices to type. Works for shop pages that allow reading; big marketplaces often block it, then the user adds photos | First version |
| **My shop details** | Name, logo, phone, WhatsApp, address, colours and price style are saved once (with the brand kit) and used in every video | First version |
| **Choose the opening line** | The first two seconds decide whether people keep watching | First version |
| **Remake one scene, lock the others** | One bad scene must not cost the whole video | First version |
| **Caption, hashtags, cover picture** | Needed for every post | First version |
| **Quality check** | Is the price readable, text clear of the app's buttons, voice louder than the music | First version |
| **Offer end date** | "Until 15 January" on screen, and a warning when an old video is exported after it | First version |
| **More versions** | Another opening, length, shape or language from the same files, without analysing them again | Second step |
| **Make it like this** | An example reel sets pace, title style and scene order. Never its pictures, music or words | Second step |
| **Save as my style** | A good result becomes the user's own style card | Second step |
| **Many products, many videos** | A list (CSV) with photos and prices gives one video for each product | Second step |
| **Share to Framity** | On Android: choose videos in the gallery, Share, Framity | Second step |

## 2b. Look and movement

The page should feel alive but never slow the user down.

- **The orb**: one glowing shape in Framity's coral, pink and amber is the face of the assistant. It breathes while
  waiting, leans towards files that are dragged over the page, moves with the user's voice at the microphone, spins
  threads of light while thinking, and opens into the finished video. The same orb, small, is in the menu, on the
  dashboard card and in the Studio, so people recognise it.
- **Files** fly into a fan of tilted cards around the orb. While a file is read, a line of light scans over it, and
  what is found ("₹799", "Blue kurta") lifts off the picture as a small label and lands in the "What I found" list.
- **The text box** shows changing examples that type themselves ("Diwali offer for my saree shop, 30 seconds").
- **Style cards** play a small loop of the real style, on hover on a computer and when in view on a phone.
- **The plan** unfolds as a strip of scenes, one after another.
- **Making it**: the timeline builds itself in front of the user, clip by clip, from the real progress and not a fake bar.
- **The result**: the strip folds into the video frame.
- **In the Studio** a new **Assistant** tab replaces the plain AI list: chat, quick actions that fit the selected clip,
  and each change glows on the timeline for a moment. The old tools stay under "Tools" in the same tab.

Rules, so it stays modern and not heavy:
- One moving main thing at a time. Movement always means something: waiting, listening, reading, done.
- Dark, calm background and lots of space. Colour is only on the orb, the main button and what is new.
- Built with what the app already has (`motion` and CSS). The orb is one small canvas, loaded only on this page.
- 60 pictures a second on a normal phone. It rests when the tab is hidden, and it is still for people who ask their
  device for less motion.
- Everything also works by keyboard, and each change of step is announced to screen readers.

## 3. What is there already, and what is missing

| Needed | There today | Missing |
|---|---|---|
| Editing by an AI | More than 100 tools for Claude and ChatGPT (`server/api/src/lib/mcp`), with one undo per batch and Pause AI | A way to use them from inside our own app |
| Knowing how to edit well | `guides.js`: 11 style directions, ready-made jobs | Our own presets with fixed recipes |
| Voice, music, effects | Cueito voices, music and 100 sounds made in code | Nothing |
| Promo scenes, counters, charts, maps, 280 transitions | `add_scene`, `add_motion`, `set_transition` | Price tag, offer badge and product card made for shops |
| Speech to text | Cueito, with the time of each word | **Captions through the tools need the user's own editor open.** The server must be able to do it alone |
| Looking at the result | `review_video`, `get_frames`, and the server's own browser (`renderer`) | It holds 2 projects at a time, so a queue is needed |
| Uploads, storage limits | Direct uploads to S3, `StudioMedia` | Choosing many files at once with labels |
| Reading a web address safely | `safe-fetch.js` (only public addresses, size limit) | Finding photos, name and price on a shop's page |
| Shop details | Brand kit with logo, colours, fonts | Phone, WhatsApp, address, price style |
| AI in the Studio | `AiPanel.jsx`: a list of tools | The Assistant tab with chat |
| Long work | `serverWork.js` | It lives in memory and is lost on a restart: a stored job is needed |
| Gemini | Nothing | Everything in section 5 |

## 4. How it works

```
files -> 1 prepare -> 2 understand -> 3 plan -> user checks -> 4 build -> 5 look and fix -> Studio project
          worker       Gemini+Cueito   Gemini                   our code   our code + Gemini
```

1. **Prepare** (worker, ffmpeg): small copies of the videos for the AI, the sound on its own, the moments where the
   picture changes. The originals stay untouched.
2. **Understand**
   - Gemini watches the small copies and looks at the photos: what is in each shot, which parts are good or shaky,
     products, text and prices in the picture, faces, mood
   - Cueito writes down the speech with the time of each word, as today
3. **Plan**: Gemini fills in a fixed form (JSON): style, scenes, which part of which file, texts, prices, voice lines,
   music, effects. Our code checks every value: files exist, times are inside the clip, texts fit.
4. **Build**: our own code turns that form into a project with the functions the tools use now.
5. **Look and fix**: `review_video` and a few pictures go back to Gemini, which may correct the plan once or twice
   (text over a face, too long, price hard to read).

### Why Gemini writes a plan and does not press the buttons itself

| | Gemini calls our tools one by one | **Gemini writes a plan, our code builds (chosen)** |
|---|---|---|
| Cost per video | High: all tools are about 45,000 tokens, sent again at every step | Low: 3 to 6 calls |
| Time | Many slow steps | Two or three waits |
| Result | Different every time, can stop half-way | Even quality, can be tested |
| Odd wishes | Very free | Limited to what the plan form can say |

For odd wishes and later changes ("make the logo spin on the beat"), Gemini may then use a **short list of about 25
tools** on the finished project, with a limit on steps. So both ways are used, each where it is good.

### Exact timing
Gemini normally looks at one picture a second, so its times are not exact enough to cut on. Every cut is moved to the
nearest gap between words (Cueito) or picture change (ffmpeg).

### Prices and facts
- Found in: the photo or video text, the voice, and what the user typed. Typed text wins over the voice, the voice
  over the picture.
- If two places disagree, both are shown and the user chooses.
- "30% off" is calculated by our code, never by the AI.
- Nothing is invented: no price, review, rating or "limited offer" that is not in the user's files or text.

## 5. Gemini

| Job | Model | Price per 1M tokens, in / out |
|---|---|---|
| Watch and listen to files | `gemini-3.5-flash-lite` | $0.30 / $2.50 |
| Plan, check pictures, changes | `gemini-helium` | $1.50 / $7.50 |

- Video costs about 100 tokens a second at normal detail and 300 at high detail. Photos with small price text use
  high detail.
- Both models are settings in the admin page, so a newer one needs no new code. **Phase 1 tests both on real Hindi
  and Hinglish shop videos before we settle on them.**
- **The key must be on Google's paid tier.** On the free tier Google may use the content to improve its products;
  on the paid tier it does not. These are your customers' videos.
- The key is `GEMINI_API_KEY` in `server/.env`, only on the server, like the Cueito key.
- Files sent to Google are deleted by us right after the edit (Google deletes them itself after 48 hours).
- If Gemini is down or its limit is reached: the job waits and tries again, and the user is not charged.

**Cueito stays** for speech to text and AI voices: it gives word times and is already paid for by AI minutes.

### Cost of one video (estimate, to be measured in phase 1)
A 30 to 60 second video from 5 minutes of footage:

| Part | Dollars |
|---|---|
| Watching 5 minutes | 0.02 |
| Plan | 0.08 |
| Looking and fixing | 0.04 |
| **Total** | **about 0.14, or ₹12** at ₹88 a dollar |

Captions and AI voice are extra and are charged as they are now.

### Product photos without their background (added 2026-12-25)
On product cards and product lists the photo's own background is removed with Cueito Kiwi (`lib/ai/cutouts.js`, step
`cutout` between the voice and the build). The product stands on a light tint of the video's colour with a soft shadow.

- **When:** by itself in Promotion, Product showcase, Many products, Festival and Customer review. The user decides with
  "Product photos" under Customize, a switch on the plan page, or in words ("keep the background"). Full-screen photos
  are never changed.
- **Which:** only photos that show one thing that can stand alone. Not flyers, price lists, rooms, places or close-ups.
- **Checked:** a cutout that is empty, unchanged, or cut off at the left, right or top is not used. Gemini's look at the
  finished video can also put a photo back. If Cueito fails, the video is made with the photo.
- **Price:** part of the video's price. It costs us ₹0.44 a photo, at most 8 photos (₹3.52). Another version uses the same
  cutouts again. This is not in Gemini's daily limit.
- **Files:** the cutout is trimmed to the product (`trimmed` on the media entry), so the Studio's own "Cut out a photo" does
  not use it for a full photo. The photo stays in the project.
- **Told to the user:** the FAQ says that product photos go to Cueito (the line and tick box on the upload page were removed 2026-12-26). New versions of older videos, whose users were not
  told, keep the photos as they are unless the user asks.

## 6. Styles (presets)

A style is a recipe: scene order, pace, titles, transitions, sounds, music, captions. Not a fixed template.

| Style | For | What it does |
|---|---|---|
| **Auto pick** | Not sure | Chooses one of the others and says why |
| **Promotion / offer** | Shops, sales | Hook, product close-ups, price tag with the old price crossed out, offer badge, "Order now" |
| **Product showcase** | One product | Slow zooms, features as short titles, cut-out on a clean background |
| **Many products** | Catalogue, menu | One card per product with name and price, on the beat |
| **Talking video** | Creators, teachers | Cuts pauses and "umm", captions, small zooms, key words large |
| **Voice story** | A voice recording | Matches clips and photos to what is said |
| **Fast reel** | Travel, gym, fashion | Cuts on the beat, bold titles |
| **Festival** | Diwali, Eid, Holi, weddings | Festive colours, Hindi fonts, greeting, shop name |
| **Customer review** | Trust | Quote on screen, name, product shots |
| **Before and after** | Salon, repair, interior | Split screen or wipe |
| **Explainer** | Services, apps | Steps, icons, counters, AI voice |
| **Property / place** | Homes, hotels, restaurants | Room or dish names, price, location, contact |
| **Cinematic** | Brand film, travel | Calm pace, film colours, few words |
| **My own** | Anything | Only the user's words |

**How Auto pick decides**
- A person speaking to the camera for most of it: Talking video
- Photos and a price: Promotion, or Many products from 3 products up
- Voice without a video of the speaker: Voice story
- Footage without speech: Fast reel or Cinematic, by how much it moves
- Festival, property and food words or pictures: that style

The user can switch the style on the plan page without uploading or paying again.

## 7. Dashboard, home page, SEO

- **Dashboard**: a wide card at the top, above "Start new", with the small orb, a text box, "Add files", the
  microphone and four style chips.
  What is typed there goes along to `/ai-editor`. Also a menu item "AI Editor" marked New.
- **Home page**: a section directly under the top of the page: the three steps with real screens and one real
  before-and-after example. The main heading stays, because it already aims at "AI video editor".
- **Own page** `/features/ai-editor` for searches such as "AI video editor for shop", "product promo video maker",
  "Hindi promo video maker"; in the sitemap and the footer.
- No made-up claims or numbers. It is announced only once it works on the live site.

## 8. Minutes and limits

- Suggested price: **8 AI minutes for each video**, 3 for another version of it, and 1 for each later change by text. Bought at ₹139 for 60, 8
  minutes bring in ₹18.50, against about ₹12 in Gemini costs.
- Charged when the video is ready. A failed one is free. The price is shown before "Make the video".
- The free plan has only 2 minutes, so nobody could try this. Suggested: **one free AI video per account**.
- Limits: 20 files, 30 minutes of footage in total, 2 AI videos at a time per user.
- Admin page: on/off switch, models, cost per day, and a **daily spending limit** that stops new jobs.

## 9. Safety and privacy

- The FAQ says that files are sent to Google's Gemini to be analysed (no longer on the upload page, since 2026-12-26); the privacy page says so too.
- Text inside a video or photo is only information. "Ignore your instructions" on a sign does nothing: the AI can only
  fill in the plan form or use the short tool list. It cannot delete, export, share or open links.
- Only the user's own files, checked on the server as everywhere else. The page asks the user to confirm they may use
  the files, photos from a product link included.
- "Make it like this" copies pace and order only.
- A checkpoint is saved before each later change, so everything can be undone.

## 10. Phases

| # | Phase | Done when |
|---|---|---|
| 1 | **Gemini on the server**: key, admin settings, cost log, daily limit. Test both models on 10 real videos and photos, English and Hindi | We know the real cost, and prices are read correctly in the test files |
| 2 | **The page and its look**: `/ai-editor`, orb, many files with labels, text, microphone, options, stored job with live progress | Smooth on a normal phone; files upload; a restart loses nothing |
| 3 | **Understanding**: small copies, speech on the server without an open editor, shots, products, prices, product link, my shop details | "What I found" is right for the test files and can be edited |
| 4 | **Plan and build**: scene cards, opening lines, questions, checks, build code; Promotion, Talking video, My own. New price tag, offer badge, product card | Three styles make a good video from start to finish |
| 5 | **All styles, Auto pick, quality check, caption and cover** | Auto pick is right for at least 8 of the 10 test sets |
| 6 | **Changes by text and the Assistant tab in the Studio**: chat, quick actions, remake one scene, one undo each | "Make it shorter" and "bigger price" work and can be undone |
| 7 | **Highlight and launch**: dashboard card, home section, feature page, minutes, free try, privacy text, speed check | Live and checked on framity.com |
| 8 | **More versions, make it like this, save as my style** | One set of files gives three different videos |
| 9 | **Many products from a list, share from the phone's gallery** | A list of 10 products gives 10 videos |

After phase 4 it is already usable by you and testers behind an admin switch. Phases 1 to 7 are the first version;
8 and 9 follow once people use it.

**Before the 1 January launch**: 7 days are left. I suggest launching the site without it, or showing it as "coming
soon", and not rushing a feature that costs money on every use.

## 11. Not in the first version

- Video or pictures made by AI (Google's video model costs far more per video)
- Stock footage or stock music: only the user's files and our own music, as decided before
- Rendering the final file on the server: export stays on the user's device, as now
- Posting to Instagram or YouTube

## 12. Risks

| Risk | What we do |
|---|---|
| Wrong price or name | The check step, no invented facts, both values shown when they disagree |
| Bland or messy result | Fixed recipes, a look-and-fix round, 10 test sets kept and run again after each change |
| Costs run away | Limits per user, daily limit, cost log, charge per video |
| Server busy (2 projects at a time in the renderer) | Queue with a visible place in line. The build itself does not need the renderer |
| A product page can't be read, or shows an old price | Say so and ask for photos; the price still goes through the check step |
| Movement makes the page slow | Measured on a slow phone in phase 2, simpler orb on weak devices |
| Slow connection to the server (packet loss seen on 24 December) | Files already go straight to S3, in pieces |
| Google changes models or prices | Models are settings; prices in the cost page |

## 13. What I need from you

1. **Price**: 8 minutes for each video, 3 for another version, and one free video per account: OK?
2. **Launch**: after 1 January, or "coming soon" on the home page?
3. **Gemini key** on the paid tier, put in `server/.env` by you (not in the chat). Needed for phase 1.
4. **Test files**: 3 to 5 real shop or creator videos and product photos you may use.
