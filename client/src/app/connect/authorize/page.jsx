'use client';

// OAuth consent for the MCP connector: an AI app (Claude, ChatGPT...) sends the user here to
// allow it to read and edit their Studio projects. Signed out, it goes to /login and comes back.
import { useEffect, useMemo, useState } from 'react';
import { Check, Clapperboard, Loader2, ShieldCheck, X } from 'lucide-react';
import { api } from '@/lib/api';

export default function AuthorizePage() {
  const [query, setQuery] = useState(null);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [view, setView] = useState(true);

  useEffect(() => setQuery(Object.fromEntries(new URLSearchParams(window.location.search))), []);
  const qs = useMemo(() => (query ? new URLSearchParams(query).toString() : ''), [query]);

  useEffect(() => {
    if (!query) return;
    api(`/api/oauth/authorize/info?${qs}`)
      .then((i) => {
        if (!i.signed_in) {
          window.location.replace(`/login?next=${encodeURIComponent(`/connect/authorize?${qs}`)}`);
          return;
        }
        setInfo(i);
      })
      .catch((e) => setError(e.message));
  }, [query, qs]);

  const decide = async (decision) => {
    setBusy(decision);
    try {
      const { redirect } = await api('/api/oauth/authorize', { method: 'POST', body: { ...query, decision, allow_view: view } });
      window.location.assign(redirect);
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  };

  const canWrite = info?.scopes?.includes('write');
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-black text-white">
      <div className="w-full max-w-[420px] rounded-[18px] border border-white/[0.09] bg-white/[0.03] p-7">
        <div className="flex items-center gap-3 mb-6">
          <span className="w-10 h-10 rounded-[12px] bg-white/[0.07] inline-flex items-center justify-center"><Clapperboard className="w-5 h-5" /></span>
          <div>
            <div className="text-[12px] text-white/45">Framity Studio</div>
            <h1 className="text-[17px] font-semibold leading-tight">{info ? `Connect ${info.client_name}` : 'Connect an AI assistant'}</h1>
          </div>
        </div>

        {error ? (
          <p className="text-[13.5px] text-ios-red leading-relaxed">{error}</p>
        ) : !info ? (
          <div className="flex items-center gap-2 text-[13px] text-white/50"><Loader2 className="w-4 h-4 animate-spin" />Checking the request…</div>
        ) : (
          <>
            <p className="text-[13.5px] text-white/70 leading-relaxed">
              <b className="text-white font-semibold">{info.client_name}</b> wants to use your Framity account{info.email ? <> (<span className="text-white/85">{info.email}</span>)</> : null}. It will be able to:
            </p>
            <ul className="mt-4 flex flex-col gap-2.5 text-[13.5px]">
              <li className="flex gap-2.5"><Check className="w-4 h-4 mt-0.5 text-ios-green shrink-0" />See your Studio projects, their clips and captions</li>
              {canWrite && <li className="flex gap-2.5"><Check className="w-4 h-4 mt-0.5 text-ios-green shrink-0" />Edit them: arrange and trim clips, add titles, transitions, effects and animation, fix captions</li>}
              <li>
                <label className="flex gap-2.5 cursor-pointer">
                  <input type="checkbox" checked={view} onChange={(e) => setView(e.target.checked)} className="w-4 h-4 mt-0.5 shrink-0 accent-white" />
                  <span>See the video: pictures of your canvas are sent to {info.client_name}, so it can check its work<span className="block text-[12.5px] text-white/40">Optional. You can change this later.</span></span>
                </label>
              </li>
              <li className="flex gap-2.5"><X className="w-4 h-4 mt-0.5 text-white/35 shrink-0" /><span className="text-white/55">Not see your password, billing or other account settings</span></li>
            </ul>
            <p className="mt-4 text-[12.5px] text-white/40 leading-relaxed flex gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              You'll be sent back to {info.redirect_host}. Disconnect it any time in Account → AI connectors.
            </p>
            <div className="mt-6 flex gap-2.5">
              <button type="button" onClick={() => decide('deny')} disabled={!!busy} className="flex-1 h-10 rounded-[11px] text-[13.5px] font-semibold bg-white/[0.06] border border-white/[0.09] hover:bg-white/[0.1] disabled:opacity-50">
                {busy === 'deny' ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Cancel'}
              </button>
              <button type="button" onClick={() => decide('allow')} disabled={!!busy} className="flex-1 h-10 rounded-[11px] text-[13.5px] font-semibold bg-white text-black hover:bg-white/90 disabled:opacity-50">
                {busy === 'allow' ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Allow'}
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
