'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LayoutTemplate, Save, Trash2 } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { db } from '../../db';
import { PROJECT_TEMPLATES, fillPlaceholder, instantiate, isAudioSlot, placeholdersOf, projectToTemplate } from '../../templates';
import { projectFromTemplate, reelTemplatesApi } from '@/features/reelTemplates/api';
import { useAuth } from '@/components/AuthProvider';
import { SaveReelTemplateDialog } from '../SaveReelTemplate';
import { CustomizeList } from './CustomizeList';
import { useT } from '../../i18n';
import * as ops from '../../ops';
import { clipFromTemplate } from '../../advanced/essentials';
import { SAAS_SCENES, SCENE_DEFAULTS, SCENE_THEMES } from '@framity/shared/studio/saasScenes';
import { addSaasScene } from '../../saas';
import { Btn, ColorInput, Section, Select, askText } from '../ui';

const S = () => useStudio.getState();

export async function createFromTemplate(tplDoc, name) {
  const doc = instantiate(tplDoc, name);
  await db.saveProject(doc);
  return doc;
}

const THEME_OPTIONS = Object.entries(SCENE_THEMES).map(([id, th]) => [id, th.name]);

/** Ready-made product scenes, added at the playhead in the chosen look. */
function SaasScenes() {
  const [look, setLook] = useState({ theme: SCENE_DEFAULTS.theme, accent: SCENE_DEFAULTS.accent });
  return (
    <Section title="SaaS scenes" info="Scenes for a product video, added at the playhead. Change their words and pictures in the Inspector, or open one (double-click) to change everything.">
      <Select label="Look" value={look.theme} onChange={(theme) => setLook({ ...look, theme })} options={THEME_OPTIONS} />
      <ColorInput label="Main colour" value={look.accent} onChange={(accent) => setLook({ ...look, accent })} />
      <div className="flex flex-col gap-1.5 mt-1.5">
        {SAAS_SCENES.map((s) => (
          <button key={s.id} type="button" className="st-tile !text-left" onClick={() => addSaasScene(s.id, look)}>
            <div className="font-medium">{s.name}</div>
            <div className="st-label">{s.about}</div>
          </button>
        ))}
      </div>
    </Section>
  );
}

