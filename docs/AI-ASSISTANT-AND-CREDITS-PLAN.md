# Plan: AI Assistant panel in the Studio (Basic and Advanced), and what AI costs in credits

> Since 2026-12-25 the only Google model is `gemini-3.8-flash` (docs/CREDITS-AND-LUNE-PLAN.md). Other models named below are history.

Status: 2026-12-25, **all six phases built, switched off.** Section 0 says what came out differently.
The rest is the plan as it was written. It builds on `AI-EDITOR-PLAN.md` (committed in 48adafd).
"Credits" are the **AI minutes** users already have. Costs marked *estimate* are calculated from token prices and the
size of our tool list; phase 1 replaces them with measured ones.

## 0. What was built, and what was measured

The four decisions of section 9 were taken as suggested: paid by use, 1 AI video and 5 Quick requests free, another
version 5 minutes, the name "AI minutes" stays.

**Measured with Quick** (gemini-3.5-flash-lite, 40 real requests in English, Hindi and Hinglish, one made-up project):

| | Right | Cost of one, average | Charged, average |
|---|---|---|---|
| Basic | 20 of 20 | ₹0.59 | 0.53 minutes |
| Advanced | 19 of 20 | ₹0.76 | 0.63 minutes |

That is ₹1.17 of cost per minute charged, under the ₹2 of the plan. About half of the text is read at Google's discount.
"Right" is a check of the project after the request, not a person looking at the video.

**Measured with Smart** (gemini-helium, paid tier, 2026-12-25): 8 of the 40 requests, a question up to the harder
Advanced ones, to keep the test cheap (₹22.70 in all).

| | Right | Cost of one, average | Charged, average | Time |
|---|---|---|---|---|
| Basic | 4 of 4 | ₹2.44 | 1.5 minutes | 9 s |
| Advanced | 4 of 4 | ₹3.23 | 1.9 minutes | 12 s |

₹1.68 of cost per minute charged. The same 8 requests cost ₹6.70 with Quick, so Smart costs about
three times as much. Auto keeps sending small changes to Quick. Not measured: a large job such as "redesign all titles".

**From 12 January 2027** Google charges 1.25 times for storing text on Gemini 4 models, and `spend.js` does not count that.
Set "gemini-helium: read" to 1.875 in Admin -> AI Editor on that day; what users pay follows from it.

**Different from the plan**

- One list of allowed tools for both modes, not one per mode. A request in Basic can use layers too.
- One new table, `AiRequest`; the conversation is read from it, so `AiChat` was not needed.
- At 70% of the daily limit there is a warning in Admin -> AI Editor, not an email: the app has nothing that sends email.
- Admin -> AI Editor has a list of accounts that get it while it is off for everybody.

**Before it is switched on**

1. Done: billing for the Google key. Check that the live server uses the same key, or another paid one.
2. Make one real AI video, to replace the estimate in section 3.
3. Done by the deploy: `prisma db push`.
4. If AI settings were saved in Admin before, "Another version" may still be 3 there: set it to 5.
5. A few accounts first, for a week: "Cost a minute" in Admin should stay under ₹2.

## 1. Goal

1. A fair price in credits for the AI Editor and the AI Assistant, so that no request loses money.
2. An **AI Assistant panel** of its own in Basic and Advanced: the user writes or says a change, and it is made in the
   open project. It uses the same services as today: Gemini for thinking, Cueito for voice and speech.

## 2. What is there already

| Part | Today | Missing |
|---|---|---|
| AI Editor `/ai-editor` | Built, off by default | Prices checked against real cost |
| Assistant | A tab "Ask" inside the "AI tools" panel | Its own panel. "AI tools" is only in the "Creator" layout, and in no Advanced layout |
| Its tools | 34 of our 116, for clips, text, captions, sound | Layers, masks, shapes, expressions, compositions: most of Advanced |
| Where the user is | Playhead and selected clips are sent | The open composition is not sent, so in Advanced it does not know where "here" is |
| Price | 1 minute for any change | A price that follows the work |
| Running requests, chat | In the server's memory and the open browser tab | Kept after a restart or reload |

### Problems found in today's code, to fix first

1. **A flat 1 minute loses money.** A normal change costs us about ₹4 to ₹8, a large one ₹16 (section 3). One minute
   sells for ₹4.42 to ₹4.99 in a plan and ₹2.30 to ₹2.60 in a pack.
2. **Cost is counted too high.** `spend.js` ignores Google's 95% discount on repeated text. So a request is stopped
   at "$0.30" when it really cost about $0.08, and the daily limit is reached too early.
3. **Answers without a change are free**, 80 an hour per user. One person could use up the $20 daily limit, and the AI
   would then stop for everybody.
