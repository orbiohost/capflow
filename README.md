# Framity ⚡
### AI caption generator for short videos (Reels / Shorts / TikTok)

Framity transcribes speech word by word (**faster-whisper / Qwen3-ASR on Modal serverless GPUs**), lets creators edit and style viral caption animations (Hormozi / MrBeast styles) in an interactive editor, and burns the captions into the final MP4 with **FFmpeg + libass**.

---

## Layout

The project is split into two halves. The browser only ever talks to the client, and only the server holds secrets or touches the database.

```
client/                          Next.js UI. No database, no secrets. /api/* is proxied to the server
  src/
    proxy.js                     Sends signed-out visitors on private pages to /login
    app/                         Pages
    features/                    UI grouped by feature
      studio/                    the video editor (timeline, preview, export, captions)
      captions/editor/           caption model + panels the Studio uses (transcript, templates, style)
      dashboard/                 project list + upload modal
    components/                  Navbar, AuthProvider, Modal, ...
    lib/api.js                   fetch wrapper used for every API call
  Dockerfile

server/                          Everything that runs on the backend
  .env / .env.example            The only place secrets live
  package.json                   One npm project for api + shared
  docker-compose.yml
  api/                           Express REST API
    src/
      index.js                   Starts the server + hourly cleanup of expired uploads
      app.js                     Middleware stack and route mounting
      config.js                  Reads and checks the environment (refuses weak secrets)
      routes/                    auth, projects, upload, render, jobs, media, presets, studio, storage, admin
      middleware/                session loading, requireUser/requireAdmin, CSRF check, errors
      lib/                       S3 access, validation, rate limiting, sessions
    prisma/schema.prisma         Database schema (MongoDB)
    scripts/                     seed.js, make-admin.js, prisma.js
    Dockerfile
  worker/                        Python background worker
    worker.py                    Entry point
    framity_worker/
      main.py                    Job loop: claim queued job -> run handler
      jobs/                      transcribe.py, render.py, translate.py
      captions/                  .ass generation: grouping, word layout (HarfBuzz), animations
      transcription.py, hinglish.py, media.py, db.py, config.py, exports.py
    modal_app.py                 GPU speech engines deployed to Modal
    Dockerfile
  shared/                        Presets, styles, schemas, caption grouping, font metrics (used by client and api)
  assets/fonts/                  Caption fonts, used by both the preview and the renderer
  deploy/                        deploy.sh, init-ssl.sh, nginx config, PM2 config, deployment guide
```

```text
browser ──► client (Next.js) ──/api──► api (Express) ──► MongoDB ◄── worker (Python)
                                           │              Jobs          │
                                           └──► Amazon S3 (videos, outputs) ◄─────┘
```

- **client** is only the UI. In development it forwards `/api/*` to the API; in production nginx does that directly.
- **api** handles auth, projects, uploads and media. It never does heavy work: anything slow becomes a **Job** document in MongoDB.
- **worker** loops: claim the oldest queued Job, run the handler for its `type`, write results back.
- The database is the queue. No Redis needed. Scaling means adding workers.

**How a video flows through the app:** the dashboard uploads to `/api/upload`, which saves the file and creates a `transcription` Job. The worker sends the audio to the Modal GPU engine and saves the transcript on the Project. The editor auto-saves through `PUT /api/projects/:id`. Exporting creates a `render` Job; the worker builds the `.ass` file and burns it in with FFmpeg.

## Video Studio (`/studio`) — the editor

There is one editor. Opening a project (`/studio/open/<id>`, old `/editor/<id>` links redirect there)
downloads its video to the browser once and opens it in the Studio with its transcript and caption style.
Captions are tied to that video (source time), so they follow every cut, move and speed change; edits to
the transcript and style are saved back to the project. Captions are drawn on the canvas by
`studio/engine/captionRender.js`, which follows `captions/CaptionText.jsx` and samples the word animations
straight from `captions/captions.css`, so templates look the same everywhere. Export happens in the
browser and applies the plan's limits (watermark, top resolution, transparent exports) from
`GET /api/billing` → `exports`. The server render job (`/api/render`, worker `jobs/render.py`) is no longer
used by the UI.


