'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LayoutTemplate, Save, Trash2 } from 'lucide-react';
import { useStudio } from '../../store';
import { db } from '../../db';
import { PROJECT_TEMPLATES, fillPlaceholder, instantiate, placeholdersOf, projectToTemplate } from '../../templates';
import { useT } from '../../i18n';
import { Btn, Section, Select, askText } from '../ui';

const S = () => useStudio.getState();

export async function createFromTemplate(tplDoc, name) {
  const doc = instantiate(tplDoc, name);
  await db.saveProject(doc);
  return doc;
}

export function TemplatesPanel() {
  const t = useT();
  const router = useRouter();
  const [mine, setMine] = useState([]);
  const media = useStudio((s) => s.doc.media);
  const placeholders = useStudio((s) => placeholdersOf(s.doc));
  const refresh = () => db.listTemplates().then((l) => setMine(l.sort((a, b) => b.createdAt - a.createdAt)));
  useEffect(() => {
    refresh();
  }, []);

  const use = async (doc, name) => {
    const created = await createFromTemplate(doc, name);
    router.push(`/studio/${created.id}`);
  };

  return (
    <div className="st-scroll h-full">
      {placeholders.length > 0 && (
        <Section title={`Placeholders in this project (${placeholders.length})`} info="Drop media from the Media panel onto a striped clip, or pick it here.">
          {placeholders.map((p) => (
            <div key={p.id} className="st-row">
              <span className="flex-1 truncate">{p.name}</span>
              <Select className="!w-36" value="" onChange={(id) => {
                const m = media.find((x) => x.id === id);
                if (m) S().commit((d) => fillPlaceholder(d, p.id, m));
              }} options={[['', 'Fill with…'], ...media.filter((m) => ['video', 'image', 'gif'].includes(m.type)).map((m) => [m.id, m.name])]} />
            </div>
          ))}
        </Section>
      )}
      <Section title={t('Templates')} info="A template opens as a new project with placeholders for your clips.">
        <div className="flex flex-col gap-2">
          {PROJECT_TEMPLATES.map((tpl) => (
            <div key={tpl.id} className="st-tile !text-left flex gap-2 items-start" onClick={() => use(tpl.build(), tpl.name)}>
              <LayoutTemplate className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--s-accent)' }} />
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
    </div>
  );
}
