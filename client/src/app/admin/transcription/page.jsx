'use client';

import React, { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { adminApi, fmtDateTime } from '@/features/admin/api';
import { Button, Card, ErrorNote, Field, Input, NumberInput, PageHeader, Select, Spinner, Toggle } from '@/features/admin/components/ui';
import { cn } from '@/lib/cn';

const PROVIDERS = [
  {
    id: 'wapi',
    name: 'WAPI (Cueito API)',
    text: 'Hosted speech-to-text. Fast for long files: pieces are transcribed side by side. Billed by Cueito per second of audio.',
  },
  {
    id: 'modal',
    name: 'Modal GPU server',
    text: 'Our own engines on Modal GPUs (Framity Studio / Nova). A cold start can add 20 to 40 s; billed by Modal per GPU second.',
  },
];

export default function AdminTranscriptionPage() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    adminApi
      .transcription()
      .then((d) => {
        setData(d);
        setForm(d.settings);
      })
      .catch((e) => setError(e.message));
  }, []);

  if (!form) return error ? <ErrorNote>{error}</ErrorNote> : <Spinner />;

  const set = (key) => (v) => setForm((f) => ({ ...f, [key]: v?.target ? v.target.value : v }));
  const other = form.provider === 'wapi' ? 'Modal' : 'WAPI';
  const { status, wapi, wapiKeySet } = data;

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      const d = await adminApi.saveTranscription(form);
      setData(d);
      setForm(d.settings);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        bar
        title="Transcription"
        subtitle="Which speech service turns uploads into captions. Changes apply to the next job a worker picks up; nothing needs a restart."
        actions={
          <>
            {saved && <span className="text-xs text-emerald-400">Saved</span>}
            <Button onClick={() => setForm(data.defaults)} disabled={saving} title="Back to the recommended settings">
              <RotateCcw className="w-4 h-4" /> Defaults
            </Button>
            <Button variant="primary" onClick={save} disabled={saving}>
              <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save'}
            </Button>
          </>
        }
      />
      <div className="space-y-6">
        <ErrorNote>{error}</ErrorNote>

        <Card title="Default provider" description="Runs first for every transcription, translation re-check and re-transcribe.">
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Default provider">
              {PROVIDERS.map((p) => {
                const on = form.provider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set('provider')(p.id)}
                    className={cn(
                      'text-left p-4 rounded-[14px] border transition-colors',
                      on ? 'border-brand/70 bg-brand/[0.08]' : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]',
                    )}
                  >
                    <span className="flex items-center gap-2 text-[14px] font-semibold text-white">
                      <span className={cn('w-3.5 h-3.5 rounded-full border-2', on ? 'border-brand bg-brand' : 'border-white/30')} />
                      {p.name}
                    </span>
                    <span className="block mt-1.5 text-[12px] leading-snug text-white/50">{p.text}</span>
                  </button>
                );
              })}
            </div>
            {form.provider === 'wapi' && !wapiKeySet && (
              <p className="text-xs text-amber-400">
                CUEITO_API_KEY is not set in server/.env, so jobs will use Modal until it is.
              </p>
            )}
            {wapiKeySet && wapi && !wapi.ok && (
              <p className="text-xs text-amber-400" role="alert">
                Cueito does not accept the model “{wapi.model}” or the key right now, so WAPI jobs fail{form.fallback ? ' and Modal does the work' : ''}: {wapi.error}
              </p>
            )}
            <Toggle
              checked={form.fallback}
              onChange={set('fallback')}
              label={`Fall back to ${other} when ${form.provider === 'wapi' ? 'WAPI' : 'Modal'} fails`}
              hint="Recommended. Off: a failure shows the user an error (they can retry) instead of trying the other service."
            />
          </div>
        </Card>

        <Card title="Models">
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="WAPI model" hint={`Empty = ${wapi?.defaultModel || 'wapi-core'}`}>
              <Input value={form.wapiModel} onChange={set('wapiModel')} placeholder={wapi?.defaultModel || 'wapi-core'} maxLength={64} spellCheck={false} />
            </Field>
            <Field label="Modal engine" hint="Which GPU engine runs when Modal is used">
              <Select value={form.modalEngine} onChange={set('modalEngine')}>
                <option value="user">The one the user picked at upload</option>
                <option value="studio">Always Framity Studio (Whisper large-v3)</option>
                <option value="nova">Always Framity Nova (Qwen3-ASR)</option>
              </Select>
            </Field>
          </div>
        </Card>

        <Card title="Speed">
          <div className="p-5 space-y-3">
            <Field
              label="WAPI pieces at once (1–8)"
              hint="The audio is cut at pauses and the pieces are sent together: 4 makes a 10-minute video about 4× faster than 1. 1 sends them one by one, each with the previous text as context (slightly better continuity, much slower). Lower it if Cueito returns rate-limit errors."
            >
              <NumberInput value={form.parallel} onChange={set('parallel')} min={1} max={8} step={1} className="max-w-[120px]" />
            </Field>
          </div>
        </Card>

        <Card title="Status" description="What the worker found when it last started. Restart the worker after changing keys in server/.env.">
          <div className="p-5 space-y-2 text-sm">
            {wapi && <Status ok={wapi.ok} label={wapi.ok ? `Checked just now: Cueito accepts the key and the model ${wapi.model}` : `Checked just now: ${wapi.error}`} />}
            {!status ? (
              <p className="text-white/50 text-[13px]">No worker has reported yet. Start one (server/worker) and reload this page.</p>
            ) : (
              <>
                <Status ok={status.wapi?.ok} label={status.wapi?.ok ? 'WAPI reachable, API key accepted' : `WAPI: ${status.wapi?.error || 'not reachable'}`} />
                <Status ok={status.modal?.ok} label={status.modal?.ok ? `Modal app '${status.modal.app}' deployed and reachable` : `Modal: ${status.modal?.error || 'not reachable'}`} />
                <p className="pt-1 text-xs text-white/40">Checked {fmtDateTime(status.checkedAt)}</p>
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

function Status({ ok, label }) {
  return (
    <div className="flex items-start gap-2">
      <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${ok ? 'bg-emerald-400' : 'bg-amber-400'}`} />
      <span className={cn('break-words min-w-0', ok ? 'text-white/85' : 'text-amber-300')}>{label}</span>
    </div>
  );
}