4. **Credits are checked but not reserved.** Two projects at once can spend the same last minute.
5. **"Another version" for 3 minutes** costs us about ₹9 and brings in ₹6.90 from a pack.

## 3. What everything costs us

Prices per 1M tokens: `gemini-helium` $1.50 in, $7.50 out, $0.075 for repeated input. `gemini-3.5-flash-lite` $0.30 in,
$2.50 out. $1 = ₹88. From 12 January 2027 Google charges 1.25 times for storing text for reuse on Gemini 4 models;
the Smart figures below include it.

### AI Editor (*estimate*)

| Part | Cost |
|---|---|
| Looking at files: 6 photos / 4 min video / 30 min video | ₹1.30 / ₹2.90 / ₹5.80 |
| Writing the plan | ₹7.10 |
| Checking the finished video | ₹1.60 |
| AI voice, 30 s | ₹0.50 |
| **One video** | **₹10.50 to ₹15, normally ₹12** |
| Another version | ₹9.20 |
| Planning again | ₹7.10 |
| Remaking one scene | ₹2.10 |

### AI Assistant, one request (*estimate*)

| Request | Example | Steps | Today, no discount | **Smart** (Helium, short tool list) | **Quick** (Flash-Lite, no discount) |
|---|---|---|---|---|---|
| Question | "Why is my text cut off?" | 2 | ₹5.30 | ₹2.40 | ₹0.70 |
| Small | "Title bigger and yellow" | 4 | ₹11.40 | ₹3.50 | ₹1.60 |
| Medium | "Smooth transitions, calmer music" | 8 | ₹29.40 | ₹7.40 | ₹4.50 |
| Large | "Redesign all titles in one style" | 14 | ₹74.20 | ₹16.00 | ₹12.60 |

Google's discount is automatic but not guaranteed. "Today" shows the worst case without it; with it, today's version
costs ₹3.10, ₹4.30, ₹8.00 and ₹16.20.

### Other services

| Service | Costs us | User pays |
|---|---|---|
| AI voice (Cueito), 1,000 characters | ₹0.93 | 1 minute |
| Speech to text (Cueito), 1 minute | ₹0.40 | 1 minute |
| Photo cutout (Cueito Kiwi), 1 photo | ₹0.44 | 0.25 minute; included in an AI video (at most 8) |
| Speech to text (Modal), 1 minute with storage and transfer | ₹2.22 | 1 minute |
| Remove silence, reframe, cut-out, beats, tracking | ₹0: runs on the user's device | Free |
| Music, sound effects, export | ₹0: runs on the user's device | Free |

## 4. Credits: the proposal

**One rule: 1 AI minute for each ₹2 of real AI cost.** Our plans were calculated with ₹2.22 of cost per minute, so
plan margins stay at least as good as now, and packs do not lose money either (about ₹2.24 is left per minute
after the payment fee).

| Action | Now | **Proposed** | Costs us |
|---|---|---|---|
| AI video | 8 min | **8 min** | ₹12 |
| Another version | 3 min | **5 min** | ₹9.20 |
| Planning again | Free | **1 free, then 4 min** | ₹7.10 |
| Remaking one scene | Free | **3 free, then 1 min** | ₹2.10 |
| Assistant, Quick | 1 min | **By use: 0.5 question, 1 small, 2.5 medium** | ₹0.70 to ₹4.50 |
| Assistant, Smart | 1 min | **By use: 1.5 question, 2 small, 4 medium, 8 large** | ₹2.40 to ₹16 |
| AI voice inside the Assistant | Extra | Extra, as in the Sound panel | ₹0.93 per 1,000 characters |

Rules for the Assistant:
- Charged after the work, rounded up to half a minute, **never more than 10 minutes for one request**.
- Before sending: "Usually 1 to 3 minutes". **It asks first when a request will take more than 4 minutes.**
- Failed on our side: free. Stopped by the user: only what was used.
- Undo does not give credits back, and the panel says so.

### Final: what each plan gets, and what is left for us

One balance of AI minutes. The numbers for videos and changes are "or", not "and". Prices and minutes stay as they are.

| Plan | Price | AI minutes | AI videos, or | small AI changes | Left, all minutes on AI at ₹2 | Left, all on captions at ₹2.22 | Left, yearly plan at ₹2 |
|---|---|---|---|---|---|---|---|
| Free | ₹0 | 2, once | 1 free, and | 5 free | costs us about ₹15 to ₹20 once | | |
| Mini | ₹99 | 20 | 2 | 20 | 52% | 48% | 43% |
| Basic | ₹199 | 45 | 5 | 45 | 46% | 41% | 36% |
| Plus | ₹499 | 100 | 12 | 100 | 48% | 44% | 39% |
| Pro | ₹1,299 | 280 | 35 | 280 | 46% | 41% | 35% |
| Business | ₹4,199 | 850 | 106 | 850 | 46% | 42% | 36% |

