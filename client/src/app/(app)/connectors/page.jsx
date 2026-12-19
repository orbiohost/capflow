'use client';

import { Check, KeyRound, LogIn, Plug } from 'lucide-react';
import { AiConnectors } from '@/features/account/AiConnectors';

// Where each assistant is set up: web apps sign in through OAuth, desktop and IDE apps use a token
const APPS = [
  { name: 'Claude', how: 'Settings → Connectors → Add custom connector', auth: 'signin' },
  { name: 'ChatGPT', how: 'Settings → Connectors (developer mode) → Create', auth: 'signin' },
  { name: 'Claude Code', how: 'Run the command shown after you create a token', auth: 'token' },
  { name: 'Claude Desktop', how: 'Add the config shown after you create a token', auth: 'token' },
  { name: 'Antigravity', how: 'Add Framity to its MCP servers config, with a token', auth: 'token' },
  { name: 'Cursor & others', how: 'Any MCP client: the URL plus a token', auth: 'token' },
];

// The pop-up before each call is the assistant app's own: only the user can turn it off, there
const ALLOW = [
  { name: 'Claude', how: 'Choose "Always allow" in the pop-up, or set it for Framity under Settings → Connectors' },
  { name: 'ChatGPT', how: 'Choose to remember your answer in the pop-up. It lasts for that chat, and a new chat asks again' },
  { name: 'Claude Code', how: 'Choose "don\'t ask again" in the prompt, or allow the framity tools with /permissions' },
  { name: 'Antigravity, Cursor & others', how: 'Look for "Always allow" or an allowlist in the pop-up or the MCP settings' },
];

const CAN = [
  'List, read and create Studio projects',
  'See the canvas and check its own work, frame by frame (if you allow it)',
  'Work live in your editor with its own cursor, which you can pause',
  'Carry on while your editor is closed, and show you a preview video in the chat',
  'Upload files it found on the internet, or made itself, into your project',
  'Add clips and titles; move, trim, split and delete them',
  'Apply transitions, effects, colour looks and keyframes',
  'Draw its own shapes, curves and icons, animated graphics and travel maps',
  'Work in layers: masks, mattes, 3D, cameras, expressions and 60+ layer effects',
  'Cut by what is said: filler words, pauses, repeated takes',
  'Review the whole video for mistakes, and run scripts for bigger jobs',
  'Save checkpoints to go back to, one before its first edit',
  'Edit captions, add tracks and markers',
  'Open the Export dialog in your editor',
];

function Panel({ title, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-white/[0.07] bg-[#131111] ${className}`}>
      {title && <h2 className="px-4 pt-3.5 pb-3 text-[13.5px] font-semibold text-white border-b border-white/[0.06]">{title}</h2>}
      <div className="p-4">{children}</div>
    </section>
  );
}

export default function ConnectorsPage() {
  return (
    <div className="max-w-[1280px] mx-auto">
      <header className="flex items-start gap-3.5">
        <span className="mt-0.5 w-10 h-10 rounded-lg bg-brand/[0.13] text-brand flex items-center justify-center shrink-0">
          <Plug className="w-5 h-5" />
        </span>
        <div className="min-w-0">
          <h1 className="text-[24px] sm:text-[26px] leading-tight font-semibold tracking-[-0.02em] text-white">AI connectors</h1>
          <p className="mt-1 max-w-[640px] text-[13.5px] leading-relaxed text-white/50">
            Let Claude, ChatGPT, Antigravity or another AI assistant read and edit your Studio projects. Their edits appear in your open editor
            right away, and Ctrl+Z undoes them.
          </p>
        </div>
      </header>

      <div className="mt-8 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
        <Panel title="Connect an assistant">
          <AiConnectors />
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="Where to add it">
            <ul className="-my-1 divide-y divide-white/[0.06]">
              {APPS.map((a) => (
                <li key={a.name} className="py-2.5 flex items-start gap-3">
                  <span className="mt-0.5 w-6 h-6 rounded-md bg-white/[0.06] flex items-center justify-center shrink-0 text-white/55" title={a.auth === 'signin' ? 'Signs in with your Framity account' : 'Uses an access token'}>
                    {a.auth === 'signin' ? <LogIn className="w-3.5 h-3.5" /> : <KeyRound className="w-3.5 h-3.5" />}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-white/90">{a.name}</div>
                    <div className="text-[12px] leading-snug text-white/45">{a.how}</div>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11.5px] leading-relaxed text-white/35">
              Claude and ChatGPT on the web can only reach Framity at a public HTTPS address, not localhost.
            </p>
          </Panel>

          <Panel title="Stop repeated permission pop-ups">
            <p className="text-[12.5px] leading-relaxed text-white/55">
              Framity asks you once, when you connect. Pop-ups after that come from your AI app, so allow Framity there:
            </p>
            <ul className="mt-2 -mb-1 divide-y divide-white/[0.06]">
              {ALLOW.map((a) => (
                <li key={a.name} className="py-2.5">
                  <div className="text-[13px] font-medium text-white/90">{a.name}</div>
                  <div className="text-[12px] leading-snug text-white/45">{a.how}</div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11.5px] leading-relaxed text-white/35">
              Tools that delete, cut or restore are marked, so your app may still ask for those. A checkpoint is saved before the first edit, and you can press Pause AI in the editor at any time.
            </p>
          </Panel>

          <Panel title="What the assistant can do">
            <ul className="space-y-2">
              {CAN.map((c) => (
                <li key={c} className="flex items-start gap-2 text-[12.5px] leading-snug text-white/65">
                  <Check className="mt-px w-3.5 h-3.5 text-brand shrink-0" />
                  {c}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11.5px] leading-relaxed text-white/35">
              It searches with its own web search and tells you where each file came from: check the licence before you publish. Read-only tokens can't change anything.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
