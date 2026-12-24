'use client';

// Account page: connect AI assistants (Claude, ChatGPT, Antigravity, Cursor...) to the Studio
// through the MCP connector. Apps that sign in with OAuth appear on their own; desktop and IDE
// clients use a personal access token made here (shown once).
import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Plug, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { toast } from '@/components/ui/dialogs';
import { fmtDate } from './api';
import { inputClass } from './ui';
import { cn } from '@/lib/cn';

const btn = {
  primary: 'h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-white text-black hover:bg-white/90 disabled:opacity-40 disabled:cursor-not-allowed',
  secondary: 'h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-white/[0.06] border border-white/[0.09] text-white hover:bg-white/[0.1] disabled:opacity-40',
  icon: 'w-8 h-8 inline-flex items-center justify-center rounded-[8px] text-white/45 hover:text-white hover:bg-white/[0.07]',
};

function CopyField({ value, label }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <div className="flex items-center gap-2 min-w-0">
      <code className="flex-1 min-w-0 truncate px-3 h-9 leading-9 rounded-[10px] bg-black/40 border border-white/[0.08] text-[12.5px] text-white/85 font-mono" title={value}>{value}</code>
      <button type="button" className={btn.icon} onClick={copy} title={`Copy ${label}`} aria-label={`Copy ${label}`}>
        {done ? <Check className="w-4 h-4 text-ios-green" /> : <Copy className="w-4 h-4" />}
      </button>
    </div>
  );
}

/** Whether this connection may see pictures of the canvas (they go to the AI company). */
function ViewSwitch({ item, onChange }) {
  return (
    <label className="inline-flex items-center gap-2 text-[12px] text-white/55 select-none shrink-0" title="Pictures of your canvas are sent to the assistant, so it can check its work">
      <input type="checkbox" checked={item.scopes.includes('view')} onChange={(e) => onChange(item.id, e.target.checked)} className="accent-white" aria-label={`${item.name} can see the video`} />
      Can see the video
    </label>
  );
}

const ago = (d) => (d ? `used ${fmtDate(d)}` : 'never used');

export function AiConnectors() {
  const [data, setData] = useState(null);
  const [name, setName] = useState('');
  const [write, setWrite] = useState(true);
  const [view, setView] = useState(true);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState(null); // the token just made: shown once
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const load = () => api('/api/account/mcp').then(setData, (e) => toast.error(e.message));
  useEffect(() => {
    load();
  }, []);
  const url = `${origin}/api/mcp`;

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const t = await api('/api/account/mcp/tokens', { method: 'POST', body: { name: name.trim() || 'AI assistant', scopes: ['read', ...(write ? ['write'] : []), ...(view ? ['view'] : [])] } });
      setFresh(t);
      setName('');
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (id, what) => {
    try {
      await api(`/api/account/mcp/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast.success(`${what} disconnected`);
      if (fresh?.id === id) setFresh(null);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const allowView = async (id, on) => {
    try {
      await api(`/api/account/mcp/${encodeURIComponent(id)}`, { method: 'PATCH', body: { view: on } });
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const desktopConfig = JSON.stringify({ mcpServers: { capflow: { url, headers: { Authorization: `Bearer ${fresh?.token || '<your token>'}` } } } }, null, 2);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="text-[13px] font-medium text-white/75 mb-1.5">Connector URL</div>
        <CopyField value={url} label="connector URL" />
        <p className="mt-2 text-[12.5px] leading-relaxed text-white/45">
          <b className="text-white/70 font-medium">Claude</b> (Settings → Connectors → Add custom connector) and <b className="text-white/70 font-medium">ChatGPT</b> (Settings → Connectors, developer mode): paste this URL and sign in when asked.
          {' '}<b className="text-white/70 font-medium">Claude Code, Claude Desktop, Antigravity, Cursor</b> and other MCP clients: use the URL with a token from below.
        </p>
        <p className="mt-2 text-[12.5px] leading-relaxed text-white/45">
          If your app says there are too many tools (Cursor takes about 40), use <code className="text-white/70 break-all">{url}/short</code> instead: it lists the everyday tools and reaches all the others through them.
        </p>
      </div>

      {data?.apps?.length > 0 && (
        <div>
          <div className="text-[13px] font-medium text-white/75 mb-2">Connected apps</div>
          <ul className="flex flex-col divide-y divide-white/[0.06] rounded-[12px] border border-white/[0.08]">
            {data.apps.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <Plug className="w-4 h-4 text-white/40 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] text-white truncate">{a.name}</div>
                  <div className="text-[12px] text-white/40">{a.scopes.includes('write') ? 'Can edit projects' : 'Can read projects'} · connected {fmtDate(a.createdAt)} · {ago(a.lastUsedAt)}</div>
                </div>
                <ViewSwitch item={a} onChange={allowView} />
                <button type="button" className={btn.icon} onClick={() => revoke(a.id, a.name)} title="Disconnect" aria-label={`Disconnect ${a.name}`}><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <div className="text-[13px] font-medium text-white/75 mb-2">Access tokens</div>
        <form onSubmit={create} className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <input className={cn(inputClass, 'flex-1')} placeholder="Name, e.g. Claude Desktop" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Token name" />
          <label className="inline-flex items-center gap-2 text-[13px] text-white/65 px-1 select-none">
            <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} className="accent-white" />
            Can edit
          </label>
          <label className="inline-flex items-center gap-2 text-[13px] text-white/65 px-1 select-none" title="Pictures of your canvas are sent to the assistant, so it can check its work">
            <input type="checkbox" checked={view} onChange={(e) => setView(e.target.checked)} className="accent-white" />
            Can see the video
          </label>
          <button type="submit" className={cn(btn.secondary, 'inline-flex items-center gap-1.5 justify-center')} disabled={busy}>
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}Create token
          </button>
        </form>

        {fresh && (
          <div className="mt-3 p-3.5 rounded-[12px] border border-white/[0.12] bg-white/[0.03] flex flex-col gap-2.5">
            <div className="text-[12.5px] text-white/70">Copy this token now. It won't be shown again.</div>
            <CopyField value={fresh.token} label="token" />
            <div className="text-[12.5px] text-white/50 mt-1">Claude Code:</div>
            <CopyField value={`claude mcp add --transport http framity ${url} --header "Authorization: Bearer ${fresh.token}"`} label="command" />
            <div className="text-[12.5px] text-white/50 mt-1">Claude Desktop, Antigravity, Cursor (MCP config):</div>
            <pre className="text-[12px] leading-relaxed p-3 rounded-[10px] bg-black/40 border border-white/[0.08] text-white/80 overflow-x-auto">{desktopConfig}</pre>
          </div>
        )}

        {data && (
          <ul className="mt-3 flex flex-col divide-y divide-white/[0.06] rounded-[12px] border border-white/[0.08]">
            {!data.tokens.length && <li className="px-3.5 py-3 text-[12.5px] text-white/40">No tokens yet.</li>}
            {data.tokens.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <KeyRound className="w-4 h-4 text-white/40 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] text-white truncate">{t.name} <span className="font-mono text-white/35">{t.prefix}…</span></div>
                  <div className="text-[12px] text-white/40">{t.scopes.includes('write') ? 'Can edit' : 'Read only'} · made {fmtDate(t.createdAt)} · {ago(t.lastUsedAt)}</div>
                </div>
                <ViewSwitch item={t} onChange={allowView} />
                <button type="button" className={btn.icon} onClick={() => revoke(t.id, t.name)} title="Revoke" aria-label={`Revoke ${t.name}`}><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
