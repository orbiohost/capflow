# Plan: new logo, credits instead of AI minutes, new prices, and Lune Lite / Lune High

Status: 2026-12-25. **All 7 phases built, tested and released.** Builds on `AI-ASSISTANT-AND-CREDITS-PLAN.md`; where the two differ,
this one counts. All costs at **$1 = ₹96** (the last rate found was ₹95.89, 18 September 2026; the app's default is ₹88,
so every dollar bill is about 9% dearer than the app shows). Prices are without GST.

## 1. The two models

| Shown to users | What it is | Who gets it | Good for |
|---|---|---|---|
| **Lune Lite** | Cueito `lune` | Free and paid | Titles, colours, cuts, captions, sound levels, questions |
| **Lune High** | Google Gemini (`gemini-3.8-flash`, the only Google model since 2026-12-25) | Paid only | Large changes, layers, masks, animation, AI videos |

Paid users see **Auto / Lune Lite / Lune High**. Auto uses Lite for small changes and High for large ones. Free users see
Lune High with a lock that opens the upgrade window.

**Facts about Cueito's Lune** (cueito.com/docs/reference): there is one model, no Lite or High. $0.20 per million tokens, read and
written alike, no discount for repeated text. Text only: it can't see pictures or video. 32,768 tokens for everything
together, 4,096 for an answer. By default 60 requests a minute; its pages disagree on 2 or 10 at once.

### Lune, measured on our 40 test requests (2026-12-25, one made-up project, real Cueito calls)

