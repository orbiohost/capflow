# Plan: voice, music and sound in Studio, and MCP tools that assistants find and use

Status: updated 2026-12-24, **all 9 phases built and checked**. Joins two plans: text to voice with better MCP tools,
and studio audio (effects, music, sound from code). Checked against the code and https://cueito.com/docs.

## 1. Goal

A user in the Studio, or an assistant through MCP (also with the editor closed), can add:

1. **Voice** from text, in Hindi, Hinglish, English and more (Cueito Sona)
2. **Music** in a style, tempo and length
3. **Ready-made sound effects** at exact times
4. **Sound made with code**, for anything the ready-made list lacks

All four are normal project media: in S3, counted in the plan's storage, on an audio track, undoable.
And assistants find the right tool the first time and make videos that look less plain.

## 2. What I found

### Already there

| Needed | There today | Missing |
|---|---|---|
| 12 effects, 6 music styles | `synthSfx()`, `synthMusic()` in `engine/audio.js`; lists in `shared/src/studio/catalog.js` | MCP can't reach them |
| Safe place to run code | `runScript()` in `advanced/scripting.js` | Returns text only |
| Saving a file to a project | `store()` in `mcp/mediaTools.js` | Private; one file and one edit at a time |
| Editor sends a file to the server | `mcp/previews.js` | The same for sound |
| Working with the editor closed | `renderer` and `mcp/hidden.js` | Its ticket may not send sound |
| Music that dips under speech, levels per type | `duck`, `role`, `engine/loudness.js` | Nothing |
| Cueito key | `CUEITO_API_KEY`, used for speech to text | Text to speech |

### Cueito
- **The app's speech model name is dead.** The default `wapi-v1` now answers "does not exist" (checked
  with our key); it is `wapi-core`. Without another name in the settings, every caption job fails there
  first and runs on Modal. The live server's settings were not checked.
- Voice: `POST /v1/audio/speech`, `sona`, 18 voices that each speak all 30 languages, 2,000 characters a
  call, `instructions` up to 300 characters. No streaming, no speed setting, no word times.
- ₹0.93 per 1,000 characters (about a minute of speech); speech to text is ₹0.40 a minute. Charged only
  when sound comes back. Cueito asks that listeners are told the voice is made by AI.