A multi-track video editor that runs entirely in the browser. Projects and media are stored in the
browser's IndexedDB (`capflow-studio`), not on the server; nothing is uploaded except for Auto captions /
Translate, which reuse the normal Framity upload + transcription pipeline (needs a signed-in account).

```
client/src/features/studio/
  model.js        project document, clips, speed / ramps, keyframes + easing
  ops.js          timeline edits (split, trim, ripple, paste, compound, freeze, cut ranges...)
  store.js        Zustand store, full-document undo / redo, magnetic main track kept compact
  db.js / media.js  IndexedDB storage, import + probing, waveforms, proxies, decode caches
  engine/         compositor (one renderer for preview and export), WebGL colour / effects / keying,
                  audio graph (preview = live AudioContext, export = OfflineAudioContext),
                  export (mediabunny / WebCodecs: MP4, WebM, MOV, GIF, MP3, WAV), AI (MediaPipe + JS analysis)
  components/     editor UI: panels, preview, timeline, inspector, dialogs
```

The MediaPipe WASM runtime is served from `client/public/mediapipe/` (copied from
`node_modules/@mediapipe/tasks-vision/wasm`; recopy after upgrading that package). Its models are fetched
from Google's model storage the first time background removal / face detection is used.

## Security

- Session is a signed **httpOnly** cookie (JS can't read it), `SameSite=Lax`, `Secure` on https. Role and plan are re-read from the database on every request.
- Every write request must come from `APP_URL` (CSRF check on `Origin` / `Sec-Fetch-Site`).
- Rate limits on login (per account and per IP), sign-up, uploads, renders and the API as a whole. Failed logins take the same time whether or not the email exists.
- Uploads stream to disk under random names, only video extensions are accepted, and the file's first bytes are checked. Quota is checked before the body is read.
- All files live in a **private S3 bucket**. `/api/media/...` checks that you own the file (or are an admin), then redirects to a signed S3 link that expires after an hour. Anyone else gets a 404. Uploads go from the browser straight to S3 through a signed form the API hands out (only that one key, a video content type, at most the size declared when the upload started), so the browser never holds AWS credentials. The API then checks the file really is a video before creating the project.
- Strict security headers on both halves. The API container isn't published on the host.
- The server refuses to start with a missing or weak `SESSION_SECRET`.

---

## Quick start (local development)

You need Node.js 20+, Python 3.11+, and FFmpeg with libass (e.g. Gyan.FFmpeg on Windows, `apt install ffmpeg` on Linux).

```bash
# 1. Server: dependencies, config, database
cd server
npm install
cp .env.example .env            # fill in DATABASE_URL, SESSION_SECRET and the S3_* / AWS_* settings
npm run db:push
npm run seed

# 2. Worker (Python)
python -m venv worker/venv
worker/venv/Scripts/python -m pip install -r worker/requirements.txt     # Windows
# worker/venv/bin/python -m pip install -r worker/requirements.txt       # Linux / macOS

# 3. Client
cd ../client
npm install                     # run after the server's npm install (the UI uses server/shared)
```

Run it, each in its own terminal:

```bash
cd server && npm run dev        # API on http://localhost:4000
cd server && npm run worker     # transcription / render / translation worker
cd client && npm run dev        # UI on http://localhost:3000
```

Check the code with ESLint (CI runs it too; errors fail the build, warnings don't):

```bash
cd client && npm run lint
cd server && npm run lint         # also covers server/shared
```

There are no built-in accounts. Register on the site, then make yourself an admin:

```bash
cd server && npm run make-admin -- you@example.com
```

### Setting up the S3 bucket

1. Create a bucket (e.g. `framity-media`) and keep **Block all public access** turned on.
2. Create an IAM user (or role) with access to that bucket only:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": "arn:aws:s3:::framity-media" },
       { "Effect": "Allow",
         "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload"],
         "Resource": "arn:aws:s3:::framity-media/*" }
     ]
   }
   ```
3. Put `S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` in `server/.env`.
4. Recommended: add a lifecycle rule that aborts incomplete multipart uploads after **7 days**. Uploads have no size limit, and a resumable upload token lives 7 days, so a shorter rule would delete the parts of a big upload that is still going. Keep `MAX_UPLOAD_SIZE_MB` at 0 (or unset) in `server/.env` unless you want a server-wide cap.

5. Add a CORS rule so browsers may upload straight to the bucket (S3 → bucket → Permissions → CORS):
   ```json
   [
     {
       "AllowedOrigins": ["https://framity.com", "http://localhost:3000"],
       "AllowedMethods": ["POST", "PUT", "GET"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag", "Content-Length", "Content-Type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
   Put your own domain in `AllowedOrigins`. `POST` is for uploads up to 4.5 GB; `PUT` (with `ETag`
   exposed) is for bigger files, which are sent in parts (S3 caps a single POST at 5 GB), and for
   Studio sync of clips of 16 MB or more, sent in parallel parts for speed (without it sync falls
   back to one slow POST per clip). `GET` lets the editor save a video
   onto the user's device (Cache Storage) so reopening and seeking are instant. Without it the editor
   still works and simply streams the video.

### Storage (the dashboard drive, `/storage`)

Every project gets a folder named after it: caption projects when their upload finishes (with the
video in it), Studio edits on their first sync (an edit opened from a caption project shares that
project's folder). Users can also make folders of their own and upload files to them.

- Media imported, renamed or deleted in the editor reaches the folder on the next cloud sync: the
  server updates the folder on every `PUT /api/studio/projects/:id` (`lib/storage.js`).
- Files uploaded to a project folder appear in the editor's Media panel, and files deleted there
  leave the project (`Folder.removedMediaIds`). The editor looks every 30 s and when the tab comes
  back (`client/src/features/studio/storage.js`).
- The Media panel's Storage button imports files from any folder into the project.
- Taking a file from Storage never copies it in S3: the Studio media points at the same key. Since
  keys can be shared, S3 objects are only deleted once nothing points at them (`deleteUnusedKeys`).

Moving from the old local `server/storage/` folder? Run `cd server && npm run move-storage-to-s3` once. It uploads every file under the same key existing projects point at, then deletes the local folder.

Use a separate database for development (e.g. `.../framity-dev`) so you never test against real users' data.

---

## Speech engines & translation

Users pick an engine per project; the UI only shows the branded names (`server/shared/src/engines.js`). The models behind them live in `server/worker/framity_worker/config.py` and must never be shown to users (worker errors are scrubbed by `user_facing()` in `main.py`).

| Engine id | Shown as | Model | Notes |
|---|---|---|---|
| `studio` | Framity Studio | faster-whisper `large-v3` (batched, float16) | Default. Runs on a Modal GPU. |
| `nova` | Framity Nova | `Qwen/Qwen3-ASR-1.7B` + `Qwen/Qwen3-ForcedAligner-0.6B` | Better Hindi spelling, music/noisy audio. Runs on a Modal GPU. |
| (translation) | Framity Translate | NLLB-200 600M (CTranslate2 int8) | Runs locally in the worker. Hindi ↔ English ↔ Hinglish. |

**Speech-to-text runs on [Modal](https://modal.com), not on your server.** The worker extracts a 16 kHz WAV and streams it to the deployed Modal app; GPU containers scale to zero, so you only pay while a video is transcribed. Setup, once:

1. Put `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` in `server/.env` (modal.com → Settings → API Tokens).
2. Deploy the GPU engines:
   ```bash
   cd server
   npm run gpu:deploy          # builds the GPU images (~10 min the first time)
   ```

Use `npm run gpu:deploy`, not the plain `modal deploy`: the plain command doesn't read `server/.env` and fails with "Token missing". For any other Modal command, use `node worker/start.js modal_cli.py <args>`, e.g. `... modal_cli.py app list`.

Redeploy after changing `modal_app.py`, `studio.py` or `nova.py`. Knobs: `FRAMITY_GPU` (GPU types tried in order, default `L4,A10G`), `FRAMITY_SCALEDOWN_SECONDS` (`60`), `FRAMITY_MAX_CONTAINERS` (`3`).

**Storage is Amazon S3.** Each plan has a storage quota (`Plan.storageMb`: uploaded videos + preview copies + synced Studio media + Storage files, each S3 object counted once) checked on every upload, and a retention (`Plan.retentionDays`: 0 keeps videos until the user deletes them, unset falls back to `AUTO_DELETE_HOURS`). Both are edited in Admin → Plans, and their cost shows in Admin → Costs. The API and the worker share one bucket (`S3_BUCKET`), so they can run on different machines. The worker downloads what a job needs into `server/.work/`, runs FFmpeg, uploads the results and empties that folder after every job.

---

## Common changes

### Add an API endpoint
Add a route in `server/api/src/routes/` (or a new router mounted in `app.js`). Express 5 forwards errors from async handlers, so just throw:

```js
router.post('/:id/summary', async (req, res) => {
  const project = await findAccessibleProject(req.params.id, req.user); // 404 / 403 for you
  if (!project.transcript) throw badRequest('Transcribe the video first');
  res.json({ ok: true });
});
```

`req.user` is set on every `/api` request (or `null`). Put private routers behind `requireUser` / `requireAdmin` in `app.js`, and validate every field you read from `req.body`. The browser side goes in the feature's `api.js`, using `api()` from `client/src/lib/api.js`.

### Add a background job type
1. Create `server/worker/framity_worker/jobs/<name>.py` with `def run(job, project): ...`. Report progress with `db.update_job(job["id"], progress=…, log="…")`, finish with `status="completed"`, raise to fail.
2. Register it in `server/worker/framity_worker/jobs/__init__.py`.
3. Create the job from an API route: `prisma.job.create({ data: { projectId, type: '<name>', status: 'queued', progress: 0 } })`.
4. In the UI, poll `GET /api/jobs/:id` (see `useRenderJob.js`).

### Add a database field
Edit `server/api/prisma/schema.prisma`. On MongoDB make new fields optional (`String?`) or give them a `@default`. Then `cd server && npm run db:push`.

### Add a setting
Add it to `server/api/src/config.js` (API) or `server/worker/framity_worker/config.py` (worker), and document it in `server/.env.example`.

### Add a page
Create `client/src/app/<route>/page.jsx`; put its components, hooks and API calls in `client/src/features/<feature>/`.

### Add a font
The preview and the export use the **same font files**.
1. Put a static (non-variable) `.ttf` into `server/assets/fonts/`.
2. From `server/worker`, run `venv/Scripts/python -m framity_worker.captions.fonts` and paste the table into `server/shared/src/fonts.js`.
3. Add it to `FONT_OPTIONS` in `client/src/features/captions/editor/constants.js`.
4. If it supports Devanagari, add it to `DEVANAGARI_FONTS` in `server/shared/src/fonts.js` and `server/worker/framity_worker/captions/styles.py`.

### Add a preset
Append an object to `server/shared/src/presets.js`, then `cd server && npm run seed`:

```js
{
  id: 'retro-synthwave',
  name: 'Retro Synthwave',
  description: 'Hot pink with cyan outline and bounce animation.',
  style: { ...DEFAULT_STYLE, fontFamily: 'Montserrat', textColor: '#FF007F', highlightColor: '#00FFFF', animation: 'bounce' },
}
```

### Rules that live in two places
The preview is JavaScript and the export is rendered by Python, so these pairs must change together:

| What | JavaScript | Python |
| :--- | :--- | :--- |
| Caption grouping | `server/shared/src/grouping.js` | `server/worker/framity_worker/captions/grouping.py` |
| Font metrics | `server/shared/src/fonts.js` | `server/worker/framity_worker/captions/fonts.py` |
| Hindi → Hinglish | `client/src/features/captions/editor/transliteration.js` | `server/worker/framity_worker/hinglish.py` |

---

## Deployment

Docker is the recommended way. Full guide: **[server/deploy/README.md](server/deploy/README.md)**.

```bash
cd server
./deploy/deploy.sh                                      # first run creates .env, fill it in, run again
./deploy/init-ssl.sh your-domain.com you@example.com    # HTTPS (once)
docker compose up -d --scale worker=3                   # more parallel jobs
```

Without Docker, use PM2 (`server/deploy/ecosystem.config.cjs`) and nginx (`server/deploy/nginx.conf.example`).

## Debugging

| Symptom | Where to look |
| :--- | :--- |
| API error | `docker compose logs -f api`. Unexpected errors are logged as `METHOD /path failed:` |
| Page error | `docker compose logs -f client` and the browser console |
| Video stuck "transcribing" / "rendering" | `docker compose logs -f worker`, and the job list in `/admin` (can requeue) |
| Export looks different from preview | the "Rules that live in two places" table |
| Is the site up? | `curl localhost:3000/api/health` (checks the API and the database) |

## License
MIT.
