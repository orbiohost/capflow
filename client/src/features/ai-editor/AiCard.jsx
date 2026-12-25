'use client';
/* The AI Editor on the dashboard: type or drop here and the page opens with it. */
import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowUp, Paperclip } from 'lucide-react';
import { AI_ACCEPT, carry } from './api';
import { Orb } from './Orb';
import './aiEditor.css';

export function AiCard() {
  const router = useRouter(), pick = useRef(null);
  const [wish, setWish] = useState(''), [over, setOver] = useState(false);
  const go = (files) => { carry({ wish, files }); router.push('/ai-editor'); };
  return (
    <section className="aie aie-card mt-6 p-5 sm:p-6 flex flex-col sm:flex-row items-center gap-5 sm:gap-7" aria-labelledby="ai-card"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); go([...e.dataTransfer.files]); }}>
      <Orb size={92} mood={over ? 'drag' : 'idle'} />
      <div className="flex-1 min-w-0 w-full text-center sm:text-left">
        <h2 id="ai-card" className="text-[19px] font-semibold tracking-[-0.015em]"><Link href="/ai-editor" className="hover:text-brand-soft">AI Editor</Link></h2>
        <p className="mt-1 text-[13.5px] text-white/60">Add videos, a voice or product photos, say what you want, and get a finished edit you can still change.</p>
        <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); go([]); }}>
          <input ref={pick} type="file" multiple accept={AI_ACCEPT} className="hidden" onChange={(e) => e.target.files.length && go([...e.target.files])} />
          <button type="button" className="aie-btn !h-11 !px-3" onClick={() => pick.current.click()} aria-label="Add files" title="Add files"><Paperclip className="w-4 h-4" /></button>
          <input className="aie-field !h-11" value={wish} onChange={(e) => setWish(e.target.value)} maxLength={2000} placeholder="A reel for my new collection, prices big…" aria-label="What should the video be?" />
          <button className="aie-btn aie-main !h-11" aria-label="Go to the AI Editor"><ArrowUp className="w-4 h-4" /><span className="hidden sm:inline">Start</span></button>
        </form>
      </div>
    </section>
  );
}
