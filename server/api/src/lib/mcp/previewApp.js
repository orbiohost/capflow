// The preview player an AI app shows inside the chat (MCP Apps, spec 2026-01-26): one HTML page it
// loads with resources/read and puts in a sandboxed frame. It talks to the chat app with JSON-RPC
// over postMessage; everything it shows comes from the preview_video / get_preview results.
// Apps without MCP Apps ignore this and show the text of the answer, which has the same link.
import { config } from '../../config.js';

export const PREVIEW_URI = 'ui://framity/preview.html';
const MIME = 'text/html;profile=mcp-app';
const ABOUT = { uri: PREVIEW_URI, name: 'preview', title: 'Framity video preview', description: 'Plays a small preview of the project in the chat.', mimeType: MIME };

export const resourceList = () => [ABOUT];

/** The answer to resources/read, or null for an address that isn't ours. */
export function readResource(uri) {
  if (uri !== PREVIEW_URI) return null;
  const { uri: address, mimeType } = ABOUT;
  return { contents: [{ uri: address, mimeType, text: PAGE, _meta: { ui: { csp: { resourceDomains: [config.appOrigin] }, prefersBorder: true } } }] };
}

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Framity preview</title>
<style>
  :root { --bg: #ffffff; --fg: #17171a; --dim: #66666e; --line: #dcdce0; --btn: #f2f2f4; --accent: #c8460f; color-scheme: light; }
  :root[data-theme="dark"] { --bg: #1b1b1e; --fg: #f2f2f4; --dim: #a3a3ab; --line: #38383d; --btn: #2a2a2e; --accent: #e8622a; color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 12px; background: var(--bg); color: var(--fg); font: 14px/1.45 system-ui, sans-serif; }
  .stage { display: grid; place-items: center; min-height: 160px; background: #000; border-radius: 8px; overflow: hidden; }
  video { display: block; max-width: 100%; max-height: 440px; }
  .wait { color: #d8d8dc; padding: 24px; text-align: center; max-width: 44ch; }
  .bar { height: 4px; width: 200px; max-width: 100%; margin: 12px auto 0; background: #3a3a40; border-radius: 2px; overflow: hidden; }
  .bar i { display: block; height: 100%; width: 0; background: var(--accent); transition: width .4s; }
  header { display: flex; gap: 8px; align-items: center; margin-top: 10px; }
  .name { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .info { color: var(--dim); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .grow { flex: 1; }
  button { font: inherit; color: inherit; background: var(--btn); border: 1px solid var(--line); border-radius: 6px; padding: 5px 10px; cursor: pointer; white-space: nowrap; }
  button:disabled { opacity: .5; cursor: default; }
  button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .ask { display: flex; gap: 8px; margin-top: 10px; }
  input { font: inherit; color: inherit; background: transparent; border: 1px solid var(--line); border-radius: 6px; padding: 5px 10px; flex: 1; min-width: 0; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<div class="stage">
  <video id="video" controls playsinline preload="metadata" hidden></video>
  <div class="wait" id="wait" role="status"><span id="words">Getting the preview…</span><div class="bar" id="bar" hidden><i id="fill"></i></div></div>
</div>
<header>
  <span class="name" id="name"></span><span class="info" id="info"></span><span class="grow"></span>
  <button type="button" id="again" hidden>Make it again</button>
  <button type="button" id="open" hidden>Open in Framity</button>
</header>
<div class="ask" id="ask" hidden>
  <input id="text" maxlength="500" autocomplete="off" aria-label="Change to ask for" placeholder="Ask for a change at this moment">
  <button type="button" id="send">Send</button>
</div>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var host = window.parent, next = 1, waiting = {}, preview = null, timer = 0, misses = 0;

  function post(msg) { msg.jsonrpc = '2.0'; host.postMessage(msg, '*'); }
  function request(method, params) {
    return new Promise(function (resolve, reject) {
      var id = next++;
      waiting[id] = { resolve: resolve, reject: reject };
      post({ id: id, method: method, params: params || {} });
    });
  }

  window.addEventListener('message', function (e) {
    var m = e.data;
    if (e.source !== host || !m || m.jsonrpc !== '2.0') return;
    if (m.method === undefined) {
      var w = waiting[m.id];
      delete waiting[m.id];
      if (w) m.error ? w.reject(new Error(m.error.message || 'failed')) : w.resolve(m.result);
      return;
    }
    if (m.method === 'ui/notifications/tool-result') take(m.params);
    else if (m.method === 'ui/notifications/tool-cancelled') say('The preview was cancelled.');
    else if (m.method === 'ui/notifications/host-context-changed') theme(m.params);
    else if (m.id !== undefined) {
      if (m.method === 'ui/resource-teardown') { clearTimeout(timer); $('video').pause(); }
      if (m.method === 'ui/resource-teardown' || m.method === 'ping') post({ id: m.id, result: {} });
      else post({ id: m.id, error: { code: -32601, message: 'Method not found' } });
    }
  });

  function theme(c) { if (c && c.theme) document.documentElement.dataset.theme = c.theme; }
  function say(words, progress) {
    $('video').hidden = true;
    $('wait').hidden = false;
    $('words').textContent = words;
    $('bar').hidden = progress === undefined;
    $('fill').style.width = (progress || 0) + '%';
  }
  function clock(s) { s = Math.max(0, s); return Math.floor(s / 60) + ':' + ('0' + Math.floor(s % 60)).slice(-2); }

  /** A tool result: preview_video's, or get_preview's while it is being made. */
  function take(result) {
    var d = result && result.structuredContent;
    if (!d && result && result.content) {
      try { d = JSON.parse(result.content.filter(function (c) { return c.type === 'text'; })[0].text); } catch (err) {}
    }
    if (!d || !d.preview_id) {
      var first = result && result.content && result.content[0];
      say((first && first.text) || 'The preview could not be made.');
      $('again').hidden = !preview;
      return;
    }
    preview = d;
    misses = 0;
    $('name').textContent = d.name || '';
    $('info').textContent = clock(d.from) + ' – ' + clock(d.to);
    $('open').hidden = !d.open_url;
    $('again').hidden = d.status !== 'failed';
    $('ask').hidden = d.status !== 'ready';
    clearTimeout(timer);
    if (d.status === 'ready' && /^https?:/.test(d.preview_url)) {
      $('wait').hidden = true;
      $('video').hidden = false;
      $('video').src = d.preview_url;
    } else if (d.status === 'rendering') {
      say('Making the preview…', d.progress || 0);
      timer = setTimeout(look, 2500);
    } else say(d.error || 'The preview could not be made.');
  }
  function look() {
    request('tools/call', { name: 'get_preview', arguments: { project_id: preview.project_id, preview_id: preview.preview_id } }).then(take, function () {
      if (++misses < 5) timer = setTimeout(look, 4000);
      else say('This app does not let the player look for the finished video. Ask the assistant for the preview again.');
    });
  }

  $('video').addEventListener('error', function () {
    if (!$('video').src) return;
    say('This preview is no longer there, or this app can not play it.');
    $('again').hidden = false;
    $('ask').hidden = true;
  });
  $('again').onclick = function () {
    $('again').hidden = true;
    say('Making the preview…', 0);
    request('tools/call', { name: 'preview_video', arguments: { project_id: preview.project_id, from: preview.from, to: preview.to } }).then(take, function (err) {
      say('It could not be started: ' + err.message);
      $('again').hidden = false;
    });
  };
  $('open').onclick = function () { request('ui/open-link', { url: preview.open_url }).catch(function () {}); };
  // not a <form>: the chat app's sandbox may not allow those
  $('text').onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) send(); };
  $('send').onclick = send;
  function send() {
    var words = $('text').value.trim();
    if (!words || $('send').disabled) return;
    var at = Math.round((preview.from + $('video').currentTime) * 100) / 100;
    $('send').disabled = true;
    request('ui/message', { role: 'user', content: [{ type: 'text', text: 'In the Framity project "' + preview.name + '", at ' + at + ' s: ' + words }] }).then(function (r) {
      if (r && r.isError) throw new Error('refused');
      $('text').value = '';
    }).catch(function () {
      $('text').placeholder = 'This app does not take messages from the player: type it in the chat';
      $('text').value = '';
    }).then(function () { $('send').disabled = false; });
  }
  function ph() { $('text').placeholder = 'Ask for a change at ' + clock((preview ? preview.from : 0) + $('video').currentTime); }
  $('video').addEventListener('timeupdate', ph);
  $('video').addEventListener('seeked', ph);

  var last = 0;
  new ResizeObserver(function () {
    var h = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (h !== last) post({ method: 'ui/notifications/size-changed', params: { width: document.documentElement.clientWidth, height: (last = h) } });
  }).observe(document.documentElement);

  request('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'framity-preview', version: '1.0.0' }, appCapabilities: {} }).then(function (r) {
    theme(r && r.hostContext);
    post({ method: 'ui/notifications/initialized', params: {} });
  }).catch(function () { say('This app could not open the player.'); });
})();
</script>
</body>
</html>
`;
