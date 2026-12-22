// Framity renderer: opens Studio projects in a browser on the server, so an AI assistant can see,
// script and preview them while the user's editor is closed. Only the API asks for it:
//
//   POST /sessions { user, project, ticket, job, busyMs }   open the project, or keep it open for
//                        a job of at most busyMs (0: that job is done). With no jobs left it is
//                        closed after IDLE_MS
//   GET  /health
//
// Each project gets its own Chromium with an empty profile that is deleted afterwards. Its only way
// out is the proxy below, which knows three places: the project's page (http://<secret>.localhost),
// the API behind it (with the project's ticket added here, so the page never sees it) and Google's
// model files for the cut-out effects. Everything else is refused, so a project document can't make
// this server call other addresses.
//
// No packages needed: Node and a Chromium.
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const env = process.env;
const API = new URL(env.API_URL || 'http://localhost:4000');
const CLIENT = new URL(env.CLIENT_URL || 'http://localhost:3000');
const PORT = Number(env.RENDERER_PORT) || 8787;
const HOST = env.RENDERER_HOST || '127.0.0.1';
const MAX_SESSIONS = Math.max(1, Number(env.RENDERER_SESSIONS) || 2);
const IDLE_MS = 90_000;
const MAX_BUSY_MS = 15 * 60_000;
const MAX_LIFE_MS = 60 * 60_000; // a fresh browser now and then
const OUTSIDE = new Set(['storage.googleapis.com:443']);

