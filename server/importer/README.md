# Importer (Video downloader)

Fetches videos from links for **Tools → Video downloader**. The API queues `ImportJob` rows; this
service checks each link (title, length, the qualities it really has), downloads the chosen
quality with [yt-dlp](https://github.com/yt-dlp/yt-dlp), joins picture and sound with FFmpeg
(no re-encoding), and puts the file in S3. The API then files it in the user's Downloads folder,
or keeps it 24 hours for "Download to device".

It reuses the worker's S3 and database code (`worker/framity_worker`), but runs on its own so a
long 4K download never holds up anyone's captions.

## Run

```sh
docker compose up -d importer
```

Locally, from `server/` (Python 3.12 and FFmpeg on the PATH; Deno comes with the requirements):

```sh
python -m venv importer/venv
importer/venv/Scripts/pip install -r importer/requirements.txt   # bin/ on Linux and macOS
npm run importer        # same as: PYTHONPATH=worker:importer importer/venv/Scripts/python importer/importer.py
```

Run it next to `npm run dev` and `npm run worker`: without it, pasted links stay on "Checking the link…".

| Setting | Default | |
| --- | --- | --- |
| `IMPORTER_DOWNLOADS` | 2 | downloads at once |
| `IMPORTER_CHECKS` | 2 | link checks at once (on their own threads) |

## Keep it working

Sites change often. Rebuild weekly with the newest yt-dlp:

```sh
docker compose build --pull --no-cache importer && docker compose up -d importer
```

Give each site a test link in Admin -> Video downloader: the importer checks them once a day
(and when you press "Test now") and the page shows which sites stopped working.

YouTube needs Deno as well as yt-dlp ([notice](https://github.com/yt-dlp/yt-dlp/issues/15012));
it is in `requirements.txt`, so the image and `npm run importer` both have it.
The importer logs `JavaScript runtime for YouTube: deno …` when it starts; a WARNING there
means YouTube offers few qualities or refuses links.

## Safety

- Only the listed sites' own extractors run (`framity_importer/sites.py`, kept in step with
  `api/src/lib/imports.js`); yt-dlp's generic mode is off, and playlists and channels are refused.
- Every address it fetches (the page, short-link redirects, media files) must resolve to a public IP.
- No cookies, logins or proxies: private, login-only, paid and copy-protected videos fail with a
  plain message. If a site blocks the server, the user is told to upload the file instead.
- Free disk is checked before each download, and the working folder is deleted afterwards.
