# Caption templates

There are two kinds of template, and `TEMPLATES` joins them:

- **Animated designs** in `src/design/builtin/` (ids `design:fx-…`): several fonts in one caption,
  keyframed motion, karaoke fills, scrolling lyrics. They come first in the Song Lyrics, Creator and
  Hindi tabs. To add one, copy an entry in `lyrics.js`, `creator.js` or `hindi.js` there.
- **Plain styles** in this folder, one file per template in `captions/`. The lyric and creator ones show
  under the Classic tab. Only these (`PRESETS`) go into the database seed.

```
templates/
  categories.js     the tabs (Song Lyrics, Creator, Hindi & Hinglish, Classic) and their sample phrases
  styles.js         styling blocks: glow, outline, hardShadow, softShadow, noShadow, lineBox, layout
  define.js         defineTemplate(): fills in defaults and checks the template
  index.js          joins every tab, and the built-in designs, into TEMPLATES
  captions/
    lyrics/  creator/  hindi/
      index.js      the tab's templates, in the order the gallery shows them
      <name>.js     one template
```

Everything else in the app (editor, gallery, landing page, database seed, export) reads from
`TEMPLATES`, so a new file here shows up everywhere once it is in its tab's `index.js`.

## Adding a template

1. Copy a template close to what you want, e.g. `captions/creator/hormozi-punch.js` → `captions/creator/my-style.js`.
2. Give it a new `id` (lowercase-with-dashes) and a new `name`. Both must be unique.
3. Change the style. Only list what differs from `DEFAULT_STYLE` in `src/presets.js`.
4. Import it in `captions/creator/index.js` and put it in the list where it should appear.
5. Run `npm run seed` in `server/` so the database presets pick it up.

```js
import { defineTemplate } from '../../define.js';
import { outline, hardShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-my-style',
  name: 'My Style',
  category: 'creator',
  tags: ['Outline', 'Caps'],
  description: 'One line for the gallery card',
  mood: ['#0a0a0a', '#404040'],        // card background gradient, from → to
  // sample: 'custom preview phrase',  // optional, otherwise the tab's sample
  style: {
    fontFamily: 'Montserrat',
    fontSize: 70,                      // px on a 1080x1920 frame
    uppercase: true,
    textColor: '#FFFFFF',
    highlightColor: '#FFE600',
    highlightMode: 'word-swap',        // word-swap | karaoke | box | scale | none
    animation: 'pop',                  // any id from src/animations.js
    ...outline('#000000', 5),
    ...hardShadow('#000000', 0, 6),
    ...layout({ words: 3, lines: 2, chars: 18, y: 70 }),
  },
});
```

## Rules

- **Fonts**: only families listed in `src/fonts.js` (they are the files in `server/assets/fonts`).
  Anything else would preview in one font and export in another, so `defineTemplate` refuses it.
  For Hindi text pick one from `DEVANAGARI_FONTS`.
- **Ids never change** once a template has shipped. Projects remember the id they used.
- **Names never change either** — the seed script matches database presets by name.
- Mistakes (bad colour, unknown animation, size out of range, duplicate id) throw on import
  with the template's id in the message, so you see them as soon as the dev server reloads.

## A new tab

Add it to `categories.js`, make a folder in `captions/` with an `index.js` like the others, and add it to
`TEMPLATES` in `index.js`.

## Designs from the admin Design Studio

Templates in this folder are written in code. Caption styles can also be built visually in
**Admin → Design Studio → Caption styles** (`client/src/features/design-studio`). Those are stored
in the `CaptionDesign` collection, validated by `src/design/captionDesign.js`, and drawn by the
motion engine in `client/src/features/motion/engine/renderDesign.js`, the same code in the
designer, the template picker, the Studio preview and the export.

A user who applies one gets the design's `base` style plus `designId`; the Studio renderer
draws any style with a `designId` through the motion engine and falls back to the normal
renderer if the design can't be loaded. Words can carry `tag: "<word style id>"` for word
styles whose rule is "Tagged words".