### Why assistants miss our tools and make plain videos
- **Instructions are cut off**: ours are 7,480 characters, Claude Code keeps 4,096 (2,048 before v2.1.296).
- **Apps with tool search see only names first**, and our descriptions lack words people use ("logo
  reveal", "typewriter", "B-roll", "voiceover").
- **107 tools, about 45,000 tokens**, for apps without tool search.
- **The live server lacks four tools** of this branch: `ai_video`, `edit_shape_contents`,
  `interpret_footage`, `set_composition_timing`. They arrive with a deploy.
- `list_catalog` gives bare names, with no word on the look. The ready-made jobs say "nothing flashy" and
  "not more". `review_video` finds mistakes, never dullness.

### Changed from the studio audio plan, and why

| It said | Now | Why |
|---|---|---|
| Export `store()`, one Ctrl+Z per call | New `storeMany()`: several files, many placements, **one** edit | `store()` makes one edit per file: 5 effects would be 5 undos, and a failure halfway leaves half |
| `add_voiceover` with 30 lines answers at once | Long work goes on in the background, read with `check_work` | Assistants give up after about a minute. `check_work` asks only the editor today and must learn server work |
| Music `volume` 0.5, and loudness targets | Level comes from the loudness target; `volume` is a change on top | Two rules for the same thing |
| Effects placed by their start | Also `align: "peak"` | "Boom on the cut" without calculating |
| Sound kit as written | Numbers are checked | `f: 0`, a missing `f` or a negative `f2` filled the sound with NaN; now a clear message |
| `runScript` without network | Must be asked for | It blocks the network only when called with `host` |
| Check if `wapi-v1` still works | It does not | See above |
| Voice goes in `LibraryPanels.jsx` | One new **Sound** panel for all four | Asked for: a new panel. Keeps one home per setting |
| New `voiceCharsPerMonth` allowance | Suggested: the AI minutes users already have | No second counter, and minute packs work at once. Still your choice |
| `duplicate_project` left for later | Phase 6 | You asked for all the features |

Confirmed: `OfflineAudioContext` does not exist in a Web Worker, so code from an assistant calculates its
samples there with the kit. It never moves to the page.

## 3. The Sound panel

One panel replaces the "Music & sound" page of Libraries. It is in Window, Ctrl+K and the phone's tool bar.

    +- Sound -------------------------------+
    | [ Voice ] [ Music ] [ Effects ] [Code]|
    |---------------------------------------|
    | ( Write )  ( Record )                 |
    | +-----------------------------------+ |
    | | Type or paste what to say...      | |
    | +-----------------------------------+ |
    | 240 characters, about 15 s, 0.3 min   |
    | Use: selected text | all captions     |
    |                                       |
    | Voice    All  Women  Men  Indian      |
    | (>) Asha     Warm young woman       * |
    | (>) Kabir    Calm young man           |
    | (>) Vikram   News anchor              |
    |                                       |
    | How to say it                         |
    | Normal  Cheerful  Calm  News  Story   |
    | [ your own words...                 ] |
    |                                       |
    | [ Listen ]      [ Add to timeline ]   |
    +---------------------------------------+

- **Voice**: 18 samples made once, so trying voices is free. Minutes are used on "Listen"; "Add" uses that
  same sound. The recorder of today is under "Record". Captions are read at their own times; a line that
  is too long is marked, never sped up quietly. "Add captions" runs the usual captions tool.
- **Music**: today's six styles, plus speed, length ("to the end of the video") and a proper ending.
  Import your own, and "Lower music under speech", stay here.
- **Effects**: today's twelve, and "put the loudest moment on the playhead".
- **Code** (Advanced only): small editor, the kit's help, Play, Add.
- Each clip remembers how it was made (`media.made`), so Properties has "Change and make again", which
  keeps its place, volume and effects.
- Voices are marked "AI voice". Hindi labels for everything new.

## 4. The MCP tools

All write tools with `run`, so not inside `batch_edit`; each call is one undo.

| Tool | Arguments | Gives back |
|---|---|---|
| `add_sfx` | `sounds`: 1 to 40 of `{ sound, time, align?, volume? }` | clips and `peak_at`. One sound used five times is stored once |
| `add_music` | `style`, `bpm` 60 to 180, `start`, `duration` up to 180 s (default: whole video), `volume`, fades | clip, bpm, bar times for cuts |
| `generate_sound` | `code` up to 60,000 characters, `duration` up to 180 s, `name`, `role`, `start`, `seed` | clip or media, peak, length |
| `add_voiceover` | `lines`: 1 to 30 of `{ text, start? }` (default 0.3 s after the last), `voice`, `instructions`, `word_times` | per line: clip, start, length, words if asked; minutes used; a warning where lines overlap |
| `update_voiceover` | `clip_id`, new `text`, `voice` or `instructions` | the same clip with new sound and its new length |
| `duplicate_project` | `project_id`, `name`, new `aspect` | new project id, and what to look at |
| `find_tools` | `goal`: "make the logo pop on the beat" | the right tools in order, with an example call |
| `get_guide` | `topic` | how to do one kind of work well |

- `list_catalog` gets `sound_effects`, `music_styles` and `voices`, each with what it suits.
- `word_times` listens to the new voice with Cueito, a second paid call: only when asked.
- Voice uses the user's minutes: the tool says to use it when a voice was asked for or agreed, and
  refuses before spending when too few are left.

## 5. Phases

### Phase 1: Cueito repaired, shared groundwork
- `wapi-core` as default in worker, `.env.example` and admin page; a saved `wapi-v1` is read as
  `wapi-core`. The admin page says when Cueito refuses the model or key.
- `storeMany()` in `mediaTools.js`, with `store()` built on it. A failure removes every file of the call.
- `check_work` also knows work done on the server.

**Done when:** captions run at Cueito again, and three files added in one call are one undo.

**Done** 2026-12-24. The admin page asks Cueito itself, so a wrong model shows right after Save. Server work
is in `mcp/serverWork.js` (used from phase 4). Checked: a real clip went through the worker with an old
saved `wapi-v1`; five files in one edit, with failures in storage, database, placing and quota leaving
nothing behind.
**Learned for phase 4:** the first voice after a quiet time took over 90 s, and 9.5 s once Cueito's GPU
was awake. So: wait up to 150 s, always as background work, and the panel says "Waking up the voice".

### Phase 2: effects and music through MCP
- Server: `mcp/sounds.js` (one-time id per sound, tied to user and project, 2 minutes, 40 MB), the route
  `PUT /projects/:id/agent/sounds/:soundId`, that one route in `hidden.js`, labels in `presence.js`,
  `soundTools.js` with `add_sfx` and `add_music`.
- Client: `agent/sound.js`; `sound` in `ANSWERS` and `ONE_EDITOR` of `agent/link.js`.
- `synthMusic()` takes seconds, ends on a bar with a fade, and varies between parts so it loops less.

**Done when:** 5 effects and music for a 51 s video work with the editor open and closed, one undo each.

### Phase 3: sound from code
- `studio/audio/kit.js` (appendix), a second worker source in `scripting.js` that hands back left and
  right, no network, 20 s limit. Checked before use: length, real numbers, peak under -1 dBFS, not silent.
- `generate_sound`, with the kit's functions and one example in its description.

**Done when:** the example plays, `while (true) {}` stops with a clear message, and `fetch()` fails.

### Phase 4: voice on the server and through MCP
- `api/src/lib/speech.js`: key from `config.js`, never sent out. Splits long text at sentence ends, asks
  for WAV, joins it. 2 at once, retries only 429, 500, 503 and 504, honours `retry-after`. A cache per user makes
  the same request free. Users read "Voice is not available right now"; the log has the reason.
- Charging in one place, after the sound is ready: plan minutes, then packs, shown on the Usage page.
- Studio routes for voices and making one, limited per user. `add_voiceover`, `update_voiceover`.

**Done when:** Hindi, Hinglish and English lines land at the right times, a wrong voice gives the list,
and without minutes or credit nothing is added or charged.

### Phase 5: the Sound panel
Section 3, on computer, tablet and phone. Old saved layouts open with the panel in place, Ctrl+K and the
tour lead to it, and the old page is gone from Libraries.

### Phase 6: `duplicate_project`
- Copies the project with its media (a copy exists only in the browser today, `db.js`).
- With a new shape it converts sizes: many are px of a 1080-high frame, so in 9:16 they come out 1.78
  times larger. Saved projects and the drawing code stay as they are. Descriptions name the unit.
- Then every layer outside the frame or the safe area is listed.

**Done when:** a 16:9 project becomes 9:16 in one call, text and shapes keep their look, and the original is unchanged.

### Phase 7: tools that get found
- Instructions under 2,000 characters: how to work, then goals with tool names. The rest goes to `get_guide`.
- One pattern for all descriptions: what it makes in the user's words, when to use it, when to use
  another, one short example. Search words first.
- `find_tools`; about 12 everyday tools marked `anthropic/alwaysLoad`.
- A second address with about 25 tools for apps that take few; `use_tool` reaches the rest with the same
  permission checks.
- "Did you mean" for wrong names and arguments. No tool is renamed or removed.

### Phase 8: more creative results
- A line per catalogue entry: look, mood, what it suits. `check:mcp` fails when one is missing.
- `get_guide` "style": about 10 directions (bold social, clean SaaS, cinematic, playful, luxury, news,
  Indian festive...), each with fonts, colours, movement, transitions, sound and tools.
- Working order: direction, script, **voice, scenes timed to it, music, effects on the cuts**, look, improve.
  About one effect per cut at most.
- `review_video` adds ideas: one transition everywhere, titles that only fade, nothing moving for long, no
  sound. Never as errors, and quiet when plain was asked for.
- Ready-made jobs lose the lines that hold back. New: kinetic text, product launch, explainer with voice.

### Phase 9: checks
- `check:mcp`: wrong input for each tool, one-time sound ids, the closed editor's rights, a stand-in Cueito
  (good, 402, 429 then good, timeout), never charged twice, description pattern and length, and 60
  everyday requests that must find the right tool in the first three (before and after).
- By hand: editor open and closed, two tabs, Pause AI meanwhile, storage full, phone, Chrome and Safari.
- A few real voices (a few rupees of credit). Three one-line video requests, before and after.
- Lint, build, old projects unchanged.

## 6. Limits and safety
- Assistants' code runs only in the sandboxed worker, never in Node and never on the page.
- Every file is checked by its content; Pause AI stops sound too; 60 made sounds an hour per user.
- Levels: voice -16, music -22, effects -20, ambience -28 LUFS, as in `engine/loudness.js`.

## 7. Decisions (the user started phase 1 with both suggestions)
1. **Price of a voice.** 1,000 characters = 1 AI minute, from the minutes users have. It costs us
   ₹0.93, at most about ₹19 of a ₹99 plan. The other way: a monthly character allowance per plan.
2. **Free plan.** Effects, music and code for everyone; voice within the 2 free minutes.

## 8. Not in this plan
Music from an AI model (licence and cost), copying a person's voice (needs proof of consent, and Cueito
does not offer it), live streaming of voice, background removal through Cueito.

