# Deploying Framity with Docker

Run every command below from the `server/` folder: that is where `docker-compose.yml` and `.env` live.

Everything runs in Docker: the Next.js UI, the Express API server, the Python worker (rendering + translation; speech-to-text runs on Modal serverless GPUs), and (optionally) nginx + Let's Encrypt for HTTPS. The host only needs Docker.

**TL;DR**

```bash
git clone <your-repo> /opt/framity && cd /opt/framity/server
./deploy/deploy.sh          # creates .env, then asks you to fill in DATABASE_URL
nano .env
./deploy/deploy.sh          # builds, sets up the database, starts everything
./deploy/init-ssl.sh framity.example.com you@example.com    # HTTPS (once)
```

To update after pulling new code, run `./deploy/deploy.sh` again.

---

## Architecture

```text
                 Internet :80 / :443
                         │
               ┌─────────▼─────────┐
               │ nginx  (+certbot) │
               └────┬─────────┬────┘
              /api/*│         │ everything else
     ┌──────────────▼───┐  ┌──▼──────────────────────┐
     │ server (Express) │  │ client (Next.js UI)     │
     │ port 4000        │  │ port 3000, no secrets   │
     └───┬──────────┬───┘  └─────────────────────────┘
         │ Jobs     │
   ┌─────▼──────┐   │
   │  MongoDB   │   │      (Atlas or your own)
   └─────▲──────┘   │
         │ claims Jobs
   ┌─────┴────────────────┐
   │ worker × N           │
   │ FFmpeg + Modal client│
   └─────┬────────────────┘
         ▼
  Amazon S3 bucket (uploads + rendered outputs, shared by api and worker)
  volume: huggingface_cache (translation model)
```

| Service | Image | What it does |
| :--- | :--- | :--- |
| `api` | `server/api/Dockerfile` | REST API (Express + Prisma). Not published on the host. Runs as non-root, health check at `/api/health`, deletes expired uploads every hour. |
| `client` | `client/Dockerfile` | The UI. Standalone Next.js image with no secrets and no database access. |
| `worker` | `server/worker/Dockerfile` | Sends audio to the Modal GPU engines for transcription, renders with FFmpeg + libass. Scale with `--scale worker=N`. |
| `renderer` | `server/renderer/Dockerfile` | A Chromium that opens a project for an AI assistant while the user's editor is closed: pictures, scripts, reviews, previews. No `.env`, no secrets, not published; its browsers can only reach that one project. |
| `setup` | `server/api/Dockerfile` (`setup` target) | One-off: pushes the Prisma schema and seeds the built-in presets. `deploy.sh` runs it. |
| `nginx`, `certbot` | official images | HTTPS. Only run when `COMPOSE_PROFILES="https"` is set in `.env` (`init-ssl.sh` sets it). |

---

## 1. Server requirements

| | Minimum | Recommended | GPU |
| :--- | :--- | :--- | :--- |
| OS | Ubuntu 22.04 / 24.04 | Ubuntu 22.04 / 24.04 | Ubuntu 22.04 |
| CPU | 2 vCPU | 4–8 vCPU | 4+ vCPU |
| RAM | 4 GB + 4 GB swap | 8–16 GB | 8–16 GB |
| GPU | – | – | NVIDIA (T4, L4, A10, RTX) |
| Disk | 30 GB | 50–100 GB NVMe | 50–100 GB |

Speech-to-text runs on Modal, so workers need no GPU and little RAM (~1 GB each; ~2 GB while translating).

> **Swap is mandatory on servers with ≤ 8 GB RAM.** Without it, the kernel kills the worker while it loads the model (exit code 137).

```bash
apt update && apt upgrade -y && apt install -y curl git ufw htop

# 4 GB swap (skip if `free -h` already shows swap)
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

# Firewall
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
```

## 2. Install Docker

```bash
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
docker compose version     # must be v2
```

## 3. Get the code and configure

```bash
cd /opt
git clone https://github.com/your-username/caption-app.git framity
cd framity/server
./deploy/deploy.sh
```

On the first run `deploy.sh` copies `.env.example` to `.env`, fills in a random `SESSION_SECRET`, and stops so you can edit it:

```bash
nano .env
```

| Setting | Value |
| :--- | :--- |
| `DATABASE_URL` | Your MongoDB connection string, ending in `/capflow`. On Atlas, allow your server's IP under **Network Access**. |
| `S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Your private S3 bucket and an IAM user limited to it (see the main README, "Setting up the S3 bucket"). On EC2 you can leave the keys empty and attach an instance role instead. |
| `APP_URL` | The public URL, e.g. `https://framity.example.com` (exactly, with `https`). Write requests from any other origin are rejected, and cookies are marked Secure when it's `https`. |
| `FFMPEG_THREADS` | `2` on a small VPS so renders don't starve the website. |