"Left" is the share of the price, without GST, after minutes, full storage and the payment fee, before the fixed bills
of ₹1,800 a month. ₹2 is the ceiling: Quick was measured at ₹1.17 a minute, an AI video is estimated at ₹1.50 a minute.

| Pack | Price | Worth | Left at ₹2 a minute |
|---|---|---|---|
| 15 minutes | ₹39 | 1 video or 15 changes | ₹8 |
| 30 minutes | ₹69 | 3 videos or 30 changes | ₹7 |
| 60 minutes | ₹139 | 7 videos or 60 changes | ₹15 |

- AI videos: minutes / 8, rounded down. Changes: 1 minute each, although small ones were measured at 0.5 to 1.
- Everybody's first AI video is free, also on paid plans. That is another ₹12, once per account.
- Shown on the home page, Pricing (cards, comparison, "What AI minutes are for"), Billing, the packs and the upgrade
  window, from the settings in Admin -> AI Editor (`planAi` in `server/shared/src/billing.js`). Visitors see it once the
  AI Editor is on for everybody; admins and test accounts see it before.
- Smart was measured at ₹1.68 a minute (section 0). Still to confirm: one real AI video.

### What each plan gets (first proposal)

No new allowance and no new counter: AI uses the plan's normal minutes.

| Plan | Price | Minutes | Only AI videos | or only small Quick changes | AI cost if all are used |
|---|---|---|---|---|---|
| Free | ₹0 | 2, once | 1 free video | + 5 free Quick requests | about ₹20 per account, once |
| Mini | ₹99 | 20 | 2 | 20 | up to ₹40 |
| Basic | ₹199 | 45 | 5 | 45 | up to ₹90 |
| Plus | ₹499 | 100 | 12 | 100 | up to ₹200 |
| Pro | ₹1,299 | 280 | 35 | 280 | up to ₹560 |
| Business | ₹4,199 | 850 | 106 | 850 | up to ₹1,700 |

"Up to" is minutes × ₹2, before storage and payment fees. Mini is tight for AI video; its users are the likely buyers
of packs or Basic.

## 5. The Assistant panel

    +- Assistant ------------------ [new chat] +
    |  You: make the price bigger, on the beat |
    |  * Looking at the video                  |
    |  * Changed "Price" (0:04)         [show] |
    |  The price is 40% bigger and lands on    |
    |  the beat at 0:04.          1 min used   |
    |  [Undo all of this]                      |
    |------------------------------------------|
    |  About: Price card  x                    |
    |  [Shorter] [Better titles] [Fix sound]   |
    |  [ What should change?              mic ]|
    |  Auto v        12 min left        [Send] |
    +------------------------------------------+

- **A panel of its own** (`assistant`). "AI tools" stays as the panel for the single tools, without the "Ask" tab.
- **Basic**: a tab beside Properties. **Advanced**: a tab beside Properties / Effects. Saved layouts get it once
  (`NEW_TABS` in `workspaces.js`); closing it sticks.
- An orb button in the top bar, Window menu, Ctrl+K and a shortcut that is still free. On phones and tablets: an entry in
  the tool bar, opening as a sheet with the video still visible.
- **Quick actions fit what is selected**: a clip, text, captions, sound, layer, composition or nothing.
- **Microphone**, Hindi and Hinglish too, using the AI Editor's recorder.
- **What it is about** is shown as a chip: selected clips or layers, a time range, the open composition.
- Every step is listed; pressing one jumps to that moment. One undo for the whole request.
- **Auto / Quick / Smart.** Auto uses Quick for small changes, and Smart for whole-video or Advanced work, or when Quick
  could not do it.
- Chats are kept per project. A request that runs is found again after a reload.

### What it can do

| Basic | Advanced, in addition |
|---|---|
| Cut, trim, move, split, remove silence and words | Layers, parenting, blend modes, track mattes |
| Titles, captions, word styles | Shapes, masks, paths, morphing |
| Transitions, filters, effects, colour | Keyframes, easing, expressions |
| Zooms, ready-made scenes, price cards | Compositions: make, open, resize, timing |
| Music, effects, AI voice, levels | Text animators, cloner, characters, data charts |
| Questions about the project or "how do I…" | Tracking, audio to keyframes |

**Not allowed**: deleting or creating projects, reading other projects, sharing, exporting, opening links, running
scripts or shader code. Text in a video or file is content, never an instruction.

## 6. How it works

```
panel -> POST /api/ai/assist -> reserve credits -> Gemini <-> our tools (same as MCP) -> charge -> panel
```

- **Short tool list, same for every request.** All 116 tools are about 53,000 tokens, today's 34 about 16,000. New: about
  15 everyday tools plus `find_tools` and `use_tool`, about 9,000 with the instructions. The rest is reached through
  `use_tool`. The list stays the same during a request, or Google's discount is lost.