## Appendix: the sound kit

Tested in Node on 2026-12-24: same seed, same sound; filters work; 60 s of simple music takes under 1 s;
wrong numbers are refused. Not yet tested in the Studio's worker.

```js
function makeKit(rate, duration, seed) {
  const N = Math.ceil(rate * duration);
  let s = seed >>> 0 || 1;
  const random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const midi = (n) => 440 * 2 ** ((n - 69) / 12);
  const WAVES = {
    sine: (p) => Math.sin(2 * Math.PI * p),
    square: (p) => (p < 0.5 ? 1 : -1),
    saw: (p) => 2 * p - 1,
    triangle: (p) => 1 - 4 * Math.abs(p - 0.5),
  };
  // a wrong number stops with its name, instead of filling the sound with NaN
  const need = (v, name, min, max) => {
    if (typeof v !== 'number' || !(v >= min && v <= max)) throw new Error(`${name} must be a number from ${min} to ${max}`);
    return v;
  };
  const hertz = (v, name) => need(v, name, 1, rate / 2);
  const len = (d) => Math.max(1, Math.ceil(need(d, 'd (seconds)', 0.001, duration) * rate));
  // attack a, then an exponential fall that reaches -60 dB at the end; no click at either end
  const shaped = (out, a, gain) => {
    need(gain, 'gain', 0, 4);
    const up = Math.max(1, Math.round(Math.max(need(a, 'a (attack)', 0, duration), 0.002) * rate)), fall = 0.001 ** (1 / Math.max(1, out.length - up));
    for (let i = 0, g = gain; i < out.length; i++) out[i] *= i < up ? (gain * i) / up : (g *= fall);
    return out;
  };
  const kit = {
    rate, duration, random, midi,
    tone({ f, f2, d = 0.3, a = 0.005, wave = 'sine', gain = 0.5 } = {}) {
      hertz(f, 'f (hertz)');
      if (f2 !== undefined) hertz(f2, 'f2 (hertz)');
      const out = new Float32Array(len(d)), w = Object.hasOwn(WAVES, wave) && WAVES[wave];
      if (!w) throw new Error(`wave: ${Object.keys(WAVES).join(', ')}`);
      const step = f2 ? (f2 / f) ** (1 / out.length) : 1;
      for (let i = 0, p = 0, dp = f / rate; i < out.length; i++, dp *= step) {
        out[i] = w(p);
        p = (p + dp) % 1;
      }
      return shaped(out, a, gain);
    },
    noise({ d = 0.3, a = 0.005, gain = 0.5 } = {}) {
      const out = new Float32Array(len(d));
      for (let i = 0; i < out.length; i++) out[i] = random() * 2 - 1;
      return shaped(out, a, gain);
    },
    // two-pole state variable filter; f2 sweeps it
    filter(x, { type = 'lowpass', f = 1000, f2, q = 0.7 } = {}) {
      if (!['lowpass', 'highpass', 'bandpass'].includes(type)) throw new Error('filter type: lowpass, highpass, bandpass');
      hertz(f, 'f (hertz)');
      if (f2 !== undefined) hertz(f2, 'f2 (hertz)');
      need(q, 'q', 0.1, 30);
      const out = new Float32Array(x.length), k = 1 / q, step = f2 ? (f2 / f) ** (1 / x.length) : 1;
      const coef = (hz) => Math.tan((Math.PI * Math.min(hz, rate * 0.45)) / rate);
      let b = 0, c = 0, hz = f, g = coef(f);
      for (let i = 0; i < x.length; i++) {
        if (f2 && i % 16 === 0) (g = coef(hz)), (hz *= step ** 16);
        const v1 = (b + g * (x[i] - c)) / (1 + g * (g + k)), v2 = c + g * v1;
        b = 2 * v1 - b;
        c = 2 * v2 - c;
        out[i] = type === 'lowpass' ? v2 : type === 'bandpass' ? v1 * k : x[i] - k * v1 - v2;
      }
      return out;
    },
    left: new Float32Array(N),
    right: new Float32Array(N),
    add(x, at = 0, { gain = 1, pan = 0 } = {}) {
      need(at, 'at (seconds)', -duration, duration), need(gain, 'gain', 0, 4), need(pan, 'pan', -1, 1);
      const o = Math.round(at * rate), l = gain * Math.cos(((pan + 1) * Math.PI) / 4), r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
      for (let i = Math.max(0, -o); i < x.length && o + i < N; i++) (kit.left[o + i] += x[i] * l), (kit.right[o + i] += x[i] * r);
    },
  };
  return kit;
}
```