Every other setting is documented in `.env.example`. The whole `.env` file is passed to the server and worker containers (the client never gets it), so a new setting only has to be added there. No compose changes are needed.

## 4. Deploy

```bash
./deploy/deploy.sh
```

This builds both images, fixes volume permissions, updates the database schema, seeds the built-in presets (safe to repeat), starts everything, and waits until the site is healthy. The first build takes about 5–10 minutes.

Transcription needs the Modal app deployed once (see README, "Speech Engines") and `MODAL_TOKEN_ID` / `MODAL_TOKEN_SECRET` in `.env`. Check the worker can reach it:

```bash
docker compose logs -f worker      # look for "Cloud speech engines reachable"
```

The site now runs at `http://127.0.0.1:3000` on the server. Continue with HTTPS to make it public.

No accounts are created by the seed. Register on the site, then make yourself an admin:

```bash
docker compose --profile setup run --rm setup node api/scripts/make-admin.js you@example.com
```

## 5. HTTPS (nginx + Let's Encrypt)

Point an **A record** for your domain to the server's IP, then run:

```bash
./deploy/init-ssl.sh framity.example.com you@example.com
```

The script writes your domain into `deploy/nginx/conf.d/app.conf` and starts nginx with a temporary certificate. It then gets a real Let's Encrypt certificate and sets `COMPOSE_PROFILES="https"` in `.env`, so nginx and certbot start with every later `./deploy/deploy.sh` or reboot. Certificates renew automatically every 12 hours.

Already have a reverse proxy (Caddy, Traefik, Cloudflare Tunnel)? Skip this step and point it at `127.0.0.1:3000`. Allow at least 250 MB request bodies and 300-second timeouts.

## 6. Scaling

**More videos at once:** add workers. Each worker processes one job at a time, and job claiming is atomic, so workers never collide.

```bash
docker compose up -d --scale worker=3
```

To make it permanent, add this under `worker:` in `server/docker-compose.yml`: `deploy: { replicas: 3 }`. Every worker needs ~3.5 GB of RAM (see section 1).

**AI assistants with the editor closed:** the `renderer` needs about 50 MB when idle and 0.5 to 1 GB per open project, and gives way to the site when the CPU is busy. `RENDERER_SESSIONS` (2) and `RENDERER_MEMORY` (2g) in `.env` set how much it may take; on a 4 GB server use `1` and `1g`. A preview video takes about 3 seconds per second of video on one core. `RENDERER_URL=""` turns it off.

**Crash safety:**
- When a worker is stopped (deploy, restart, scale down), it hands its current job back to the queue.
- If a worker dies outright (out of memory, power loss), its job is picked up again after `JOB_STALE_MINUTES` with no progress.
- After `MAX_JOB_ATTEMPTS` tries the job is marked failed instead of looping forever.

**Bigger than one server:** client, api and worker are stateless (files are in S3, data in MongoDB), so you can run them on as many machines as you like: the client and api behind a load balancer, workers anywhere that can reach MongoDB, S3 and Modal.

## 7. GPU transcription (Modal)

Transcription runs on Modal serverless GPUs (`server/worker/modal_app.py`), so the server itself needs no GPU.
GPU containers start when a job arrives and stop 60 s after the last one: you pay only while transcribing.
Change the GPU type or the spend cap with `FRAMITY_GPU` / `FRAMITY_MAX_CONTAINERS` when running `modal deploy`.

## 8. Day-to-day commands

| Task | Command |
| :--- | :--- |
| Update to the latest code | `git pull && ./deploy/deploy.sh` |
| Status | `docker compose ps` |
| Logs (all / one service) | `docker compose logs -f` / `docker compose logs -f --tail=100 worker` |
| Restart one service | `docker compose restart api` |
| Apply `.env` changes | `docker compose up -d` |
| Stop everything | `docker compose down` (volumes and data are kept) |
| Shell inside a container | `docker compose exec api sh` / `docker compose exec worker bash` |
| Re-run schema push + seed | `docker compose --profile setup run --rm setup` |
| Test certificate renewal | `docker compose run --rm certbot renew --dry-run` |
| Free disk space | `docker image prune -f && docker builder prune -f` |
| Back up uploads/outputs | Turn on S3 versioning, or `aws s3 sync s3://<bucket> ./backup` |

---

## Troubleshooting

**`deploy.sh` says a variable is missing / `required variable ... is missing a value`.** Fill it in `.env`. Compose refuses to start without `DATABASE_URL` and `SESSION_SECRET`.

**Server container is `unhealthy`.** `/api/health` checks the database. Run `docker compose logs api`. The usual cause is MongoDB Atlas blocking the server's IP (Atlas → Network Access → add the IP).

**Login loop, or "Cross-site request blocked".** `APP_URL` must be the exact public URL with `https://`. Fix `.env`, then `docker compose up -d --build client api`.