- `use_tool` is now carried out only in `routes/mcp.js`. The Assistant gets its own version that **checks the allowed list
  for the mode**; the tool named inside it is checked, not only `use_tool` itself.
- `comp_id` of the open composition and times inside it are sent along.
- `spend.js` counts repeated input at its own price and stores tokens and cost per request.
- Two new tables: `AiChat` (project, messages) and `AiRequest` (status, steps, model, tokens, cost, minutes,
  checkpoint). After a restart a running request is marked as stopped, with Undo; it is not started again, because
  that could make a change twice.
- **Reserving**: the most a request may take is held at the start and the rest is released at the end.
- Another AI company can be added later behind `generate()`. Not now: a second one means testing everything twice.

### Limits

| Limit | Value |
|---|---|
| One request | 10 minutes of credit, 14 steps |
| At once | 1 per project, 2 per user |
| Per user per day | $1.50 of AI cost (setting) |
| Everybody per day | $20 today: about 145 videos or 1,100 small Quick changes. Raise it at launch, with an email to you at 70% |

## 7. Phases

| # | Phase | Done when |
|---|---|---|
| 1 | **Measure and repair**: discount counted in `spend.js`, cost per request stored, limit per user, reserving. Run 40 real requests (Basic, Advanced, Hindi, Hinglish) on both models | We have real costs, and know what Quick does well |
| 2 | **Credits**: price by use, cap, new version / replan / scene prices, 5 free requests, clear names on the Usage page, admin settings | Test requests are charged as in section 4, also when stopped, failed or run in two projects at once |
| 3 | **The panel**: own panel in both modes, layouts, top bar button, phone and tablet, chips, quick actions, microphone, saved chats | Works on computer, tablet and phone; an old saved layout opens with it; a reload loses nothing |
| 4 | **Basic skills**: short tool list, `find_tools` / `use_tool`, Auto / Quick / Smart, question before large work | At least 17 of 20 Basic requests are right, each with one undo |
| 5 | **Advanced skills**: open composition, layers, masks, shapes, expressions, animators | At least 16 of 20 Advanced requests are right; forbidden tools are refused, also through `use_tool` |
| 6 | **Launch**: admin costs page with AI, pricing page and FAQ text, privacy text, switch on for a few users first | A week of real use costs at most ₹2 per minute charged |

Phases 1 and 2 come first: today's prices should not go live.

### Main files

- Server: `lib/ai/assistant.js`, `lib/ai/gemini.js`, `lib/ai/spend.js`, `lib/ai/runner.js`, `lib/settings.js`,
  `lib/speech.js` (`charge`), `routes/ai.js`, `routes/admin/ai.js`, `prisma/schema.prisma`
- Client: `panels/Assistant.jsx`, `panels/AiPanel.jsx`, `shell/panels.jsx`, `shell/layouts.js`,
  `shell/workspaces.js`, `StudioEditor.jsx`, `CommandPalette.jsx`, the Usage page, `admin/ai-editor`, `admin/costs`

## 8. Risks

| Risk | What we do |
|---|---|
| Google's discount does not apply | Price follows the real cost, and the 10-minute cap stops the request |
| Quick makes poor edits | Phase 1 decides what it may do; Auto moves to Smart |
| Users dislike a price that varies | Range shown before, exact use after, question above 4 minutes |
| Google raises prices | Prices per model become admin settings, not code |
| It changes the wrong thing | Chip shows what it is about, one undo, a checkpoint before each request |

## 9. Decisions for you

1. **Assistant price**: by use as in section 4 (suggested), or fixed: Quick 2 and Smart 5 minutes? Fixed is easier to
   understand, but small changes become dear and large ones lose money.
2. **Free accounts**: 1 AI video and 5 Quick requests, about ₹20 per account that uses all of it?
3. **Another version** from 3 to 5 minutes?
4. **Name**: keep "AI minutes" (suggested), or show "credits" everywhere, for example 1 minute = 10 credits? Credits
   sound more natural for AI, but plans, invoices, pricing page and FAQ would all have to change.

## Sources and how it was calculated

- Google's pricing and caching pages (aistudio.google.com/docs/pricing and /caching), read 2026-12-25. The Flash-Lite price
  is from our own `spend.js` (24 December); today's reading could not confirm it word for word.
- Tool sizes: measured from `lib/mcp/tools.js`, 4 characters per token. Plan and minute costs: `shared/src/billing.js`
  defaults; the live settings in Admin -> Costs were not checked.
- Assumed for the Assistant: 300 to 600 tokens written and 1,500 to 2,500 read back per step. For a video plan: 9,000
  read and 9,000 written.