export function TemplatesPanel() {
  const t = useT();
  const router = useRouter();
  const [mine, setMine] = useState([]);
  const media = useStudio((s) => s.doc.media);
  const doc = useStudio((s) => s.doc);
  const placeholders = placeholdersOf(doc);
  const mogrts = useStudio((s) => s.prefs.mogrts || []);
  const refresh = () => db.listTemplates().then((l) => setMine(l.sort((a, b) => b.createdAt - a.createdAt)));
  useEffect(() => {
    refresh();
  }, []);
  // the admin's published reel templates
  const [reels, setReels] = useState(null);
  const [opening, setOpening] = useState(null);
  const [saving, setSaving] = useState(false);
  const isAdmin = useAuth().user?.role === 'admin';
  useEffect(() => {
    reelTemplatesApi.list().then(setReels).catch(() => setReels([]));
  }, []);
  const openReel = async (tpl) => {
    if (opening) return;
    setOpening(tpl.id);
    try {
      const created = await projectFromTemplate(tpl.id, { name: tpl.name });
      router.push(`/studio/${created.id}`);
    } catch (e) {
      setOpening(null);
      S().notify(e.message || 'Could not open the template', 'error');
    }
  };

  const use = async (doc, name) => {
    const created = await createFromTemplate(doc, name);
    router.push(`/studio/${created.id}`);
  };

  return (
    <div className="st-scroll h-full">
      <CustomizeList />
      {placeholders.length > 0 && (
        <Section title={`Placeholders in this project (${placeholders.length})`} info="Drop media from the Media panel onto a striped clip, or pick it here.">
          {placeholders.map((p) => (
            <div key={p.id} className="st-row">
              <span className="flex-1 truncate">{p.name}</span>
              <Select className="!w-36" value="" onChange={(id) => {
                const m = media.find((x) => x.id === id);
                if (m) S().commit((d) => fillPlaceholder(d, p.id, m));
              }} options={[['', 'Fill with…'], ...media.filter((m) => (isAudioSlot(doc, p) ? ['audio', 'video'] : ['video', 'image', 'gif']).includes(m.type)).map((m) => [m.id, m.name])]} />
            </div>
          ))}
        </Section>
      )}
      <Section title="Reel templates" info="Trending reels you can start from. Each opens as a new project: drop your clips on the striped placeholders and your sound on the audio slot." right={
        isAdmin && <Btn size="sm" onClick={() => setSaving(true)} title="Admins only: users see it once you publish it in Admin → Reel templates"><Save className="w-3.5 h-3.5" />{doc.templateSource?.id ? 'Update reel template' : 'Save as reel template'}</Btn>
      }>
        {reels === null && <p className="st-label">Loading…</p>}
        {reels?.length === 0 && <p className="st-label">No reel templates yet.</p>}
        <div className="grid grid-cols-2 gap-2">
          {(reels || []).map((tpl) => (
            <button key={tpl.id} type="button" className="st-tile !p-1.5 !text-left flex flex-col gap-1" onClick={() => openReel(tpl)} disabled={!!opening} title={tpl.description}>
              <div className="w-full aspect-[9/16] rounded-md overflow-hidden bg-black/30 flex items-center justify-center">
                {tpl.cover ? <img src={tpl.cover} alt="" className="w-full h-full object-cover" /> : <LayoutTemplate className="w-5 h-5 opacity-50" />}
              </div>
              <div className="font-medium text-[12px] leading-tight line-clamp-2">{opening === tpl.id ? 'Opening…' : tpl.name}</div>
              <div className="st-label text-[11px]">{tpl.slots} clips · {tpl.seconds}s</div>
            </button>
          ))}
        </div>
      </Section>
      {saving && <SaveReelTemplateDialog onClose={() => setSaving(false)} />}
      <SaasScenes />
      <Section title={t('Templates')} info="A template opens as a new project with placeholders for your clips.">
        <div className="flex flex-col gap-2">
          {PROJECT_TEMPLATES.map((tpl) => (
            <div key={tpl.id} className="st-tile !text-left flex gap-2 items-start" onClick={() => use(tpl.build(), tpl.name)}>
              <LayoutTemplate className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--s-accent-text)' }} />
              <div>
                <div className="font-medium">{tpl.name} <span className="st-badge ml-1">{tpl.aspect}</span></div>
                <div className="st-label">{tpl.description}</div>
              </div>
            </div>
          ))}
        </div>
      </Section>
      <Section title={t('My templates')} info="Save any project as a template: its media become drop-in placeholders." right={
        <Btn size="sm" onClick={async () => {
          const name = await askText({ title: 'Save as template', label: 'Template name', value: `${S().doc.name} template`, confirmLabel: 'Save template' });
          if (!name) return;
          await db.saveTemplate(projectToTemplate(S().doc, name));
          refresh();
          S().notify('Saved as a template');
        }}><Save className="w-3.5 h-3.5" />{t('Save as template')}</Btn>
      }>
        {mine.length === 0 && <p className="st-label">No templates yet.</p>}
        {mine.map((tpl) => (
          <div key={tpl.id} className="st-row">
            <span className="flex-1 truncate">{tpl.name} <span className="st-badge">{tpl.aspect}</span></span>
            <Btn size="sm" onClick={() => use(tpl.doc, tpl.name)}>{t('Use template')}</Btn>
            <Btn icon size="sm" variant="ghost" title={t('Delete')} onClick={async () => {
              await db.deleteTemplate(tpl.id);
              refresh();
            }}><Trash2 className="w-3.5 h-3.5" /></Btn>
          </div>
        ))}
      </Section>
      <Section title="Motion graphics templates" info="Titles and lower thirds made in Advanced mode: add one, then change its text, colours and settings in Properties > Customize.">
        {mogrts.length === 0 && <p className="st-label">None yet. In Advanced mode, right-click a pre-comp → Save as Motion Graphics template.</p>}
        {mogrts.map((tpl) => (
          <div key={tpl.id} className="st-row">
            <span className="flex-1 truncate">{tpl.name} <span className="st-badge">{tpl.clip.nested?.essentials?.length || 0} controls</span></span>
            <Btn size="sm" onClick={() => {
              const clip = clipFromTemplate(tpl);
              const id = S().commit((d) => ops.placeClip(d, clip, { start: S().time }).id);
              S().select([id]);
            }}>Add</Btn>
            <Btn icon size="sm" variant="ghost" title={t('Delete')} onClick={() => S().setPref('mogrts', mogrts.filter((x) => x.id !== tpl.id))}><Trash2 className="w-3.5 h-3.5" /></Btn>
          </div>
        ))}
      </Section>
    </div>
  );
}