**`413 Request Entity Too Large` on upload.** nginx allows 250 MB (`client_max_body_size` in `deploy/nginx/conf.d/app.conf`). Raise it and `MAX_UPLOAD_SIZE_MB` together, then `docker compose exec nginx nginx -s reload`.

**Worker exited with code 137.** Out of memory (usually while translating). Add swap (section 1), or run fewer workers.

**Jobs stay "queued".** No worker is running, or it can't reach Modal: `docker compose logs -f worker`.

**Worker exits with "Can't reach S3 bucket".** Check `S3_BUCKET`, `AWS_REGION` and the keys in `.env`, and that the IAM user is allowed `s3:ListBucket` on the bucket.

**Uploads fail with "Something went wrong".** `docker compose logs api` shows the S3 error. Usually wrong credentials, a typo in the bucket name, or a missing `s3:PutObject` permission.

**nginx keeps restarting.** Its certificate files don't exist yet. Run `./deploy/init-ssl.sh` first, or set `COMPOSE_PROFILES=""` in `.env` until you do.

---

## CI/CD (automatic deploys from GitHub)

`.github/workflows/ci-cd.yml` runs on every push and pull request:

| Job | What it checks |
| :--- | :--- |
| Client build | lint, the AI tools' catalogue is up to date, `npm audit` (critical), `next build` |
| API + worker checks | lint, the Prisma schema, `check:mcp` (AI assistant tools), `check:sharing`, `npm audit` (critical), `compileall` on the worker |
| Leaked keys | gitleaks over the code |
| Image (api, client, worker, importer, renderer) | every Docker image builds, the API loads and the site answers |
| Deploy to VPS | only on a push to `main`, or **Actions → CI/CD → Run workflow** with "Deploy" ticked, and only if every check passes. Afterwards `/api/health` must answer with the new build |

The deploy uploads the code to `/opt/framity-incoming`, then runs `server/deploy/remote-deploy.sh` on the server, which:

1. backs up `/opt/framity` to `/opt/framity-prev-ci-<timestamp>` (keeps the newest 3; your own `/opt/framity-prev-<timestamp>` backups are left alone),
2. copies the new code in, keeping `server/.env`, `server/storage`, certificates and `node_modules`,
3. runs `deploy/deploy.sh` (build images, update the database, restart, wait until the API and the site are healthy),
4. **if anything fails, restores the backup and redeploys it**, so the site stays up. The log is in `/opt/framity-deploy.log`.

### One-time setup

1. Make a deploy key on your own computer (no passphrase):
   ```bash
   ssh-keygen -t ed25519 -f framity_deploy -N "" -C "github-deploy"
   ```
2. Put the public half on the server:
   ```bash
   ssh-copy-id -i framity_deploy.pub root@<server>     # or append it to /root/.ssh/authorized_keys
   ```
3. In GitHub → **Settings → Secrets and variables → Actions** add:
   - Secrets: `VPS_HOST` (server address), `VPS_USER` (`root`), `VPS_SSH_KEY` (contents of `framity_deploy`), optionally `VPS_PORT` and `VPS_KNOWN_HOSTS` (output of `ssh-keyscan <server>`).
   - Variables: `APP_URL` (e.g. `https://framity.com`, written to the server's `.env` and checked after each deploy), optionally `VPS_PATH` (default `/opt/framity`).
4. Optional: under **Settings → Environments → production** add yourself as a required reviewer, so every deploy waits for a click.

`server/.env` is never uploaded: it stays only on the server. The first install is still done by hand (above); CI/CD handles every update after that.

### Releasing a new version

Bump `"version"` (the app) and, when the Studio editor changed, `"editorVersion"` in `client/package.json`, commit and push to `main`. Users see both, plus the build commit and date, under **Settings → About**.

### Changing the domain

1. Point the new domain's A record at the server, and give it a certificate and the same proxy rules as the old domain. `https://<new-domain>/api/health` must answer.
2. Add `https://<new-domain>` to `AllowedOrigins` in the S3 bucket's CORS rule (keep the old one).
3. Change the `APP_URL` repository variable and run the workflow on `main`. The deploy updates `server/.env`, keeps the old address in `OLD_APP_URLS`, and rebuilds the apps for the new address.
4. Point the Razorpay webhook at `https://<new-domain>/api/webhooks/razorpay`, and add the domain to the websites allowed on the Razorpay account.

Keep the old domain running for a while: Studio projects that were never synced are stored in the browser per address, and installed apps and AI connectors still open the old one. People sign in again on the new address.

### Rolling back by hand

```bash
ls -dt /opt/framity-prev-*                    # newest first (the pipeline's are -prev-ci-*)
rsync -a --delete --exclude=/server/.env /opt/framity-prev-<timestamp>/ /opt/framity/
cd /opt/framity/server && ./deploy/deploy.sh
```