const chromium = env.CHROMIUM_PATH || [
  '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].find((f) => fs.existsSync(f));
if (!chromium) {
  console.error('No Chromium found. Install Chromium or Chrome, or set CHROMIUM_PATH.');
  process.exit(1);
}

const sessions = new Map(); // secret host name -> session
const now = () => Date.now();

// ---- the browser's only way out ------------------------------------------------------------------
const proxy = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return res.writeHead(400).end();
  }
  const session = url.protocol === 'http:' && !url.port && sessions.get(url.hostname);
  if (!session) return res.writeHead(403).end();
  const isApi = url.pathname.startsWith('/api/');
  const target = isApi ? API : CLIENT;
  const headers = { ...req.headers, host: target.host, 'x-forwarded-for': '127.0.0.1' };
  // the API checks these to stop other websites; this is not one, and it has no cookies
  for (const h of ['cookie', 'authorization', 'origin', 'referer', 'proxy-connection', 'proxy-authorization', 'sec-fetch-site']) delete headers[h];
  if (isApi) headers.authorization = `Renderer ${session.ticket}`;
  const out = (target.protocol === 'https:' ? https : http).request(
    { protocol: target.protocol, hostname: target.hostname, port: target.port, method: req.method, path: url.pathname + url.search, headers },
    (answer) => {
      delete answer.headers['set-cookie'];
      res.writeHead(answer.statusCode, answer.headers);
      answer.pipe(res);
      answer.on('error', () => res.destroy());
    },
  );
  out.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
  res.on('close', () => out.destroy());
  req.pipe(out);
});
proxy.on('connect', (req, socket, head) => {
  socket.on('error', () => {});
  if (!OUTSIDE.has(req.url)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  const [host, port] = req.url.split(':');
  const up = net.connect(Number(port), host, () => {
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    up.write(head);
    up.pipe(socket).pipe(up);
  });
  up.on('error', () => socket.destroy());
  socket.on('close', () => up.destroy());
});
// WebSockets and anything else that wants to change protocol
proxy.on('upgrade', (_req, socket) => socket.destroy());

// ---- browsers ------------------------------------------------------------------------------------
const FLAGS = [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--window-size=1280,800',
  '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-breakpad', '--metrics-recording-only',
  '--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--disable-dev-shm-usage', '--password-store=basic', '--use-mock-keychain',
  // pictures are drawn with WebGL: without a graphics card, in software
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  // WebRTC would go around the proxy
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp',
  // RENDERER_WEBGPU=1: WebGPU too, in software (SwiftShader on Vulkan). The page still draws with
  // WebGL and only takes this adapter when a project has effects only WebGPU draws (Pixel Sort,
  // Custom Shader); without it those effects leave their layers unchanged here
  ...(env.RENDERER_WEBGPU === '1' ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader'] : []),
];

function open(user, project, ticket) {
  const host = `${crypto.randomBytes(16).toString('hex')}.localhost`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'framity-renderer-'));
  const s = { host, user, project, ticket, profile, born: now(), jobs: new Map(), usedAt: now() };
  sessions.set(host, s);
  s.child = spawn(chromium, [
    ...FLAGS,
    ...(env.RENDERER_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
    `--user-data-dir=${profile}`,
    `--proxy-server=http://127.0.0.1:${proxy.address().port}`,
    '--proxy-bypass-list=<-loopback>', // "localhost" goes through the proxy too
    `http://${host}/studio/hidden/${encodeURIComponent(project)}`,
  ], { stdio: env.RENDERER_DEBUG === '1' ? ['ignore', 'inherit', 'inherit'] : 'ignore', detached: process.platform !== 'win32' });
  const gone = () => {
    sessions.delete(host);
    removeProfile(profile);
  };
  s.child.once('error', (err) => {
    console.error('could not start Chromium:', err.message);
    gone();
  });
  s.child.once('exit', (code, signal) => {
    if (!s.closing) console.warn(`browser stopped by itself (${signal || code}) after ${Math.round((now() - s.born) / 1000)} s`);
    gone();
  });
  console.log(`opened a project (${sessions.size} of ${MAX_SESSIONS})`);
  return s;
}

function removeProfile(dir, tries = 5) {
  // its helper processes may hold files a moment longer
  fs.rm(dir, { recursive: true, force: true }, (err) => err && tries && setTimeout(removeProfile, 1000, dir, tries - 1));
}

function kill(s, signal) {
  try {
    if (process.platform === 'win32') s.child.kill(signal);
    else process.kill(-s.child.pid, signal); // the whole group, helpers too
  } catch {}
}

function close(s) {
  if (s.closing) return;
  s.closing = true;
  sessions.delete(s.host);
  kill(s, 'SIGTERM');
  setTimeout(() => s.child.exitCode === null && s.child.signalCode === null && kill(s, 'SIGKILL'), 3000).unref();
}

const busy = (s) => [...s.jobs.values()].some((until) => until > now());
setInterval(() => {
  for (const s of sessions.values()) if (!busy(s) && (now() - s.usedAt > IDLE_MS || now() - s.born > MAX_LIFE_MS)) close(s);
}, 5000).unref();

/** Open or keep open. Null when every place is taken by work that is still going on. */
function hold({ user, project, ticket, job, busyMs }) {
  let s = [...sessions.values()].find((x) => x.user === user && x.project === project);
  if (!s) {
    if (!busyMs) return {}; // closed meanwhile: nothing to keep
    const all = [...sessions.values()];
    // one person has one project open here; then the one that has been idle longest makes room
    const own = all.find((x) => x.user === user);
    if (own && busy(own)) return null;
    if (own) close(own);
    else if (all.length >= MAX_SESSIONS) {
      const idle = all.filter((x) => !busy(x)).sort((a, b) => a.usedAt - b.usedAt)[0];
      if (!idle) return null;
      close(idle);
    }
    s = open(user, project, ticket);
  }
  s.ticket = ticket;
  s.usedAt = now();
  if (busyMs) s.jobs.set(job, now() + Math.min(busyMs, MAX_BUSY_MS));
  else s.jobs.delete(job);
  return s;
}

// ---- what the API calls --------------------------------------------------------------------------
const json = (res, status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
const ID = /^[\w-]{1,80}$/;

const control = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { status: 'ok', open: sessions.size, max: MAX_SESSIONS });
  if (req.method !== 'POST' || req.url !== '/sessions') return json(res, 404, {});
  let text = '';
  req.setEncoding('utf8');
  req.on('data', (part) => {
    text += part;
    if (text.length > 10_000) req.destroy();
  });
  req.on('end', () => {
    let body;
    try {
      body = JSON.parse(text);
    } catch {}
    if (!ID.test(body?.user) || !ID.test(body?.project) || !/^[\w.-]{20,4000}$/.test(body?.ticket) || !ID.test(body?.job) || !Number.isFinite(body?.busyMs) || body.busyMs < 0) return json(res, 400, {});
    const s = hold(body);
    return s ? json(res, 200, { open: !!s.host }) : json(res, 503, { error: 'full' });
  });
});

proxy.requestTimeout = 0;
proxy.listen(0, '127.0.0.1', () => control.listen(PORT, HOST, () => console.log(`Framity renderer on http://${HOST}:${PORT}, up to ${MAX_SESSIONS} projects at once, ${path.basename(chromium)}`)));

function shutdown() {
  for (const s of sessions.values()) close(s);
  setTimeout(() => process.exit(0), 1500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
