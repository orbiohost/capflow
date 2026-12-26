# Plan: a short home page, and a features page that shows instead of tells

Status: all 4 phases built and checked on 2026-12-26. Result: home page 5.1 screens on a computer and 6 on a phone, about 425 words; main picture on a slow phone after 1.6 s. Follows LANDING-PAGE-PLAN.md. Launch is 2027-01-01.

## 1. What it is today (measured on framity.com, 2026-12-26)

| Page | Computer (1400 x 900) | Phone (375 x 812) | Words |
|---|---|---|---|
| Home | 18.4 screens of scrolling, 16 sections | 28.6 screens | about 2,200 |
| /features | 4.7 screens | 8.1 screens | about 360 |
| /features/ai-voice (one of the feature pages) | 6.4 screens | not measured | about 640 |

- Seven sections on the home page show one feature each, all built the same way: heading, text, large
  picture, three facts, link. Together they are 9.5 screens, half of the page.
- Prices take 2 screens and 550 words, questions 1.3 screens and 470 words. Both already have their own page.
- /features exists, but most of its pictures show the whole editor in small. They look alike, and nobody can see
  what the feature does.
- The pictures are from 24 and 25 December. The new Assistant panel, the Animate tab with 100 animations and
  the Social tab are not in them.
- The phone in the hero still shows a real person in branded clothes. Without that person's permission it
  should be replaced before launch.

## 2. Goals

| | Today | Goal |
|---|---|---|
| Home, computer | 18.4 screens | 6 or less |
| Home, phone | 28.6 screens | 9 or less |
| Home, words | about 2,200 | 500 or less |
| Home, sections | 16 | 7 with the footer |
| /features | 7 large cards that look alike | about 30 small tiles, each showing one thing at work |

## 3. The new home page

| # | Section | What is shown | Height, computer |
|---|---|---|---|
| 1 | Hero | Same heading and buttons, one line of text instead of two. The editor and the phone are smaller, so both fit on the first screen | 1 screen |
| 2 | See it work | **One stage with tabs:** Captions, Edit, Voice, Motion, Effects, Assistant (and AI Editor once it is open). A tab changes the picture or short video; under it one sentence and a link. On a phone you swipe | 1 |
| 3 | Caption looks | One row of moving caption styles that you can swipe, and "See all 67" | 0.6 |
| 4 | Three steps | Upload, edit, post: three small pictures in one row | 0.5 |
| 5 | Prices | One small card per plan: name, price, credits, button. "Compare plans" opens /pricing | 0.9 |
| 6 | Questions | The 4 most important ones, closed. "All questions" opens /faq | 0.6 |
| 7 | Last call and footer | One line, one button, the footer | 1 |

**Moves away from the home page**

| Today on the home page | New place |
|---|---|
| 6 feature sections (7 with the AI Editor) | One stage here, the details on /features and the feature pages |
| Everything around the edit | /features, as tiles |
| Made for the way you post, On your computer and your phone | /features, one short row each |
| Plan comparison and long price text | /pricing (exists) |
| The other questions | /faq (exists) |

## 4. The new features page

Top: "Everything you can do in Framity", one line, one button. Under it a bar that stays in view while
scrolling: Captions · Edit · Voice and sound · Motion · Effects · AI · Tools. It jumps to that part.

Every part is a grid of tiles in different sizes. **One tile = one moving picture, a name, at most 8 words.**
No paragraphs. A tile leads to the feature's own page where there is one.

| Part | Tiles | What moves in them |
|---|---|---|
| Captions | Word by word, 67 looks, Hindi and Hinglish, Click a word to fix it | Real caption styles, drawn live |
| Edit | Timeline, Colour, Keyframes, Remove background, Any shape (9:16, 1:1, 16:9) | Short videos; before and after with a slider |
| Voice and sound | 32 voices, Feeling and speed, Music, 100 sound effects | **Play buttons:** hear it on the spot |
| Motion | 66 graphics, 100 animations, Social buttons, Maps, Charts | The animations play when you point at or tap them |
| Effects | 280+ transitions, 190+ effects, Looks | The same picture changing from one to the next |
| AI | Assistant, Design notes, Claude and ChatGPT, AI Editor (once it is open) | A sentence is typed, the picture changes |
| Tools | Converter, Brand kit, Reel templates, Share and comment, Export, Phone and computer | Small still pictures |

The numbers are counted from the app's own lists, as now, so they never get old.

## 5. How the pictures are made

- Close: the result and the one control that makes it, never the whole editor in small.
- About 14 new short silent videos (3 to 5 s, under 250 KB each) and about 10 still pictures, taken by the
  script that exists (`client/scripts/landing`), from our own demo project. No real people or brands.
- Caption styles and animations are drawn by the page where that is lighter than a video.
- A video loads only when it is near and plays only while it is in view. For people who ask for less movement
  the first picture stays.

## 6. Google

- The home page's title, description and main heading stay the same.
- What the tabs say is in the page from the start, also for tabs that are closed.
- The feature pages, caption pages, prices, questions and guides keep their address and their text. That text is
  what they are found for, so it stays there and leaves only the home page.
- The data for Google may list only questions that are on the page: the home page gets its 4, /faq keeps all.
- Honest risk: a home page with much less text can move in the results for some weeks. The feature pages
  carry the detailed searches, so I think it is worth it, but I can't promise a position.

## 7. Phases

| Phase | What | Done when |
|---|---|---|
| 1 | Home page short: hero, stage with tabs, caption row, steps, small prices, 4 questions | The goals in part 2 are met at 375, 768 and 1400 wide |
| 2 | New pictures and short videos from the app as it is now | Every tile has its own, all within the size limits |
| 3 | New features page with the bar and the tiles | Each part can be understood without reading more than the names |
| 4 | Google data, menu, footer, keyboard, less movement, speed | Main picture on a phone in under 2.5 s, nothing jumps, all old links work |

Phase 1 works with today's pictures, so the home page can go live first. Phase 2 then swaps them.

## 8. What stays

Colours, logo, dark look, fonts, main heading, prices, all addresses, the feature pages themselves, and the admin's setting for the
video in the hero.

## 9. Open

- The hero phone shows our demo reel when Admin, Customization has no video. The live site still has one with a real person: it has to be removed there.