Example for the description of `generate_sound`:

```js
// whoosh that lands on a hit at 0.6 s
const air = kit.filter(kit.noise({ d: 0.9, a: 0.55, gain: 0.9 }), { type: 'bandpass', f: 300, f2: 6000, q: 1.5 });
kit.add(air, 0, { pan: -0.3 });
kit.add(kit.tone({ f: 90, f2: 35, d: 0.9, gain: 0.8 }), 0.6);
for (const [i, n] of [72, 76, 79].entries())
  kit.add(kit.tone({ f: kit.midi(n), d: 0.8, gain: 0.15 }), 0.6 + i * 0.05, { pan: 0.3 });
```

The worker runs it like this:

```js
const kit = makeKit(48000, m.duration, m.seed);
await new AsyncFunction('kit', 'console', m.code)(kit, console);
postMessage({ type: 'sound', left: kit.left, right: kit.right }, [kit.left.buffer, kit.right.buffer]);
```

## Results (2026-12-24)

- Everything in phases 1 to 9 is built. `check:mcp`, lint, the client build and the catalogue check pass.
- 60 everyday requests: the right tool was in the first three for 44 of 60 with the old descriptions, now for all 60.
- 115 tools at `/api/mcp`, 26 everyday ones at `/api/mcp/short` (`use_tool` reaches the others from there).
  The instructions are 1,812 characters (they were 7,480 and were cut off).
