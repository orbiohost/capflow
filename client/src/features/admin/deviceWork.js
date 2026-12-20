/*
 * What Framity runs on the viewer's own device (Admin -> On-device processing).
 * Kept by hand next to the code it describes; each entry names the file that does the work, so
 * update this list when a feature moves between the browser and the servers.
 *
 * uses: gpu | cpu | memory | storage | download (one-time model / runtime download)
 */

export const RESOURCES = {
  gpu: { label: 'GPU', hint: 'Graphics chip: WebGL2 shaders, hardware video decode / encode, on-device AI' },
  cpu: { label: 'CPU', hint: 'Processor: JavaScript, WebAssembly, Web Audio' },
  memory: { label: 'Memory', hint: 'Decoded frames and audio held in RAM / video memory' },
  storage: { label: 'Storage', hint: "Kept in the browser's own storage on the device (IndexedDB, Cache Storage)" },
  download: { label: 'One-time download', hint: 'A model or runtime fetched once, then cached on the device' },
};

export const DEVICE_WORK = [
  {
    area: 'Studio preview & playback',
    items: [
      {
        name: 'Live preview rendering',
        what: 'Every frame of the timeline is composited in the browser: layers, transforms, blend modes, text, stickers.',
        uses: ['gpu', 'cpu', 'memory'],
        tech: 'Canvas 2D + WebGL2',
        fallback: 'Weaker devices preview at a lower resolution and frame rate (automatic quality tiers).',
        code: 'studio/engine/compositor.js, player.js, perf.js',
      },
      {
        name: 'Video decoding',
        what: 'Source clips are decoded frame by frame for scrubbing, reverse, speed ramps and export.',
        uses: ['gpu', 'cpu', 'memory'],
        tech: 'WebCodecs (hardware decoder when available) via mediabunny',
        fallback: 'Software decoding if the hardware decoder fails (Settings: hardware video off).',
        code: 'studio/engine/frames.js, scrub.js, retime.js',
      },
      {
        name: 'Optimized copies for smooth editing',
        what: 'Videos above 1080p, 10-bit and ProRes files are re-encoded into light copies for editing: 1080p on strong computers, 720p to 360p on weaker ones and phones.',
        uses: ['gpu', 'cpu', 'storage'],
        tech: 'WebCodecs encode',
        fallback: 'Optional; editing uses the original file when optimized playback is off.',
        code: 'studio/media.js (makeProxy), proxyPieces.js',
      },
      {
        name: 'Waveforms & filmstrips',
        what: 'Audio waveforms and thumbnail strips drawn on the timeline.',
        uses: ['cpu', 'storage'],
        tech: 'Web Audio decode + canvas',
        fallback: '—',
        code: 'studio/media.js (getPeaks), components/Timeline.jsx',
      },
    ],
  },
  {
    area: 'Colour, effects & motion',
    items: [
      {
        name: 'Colour grading & shader effects',
        what: 'Exposure, curves, HSL, colour wheels, LUTs, chroma key, masks, mosaic and every shader effect, per clip.',
        uses: ['gpu'],
        tech: 'WebGL2 fragment shaders',
        fallback: 'Effects that need WebGL2 are skipped on devices without it.',
        code: 'studio/engine/gl.js',
      },
      {
        name: 'Smooth motion (frame blending / optical flow)',
        what: 'New in-between frames for slow motion: a coarse-to-fine motion search warps neighbouring frames together.',
        uses: ['gpu', 'memory'],
        tech: 'WebGL2 optical flow',
        fallback: 'While playing, mid-range GPUs estimate motion smaller and low-end ones blend; paused frames and exports are full quality.',
        code: 'studio/engine/retime.js',
      },
    ],
  },
  {
    area: 'AI tools',
    items: [
      {
        name: 'Background removal (AI cutout)',
        what: 'Separates the person from the background on every frame.',
        uses: ['gpu', 'download'],
        tech: 'MediaPipe Selfie Segmenter',
        size: 'small model, under 1 MB',
        fallback: 'Runs on the CPU if the GPU delegate is unavailable.',
        code: 'studio/engine/ai.js (segmentFrame)',
      },
      {
        name: 'Face detection & auto-reframe',
        what: 'Finds faces to keep them in frame when changing aspect ratio and for face tracking.',
        uses: ['gpu', 'download'],
        tech: 'MediaPipe BlazeFace',
        size: 'under 1 MB',
        fallback: 'CPU delegate.',
        code: 'studio/engine/ai.js (detectFaces, trackFaces)',
      },
      {
        name: 'Tracking, stabilisation, scene detection, auto colour, highlights',
        what: 'Motion tracking, shake analysis, cut detection, one-tap colour fix and highlight scoring on sampled frames.',
        uses: ['cpu', 'memory'],
        tech: 'JavaScript on sampled frames',
        fallback: '—',
        code: 'studio/engine/ai.js',
      },
    ],
  },
  {
    area: 'Transitions',
    items: [
      {
        name: 'Face morph',
        what: 'With a face in both shots, a 478-point face mesh lines up eyes, mouth and jaw and morphs one face into the other.',
        uses: ['gpu', 'cpu', 'download'],
        tech: 'MediaPipe Face Landmarker + WebGL2 mesh warp',
        size: 'about 4 MB',
        fallback: 'No face in a shot: the optical-flow morph below. Low-end devices dissolve while playing.',
        code: 'studio/engine/faceMorph.js',
      },
      {
        name: 'AI cutout transitions',
        what: 'Cuts the subject out of the next clip (a person, or the main object), moves it in over the current clip, then reveals the rest of the next clip behind it.',
        uses: ['gpu', 'cpu', 'download'],
        tech: 'MediaPipe selfie segmenter + face detector (people), EfficientDet-Lite0 object detector + Magic Touch interactive segmenter (objects)',
        size: 'about 15 MB',
        fallback: 'No clear subject, or models still loading: the whole clip makes the same move.',
        code: 'studio/engine/subjectCutout.js',
      },
      {
        name: 'AI morph (optical flow)',
        what: 'Lines the two shots up, then a GPU motion search slides matching shapes into each other.',
        uses: ['gpu', 'cpu', 'memory'],
        tech: 'Correlation alignment (CPU) + WebGL2 optical flow',
        fallback: 'Unrelated shots or devices without float GPU targets get a dissolve.',
        code: 'studio/engine/morph.js',
      },
      {
        name: 'All other transitions (100+)',
        what: 'Slides, wipes, zooms, glitches, light leaks, motion tweens…',
        uses: ['gpu', 'cpu'],
        tech: 'Canvas 2D (GPU-accelerated in the browser)',
        fallback: '—',
        code: 'studio/engine/draw.js',
      },
    ],
  },
  {
    area: 'Audio',
    items: [
      {
        name: 'Mixing & playback',
        what: 'Every audio track mixed live with volume keyframes, fades and auto-ducking under voice.',
        uses: ['cpu'],
        tech: 'Web Audio',
        fallback: '—',
        code: 'studio/engine/audio.js',
      },
      {
        name: 'Voice effects, pitch, EQ, noise reduction',
        what: 'Pitch shifting, voice changers, 3-band EQ, hum filter and voice enhance.',
        uses: ['cpu'],
        tech: 'Web Audio + DSP in JavaScript',
        fallback: '—',
        code: 'studio/engine/audio.js',
      },
      {
        name: 'Beat & silence detection, generated music and SFX',
        what: 'Beat markers, auto silence cut, and the built-in synthesized sound effects and music beds.',
        uses: ['cpu'],
        tech: 'JavaScript DSP, OfflineAudioContext',
        fallback: '—',
        code: 'studio/engine/audio.js',
      },
    ],
  },
  {
    area: 'Export',
    items: [
      {
        name: 'Studio video export',
        what: 'The whole edit is rendered and encoded to MP4 / WebM on the device: the heaviest job users run.',
        uses: ['gpu', 'cpu', 'memory'],
        tech: 'Compositor + WebCodecs encoder (hardware when available) via mediabunny',
        fallback: 'Software encoding when the hardware encoder is unavailable or turned off.',
        code: 'studio/engine/export.js',
      },
      {
        name: 'Audio, GIF and still-frame export',
        what: 'Offline audio mix-down, animated GIFs and single-frame PNG / JPEG.',
        uses: ['cpu', 'memory'],
        tech: 'OfflineAudioContext, GIF encoder in JavaScript, canvas',
        fallback: '—',
        code: 'studio/engine/export.js, gif.js',
      },
    ],
  },
  {
    area: 'Storage & offline',
    items: [
      {
        name: 'Studio projects & media',
        what: 'Projects, imported videos, optimized copies and waveforms are stored on the device (each file once, however many projects use it).',
        uses: ['storage'],
        tech: 'IndexedDB',
        fallback: 'The installed app asks for protected storage so the browser does not clear it.',
        code: 'studio/db.js',
      },
      {
        name: 'Caption editor video cache',
        what: 'The editor keeps a local copy of the project video so reopening it is instant.',
        uses: ['storage'],
        tech: 'Cache Storage',
        fallback: 'Streams from the server when nothing is cached.',
        code: 'captions/editor/videoCache.js',
      },
      {
        name: 'App cache (installed app)',
        what: 'App code, fonts, icons and the MediaPipe runtime and models are kept on the device for fast starts.',
        uses: ['storage', 'download'],
        tech: 'Service worker',
        size: 'about 20 MB AI runtime, cached on first use',
        fallback: 'Without it the site simply loads from the network.',
        code: 'public/sw.js',
      },
    ],
  },
];

/** For contrast: what still runs on Framity's servers (and costs money per use). */
export const SERVER_WORK = [
  { name: 'Speech-to-text', what: 'Framity Studio and Framity Nova transcription.', where: 'Modal GPU workers', code: 'server/worker/transcription.py, nova.py' },
  { name: 'Caption translation', what: 'English / Hindi / Hinglish caption translation.', where: 'Worker', code: 'server/worker/translation.py' },
  { name: 'Caption video export', what: 'Burning captions into the video in the caption editor.', where: 'Worker (ffmpeg)', code: 'server/worker/exports.py' },
  { name: 'Upload processing', what: 'Optimising uploaded videos and creating the editor preview.', where: 'Worker (ffmpeg)', code: 'server/worker/media.py' },
  { name: 'Storage & sync', what: 'Caption projects, Studio cloud sync, brand kits and invoices.', where: 'S3 + database', code: 'server/api' },
];
