# Plan: same colours when playing, voice speed and pitch, and a media converter

Status: 2026-12-24. All three parts are built and tested in the browser, also in the production build.

## 1. The picture is darker while playing than when paused

### What was found (measured with test clips, in the lab page and in the editor)

A paused frame comes from the frame decoder, a playing clip is a `<video>`. A video's colour label says how
its numbers become colours: the matrix (BT.709 / BT.601) and the range (standard / full).

| File | Dark grey (should be about 63) playing | paused | Why |
|---|---|---|---|
| H.264, label complete in the file's header | 63 | 63 | |
| Full range, label only inside the video stream (many phones, apps) | **54** | 63 | `<video>` looks in the header, finds nothing, guesses standard range |
| BT.601, label only in the stream | red 212,74,48 | red 200,61,51 | it guesses BT.709 |
| Below 720p without any label | BT.601 | BT.709 | the two guess differently |
| HDR (HLG, PQ) | same | same | labelled |
| Every effect, look and blend tried | same | same | |

So: full-range clips play with darker shadows and jump to their real, lighter picture on pause. The paused
picture and the export were right.

### The fix
- `colourLabel.js` settles one label per file. Decoders get it (`openVideoTrack`), and a `<video>` gets the
  file with the label written in its header: 19 bytes, the rest are the same bytes, the stored file is not
  changed. No extra work while playing.
- MKV and fragmented MP4 can't take the label. When the browser would guess wrong, they play from decoded
  frames, as reversed clips already do.
- Light copies of HDR and full-range clips go through a canvas, so their colours match the original too.

**Done when:** playing and paused differ by 0 for all test files.

## 2. Voice: what Cueito can do now

New since the last check: `speed` 0.5 to 2, `pitch` -6 to 6 semitones, both exact; two voices, `zara` and
`veer`; `stream`; custom voices made in the Cueito dashboard.

- Speed and pitch in the Sound panel, kept with the clip ("Change and make again" fills them in), in
  `add_voiceover` (for all or one line) and `update_voiceover`. Normal values are left out, so voices made
  before stay as they were.
- Zara and Veer with samples.
- Not now: `stream` (its sound is 24 kHz instead of 48, and a stream closed early is charged in full), and
  custom voices (they belong to the app's account, so users can't make their own).

## 3. Media converter (Tools)

`/tools/converter`, for every account. **Works on the user's device**: nothing is uploaded, no storage or
minutes are used, no size limit from us.

- **In:** MP4, MOV, MKV, WebM, TS / MTS, MP3, WAV, M4A, AAC, OGG, FLAC, and pictures with HEIC. Several at once.
- **Out:** MP4, MOV, WebM, MKV, GIF; MP3, M4A, WAV, OGG, FLAC; JPG, PNG, WebP.
- **Fast copy:** when only the wrapper changes (most MOV to MP4), picture and sound are copied: seconds, no loss.
- **Ready-made:** plays everywhere, WhatsApp, Reels and Shorts, smaller file, GIF, sound only.
- **More options:** codec, size, shape (crop or bars), frames per second, quality or a target size in MB,
  rotate, mirror, sound on / off, its quality, mono, sample rate, and leave out place and camera details.
- **Per file:** what it is, what will happen, trim, progress with time left, cancel, try again, how much smaller.
- Download one, or all as a zip. Work goes on while the user looks at other pages of the app.
- HDR becomes ordinary colour when it is re-encoded; colours are labelled as in part 1.
- Not readable in browsers: AVI, WMV, FLV, MPG. The page says so. They would need work on our servers.