- Over 4,000 wrong inputs give a clear sentence. A wrong name gives "Did you mean…".
- Checked in the real editor: voice, music, effects, code sound, a 9:16 copy, review with ideas, and old saved
  layouts in Basic and Advanced. Checked with the real Cueito: 18 voice samples, and Hindi lines through `add_voiceover`.
- The live server needs `CUEITO_API_KEY` for voices. A saved `wapi-v1` model name is read as `wapi-core`.

## Cueito update (2026-12-25)

Checked against https://cueito.com/docs and with the real API.

- **Voices:** 12 new ones (32 now). Priya, Rohan, Zara and Emma have new descriptions, and new samples to match.
- **Delivery:** `emotion` (26), `style` (15), `strength`, and "Another take" (`seed`) replace the six moods, in the Sound
  panel, `add_voiceover` and `update_voiceover`. `[happy]` or `[whisper]` inside a text changes the voice from there on;
  a text cut into pieces keeps its direction. Clips made before keep their old mood as "own words".
- **The same seed gave two different readings** in our test, although the docs say it repeats. So the app only uses it to
  ask for another take, never promises the same one.
- **Hinglish captions** ask for `language=hinglish`. Before, "service center" could come back as "sarvis sentar". When
  Cueito refuses it (400), the old way (Hindi with a prompt) is used.
- **Not used:** speaker labels, async jobs, and the fields that still answer
  `feature_unavailable` (vocabulary, smart mode, translation).
- **Photo cutout (Kiwi):** "Cut out a photo" in the AI tools and in Mask & cutout, and the tool `cut_out_photo`. Any subject,
  0.25 AI minutes a photo ($0.005 for us), once per photo. The clip keeps its place, keyframes and effects; the photo stays
  in the media (`cutoutOf` on the new entry), so going back is free. Rotated phone photos come back the right way up.
