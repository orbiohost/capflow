'use client';
/*
 * The project opened on the server for an AI assistant (server/renderer), with nothing drawn around
 * it. It loads the project from the account, then answers the assistant's requests like an open
 * editor does (link.js): pictures, scripts, sound, previews. Every save from elsewhere is taken in
 * first, so it never works on an old version.
 */
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { upgradeCaptions } from '../captions';
import { db } from '../db';
import { upgradeTracks } from '../model';
import { useStudio } from '../store';
import { prepareProject } from '../sync';
import { setHidden } from './hidden';
import { listenToAgent, takeEdits } from './link';

const url = (id, rest) => `/api/studio/projects/${encodeURIComponent(id)}/${rest}`;

export function HiddenEditor({ id }) {
  const [state, setState] = useState('loading');
  useEffect(() => {
    setHidden();
    let es = null;
    let alive = true;
    (async () => {
      const { media } = await prepareProject(id);
      const doc = await db.getProject(id);
      if (!doc) throw new Error('it was not found');
      if (media?.failed?.length) throw new Error(`could not load ${media.failed.slice(0, 3).join(', ')}`);
      if (!alive) return;
      for (const k of ['folders', 'fonts', 'luts', 'markers']) doc[k] ||= [];
      upgradeCaptions(doc);
      upgradeTracks(doc);
      useStudio.getState().load(doc);
      // the server takes this connection as "ready"
      es = new EventSource(url(id, 'events'));
      es.addEventListener('saved', () => takeEdits(id));
      listenToAgent(es, id);
      setState('ready');
    })().catch((e) => {
      setState('failed');
      console.error('[studio] hidden editor', e);
      api(url(id, 'agent/hidden'), { method: 'POST', body: { error: e.message } }).catch(() => {});
    });
    return () => {
      alive = false;
      es?.close();
    };
  }, [id]);
  return <p data-hidden-editor={state}>{state}</p>;
}