| | Lune | Gemini Flash-Lite (today's "Quick") |
|---|---|---|
| Basic requests right | **16 of 20** | 20 of 20 |
| Advanced requests right | **8 of 20** | 19 of 20 |
| Average cost, Basic / Advanced | ₹0.76 / ₹1.83 | ₹0.64 / ₹0.83 |

What this means:

- Lune is good enough for simple edits, not yet for advanced work. It also sometimes says "done" when the change is wrong.
- It is not cheaper than Flash-Lite: it re-reads our whole tool list at full price in every step, and when stuck
  it tried up to 15 steps.
- One tool (`set_keyframes`) was refused until `maxItems: 2000` was taken out of its description.

So Lune Lite needs work first (phase 3): a shorter tool list, at most 6 steps, names it gets wrong accepted
(`transform.y` for `y`), a check that something really changed, and advanced requests sent to Lune High.
Goal: 18 of 20 Basic requests at ₹0.60 or less.

**Lune can't make AI videos.** It can't look at photos or clips, and a video plan is estimated at about 9,000 tokens, over
its limit. AI videos therefore always use Lune High, with Flash-Lite looking at the files.

Since 2026-12-25 `gemini-3.8-flash` is the only Google model: it plans, looks at the files, checks, does Lune
High's work, and stands in for Lite when Cueito is down. Whatever this file says about Flash-Lite and Helium is
history. Its price until 31 December 2026: $0.75 read, $0.075 read again, $3.75 written per 1M tokens; from
1 January 2027 $1.50, $0.15 and $7.50, which is what Admin -> AI Editor counts with already. When Google is
away and nothing was changed yet, Lune Lite does High's request, at Lite's price, and the answer says so.

## 2. What everything costs us, and its price in credits

**1 AI minute of today = 10 credits.** One credit may cost us at most about ₹0.20 for AI and ₹0.23 for captions.

| Action | Costs us | **Credits** |
|---|---|---|
| Captions (speech to text), 1 minute | ₹2.28: Cueito ₹0.41, storage and transfer ₹1.87 | **10** |
| AI voice, 1,000 characters | ₹0.96 | **5** (today 10) |
| Photo cutout, 1 photo | ₹0.48 | **3** |
| Assistant, **Lune Lite** | ₹0.76 Basic, measured | **By use, usually 2 to 5, never over 8** |
| Assistant, **Lune High** | ₹2.66 Basic, ₹3.52 Advanced, measured on 8 requests | **By use, usually 15 to 40 (16, 20, 28 and 37 measured after it was built); asks above 40, never over 100** |
| AI video with **Lune Lite** (added after release; every plan). Lune writes the plan (₹0.08 measured), Google's small model looks at the files | about ₹2 to ₹6, *estimate* | **40**, another version 25, a new plan 5, a scene 2 |
| AI video with **Lune High** | ₹13 to ₹17 with cutouts, *estimate* | **80** |
| Another version of it | ₹10, *estimate* | **50** |
| A new plan for it, after 1 free | ₹7.75, *estimate* | **40** |
| One scene again, after 3 free | ₹2.30, *estimate* | **12** |
| Remove silence, reframe, video cut-out, beats, tracking, music, sound effects, export | ₹0: on the user's device | **Free** |

- Always whole credits, rounded up. The price or usual range is shown **before**, the exact number **after**.
- Failed, or the Assistant could not do it: free. Undo does not give credits back.
- **Plan credits are used first, then bought credits.** Plan credits start again on the 1st; bought ones never expire.
- From 12 January 2027 Google charges more for storing repeated text on Gemini 4 models: up to 15% on Lune High. Its price follows by itself
  once "read" is set to 1.875 in Admin.

## 3. New plans

| | Free | Mini | Basic | **Plus** | Pro |
|---|---|---|---|---|---|
| Price a month | ₹0 | **₹99** | **₹199** | **₹399** | **₹799** |
| Price a year (2 months free) | | ₹990 | ₹1,990 | ₹3,990 | ₹7,990 |
| **Credits a month** | **50, once** | **200** | **450** | **950** | **2,000** |
| Models | Lune Lite | Lite + High | Lite + High | Lite + High | Lite + High |
| Storage | 200 MB | 2 GB | 5 GB | 10 GB | 25 GB |
| Export | 720p, watermark | 1080p | 1080p | Up to 4K | Up to 4K |

What the credits are enough for, **one or the other, not all together**:

| | Free | Mini | Basic | Plus | Pro |
|---|---|---|---|---|---|
| Captions, minutes | 5 | 20 | 45 | 95 | 200 |
| Lune Lite changes (about 4) | 12 | 50 | 112 | 237 | 500 |
| Lune High changes (about 16) | None | 12 | 28 | 59 | 125 |
| AI videos (80) | None | 2 | 5 | 11 | 25 |
| AI voice, characters | 10,000 | 40,000 | 90,000 | 190,000 | 400,000 |
| Photo cutouts | 16 | 66 | 150 | 316 | 666 |

### What is left for us

After the payment fee, full storage and **every credit used**, before the fixed ₹1,800 a month:

| Plan | All on captions (worst case) | All on AI | Typical, 60% used | Yearly, worst case |
|---|---|---|---|---|
| Mini ₹99 | ₹46 (46%) | ₹51 (52%) | ₹66 (67%) | 36% |
| Basic ₹199 | ₹79 (40%) | ₹91 (46%) | ₹125 (63%) | 28% |
| Plus ₹399 | ₹148 (37%) | ₹174 (44%) | ₹244 (61%) | 25% |
| Pro ₹799 | ₹262 (33%) | ₹317 (40%) | ₹468 (59%) | 20% |

A free account that uses everything costs us about ₹12, once.

### Credit packs, for paid plans

Today's packs earn almost nothing at ₹96: 15 minutes for ₹39 leaves ₹4, the two larger ones lose about ₹1 each. They also
give far more per rupee than the plans.

| Pack | Price | Left for us, all used |
|---|---|---|
| 100 credits | ₹49 | ₹25 (51%) |
| 300 credits | ₹129 | ₹57 (44%) |
| 700 credits | ₹279 | ₹112 (40%) |

### People who already pay

- Every balance × 10: 34 minutes left become 340 credits. Bought minutes too.
- Whoever has the old Plus (₹499), Pro (₹1,299) or Business (₹4,199) keeps its credits and storage until the paid time ends. Then
  they choose a new plan. Files over the new storage limit are not deleted, but new uploads wait until there is room.
- The old plans are no longer sold. New Plus and Pro get codes of their own: with the old codes, current customers would lose
  storage at once, and `migrate.js` turns the code `pro` into `creator`.

## 4. What users see

- **"Credits" everywhere** in place of "AI minutes": top bar, Studio, AI Editor, Usage, Billing, packs, pricing page, FAQ, invoices, Admin,
  messages when they run out, and the tools of connected AI apps. "Minutes" stays only for the length of a video.
- **Price on every button** that costs credits: "Make captions · 24 credits".
- **Usage page**: one line per use, with the model ("Assistant, Lune High, 14 credits").
- **Pricing page**: credits large, then "enough for…", a small calculator, and a table of what each action costs.
- **Assistant**: Auto / Lune Lite / Lune High, with the usual cost next to each and the credits left.
- **Admin**: credit price per action, prices per model, real cost per credit, rupee rate.

## 5. The new logo

File: `Framity Logo.svg` from the user, a brush-stroke F in pink to yellow and the word "Framity" in white. It is copied to
`client/public/logo/`. Tried at real sizes: `docs/logo-preview.png`.

**What the test showed**

- Large, on our dark pages: works as it is.
- As an icon of 16 to 32 px the thin F almost disappears. A thicker cut of the same F on a tile stays readable.
- On white (invoices, light pages) the word can't be seen. There it is dark.
- In the menu bar the word gets small, because the F is much taller than it. The logo is drawn 36 to 40 px high, not 28.

**Four versions, all made from the one file by a script**

| Version | Used for |
|---|---|
| Full, white word | Menu bar, sign-in, side menu, footer, admin, About |
| Full, dark word | Invoice PDF and anything on white |
| F alone | Closed side menu and small places |
| Icon: thick F on a tile | Browser tab, installed app, Android, Windows, notifications, payment window |

**Where it is changed**

| Place | Files |
|---|---|
| Everywhere the logo is shown in the app | `components/Brand.jsx`, one component for all pages |
| Browser tab, installed app, offline page | `app/icon.svg`, `app/favicon.ico`, `public/icons/*`, `scripts/generate-pwa-icons.mjs`, `public/sw.js` (new cache version) |
| Share picture for WhatsApp and others, Google | `app/opengraph-image.jsx`, `lib/seo.js` |
| Android | launcher icons and splash pictures in `apps/mobile/android/.../res`, its start and offline pages |
| Windows | `apps/desktop/src-tauri/icons/*`, `shell/index.html` |
| Invoice PDF (has no logo today) | `server/api/src/lib/invoice-pdf.js` |
| Watermark of free exports | Today the word "Framity" as text; becomes the logo. Lottie export keeps the text |
| Home page pictures that show the app | Taken again last, because credits change those screens too |

The app's pink moves from #FF3377 to the logo's #FF3970; yellow is already the same. Buttons keep their orange.

Already installed apps: Android and Windows show the new icon after their next update. Phones that added the website to the
home screen may keep the old icon for some days.

## 6. Phases

| # | Phase | Done when |
|---|---|---|
| 1 | **New logo**: the four versions, all places of section 5 except the home page pictures. Can go live on its own | No old logo left; looked at in the browser tab, on computer and phone, in an invoice and in a free export |
| 2 | **Credits underneath**: new fields for credits (old ones stay, as a way back), balances × 10, one price list used by server and worker, saved Admin settings converted | Test accounts of every kind keep the right balance; captions, voice, cutout, Assistant and video take the right credits, also two at once |
| 3 | **Lune Lite**: Cueito connection, shorter tool list, 6 steps, check of the result, stand-in | 18 of 20 Basic requests right at ₹0.60 or less |
| 4 | **Lune High and access**: names, Auto, lock for Free checked on the server too | A free account can't reach Lune High, also not by a direct request |
| 5 | **Plans, packs, billing**: four paid plans, new packs, old plans kept for their owners, invoices | A test purchase of each plan and pack gives the right credits |
| 6 | **All screens and texts**: section 4, and new home page pictures with the new logo | No "AI minutes" left in the app; checked on computer and phone |
| 7 | **Check and launch**: all tests, one real AI video to replace the estimates, first week watched in Admin | A credit costs us ₹0.23 or less |

Phases 2, 5 and 6 go live together, so nobody sees half of each.

## 7. Decisions for you

1. **The name "Lune High" for Gemini.** Lune is Cueito's name. If Cueito is not your company, ask them first. The upload notice and
   FAQ must keep saying that files go to Google.
2. **Free AI video.** Today every new account gets one free (about ₹13). With "only Lune Lite in Free" it goes away. Suggested: yes.
3. **Business (₹4,199)** is not in your list. Suggested: stop selling it; large customers write to us.
4. **Lune Lite may miss its goal** in phase 3. Suggested then: Flash-Lite does its work under the same name, at about the same cost.

5. **Tile of the app icon**: pink to orange with a white F (suggested, clearest when small), or black with the coloured F.

## Sources

- Cueito: cueito.com, /docs/reference, /llms.txt, /terms (read 2026-12-25). It may add GST, which is not in these costs.
- Gemini: the measurements in `AI-ASSISTANT-AND-CREDITS-PLAN.md`, moved from ₹88 to ₹96.
- Storage, transfer and payment fee: `server/shared/src/billing.js`. The live values in Admin -> Costs were not checked.
- Rupee: [Deccan Herald, 18 September 2026](https://www.deccanherald.com/business/rupee-closes-unchanged-at-9589-against-us-dollar-4150798)
