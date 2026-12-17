'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Download, HardDrive, Users } from 'lucide-react';
import { formatMb } from '@framity/shared';
import { toast } from '@/components/ui/dialogs';
import { adminApi, fmtDate } from '@/features/admin/api';
import { Button, Card, ErrorNote, Field, PageHeader, Spinner, Stat, Textarea, Toggle } from '@/features/admin/components/ui';

/**
 * Admin -> Video downloader: who may use Tools -> Video downloader (chosen accounts while it is
 * tried out, then everyone), a switch per site, and what failed lately.
 */
export default function AdminDownloaderPage() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const apply = (d) => {
    setData(d);
    setForm({ enabled: d.settings.enabled, emails: d.settings.emails.join('\n'), sites: { ...d.settings.sites } });
  };
  useEffect(() => {
    adminApi.downloader().then(apply).catch((e) => setError(e.message));
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      apply(
        await adminApi.saveDownloader({
          enabled: form.enabled,
          emails: form.emails.split(/[\s,;]+/).filter(Boolean),
          sites: form.sites,
        }),
      );
      toast.success('Saved');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data || !form) return <Spinner />;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Video downloader"
        subtitle="Tools → Video downloader fetches a video from a link into Storage, a project or the user's device. Keep it to chosen accounts until the legal review is done."
        actions={
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
        <Stat icon={Download} label="Downloads today" value={data.today.count} hint="finished in the last 24 hours" />
        <Stat icon={HardDrive} tone="cyan" label="Downloaded today" value={formatMb(data.today.bytes / 1024 / 1024)} hint="Storage and device copies" />
        <Stat icon={AlertTriangle} tone="amber" label="Failed this week" value={data.failed.length} hint="latest 50 below" />
      </div>

      <div className="grid gap-5">
        <Card title="Who can use it" description="Admin accounts only see the admin console, so test it with a normal account listed here.">
          <div className="space-y-4">
            <Toggle
              checked={form.enabled}
              onChange={(enabled) => setForm((f) => ({ ...f, enabled }))}
              label="On for everyone"
              hint="Every signed-in customer sees Tools → Video downloader. Leave off until the legal review is done."
            />
            <Field label="Chosen accounts" hint="Emails, one per line. These accounts can use it while it is off for everyone.">
              <Textarea
                rows={5}
                value={form.emails}
                onChange={(e) => setForm((f) => ({ ...f, emails: e.target.value }))}
                placeholder="tester@example.com"
              />
            </Field>
          </div>
        </Card>

        <Card title="Sites" description="Switch a site off when it blocks the server or when its terms rule it out. Its links are then refused with a plain message.">
          <div className="grid sm:grid-cols-2 gap-3">
            {data.sites.map((s) => (
              <Toggle
                key={s.id}
                checked={form.sites[s.id] !== false}
                onChange={(on) => setForm((f) => ({ ...f, sites: { ...f.sites, [s.id]: on } }))}
                label={s.name}
              />
            ))}
          </div>
        </Card>

        <Card title="Failed downloads" description="The last 7 days. Many failures from one site usually mean it is blocking the server, or yt-dlp needs the weekly rebuild.">
          {data.failed.length ? (
            <ul className="divide-y divide-white/[0.06] text-[13px]">
              {data.failed.map((j) => (
                <li key={j.id} className="py-2.5 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-4">
                  <span className="w-24 shrink-0 text-white/45">{fmtDate(j.updatedAt)}</span>
                  <span className="w-20 shrink-0 text-white/70 capitalize">{j.site}</span>
                  <span className="min-w-0 flex-1">
                    <a href={j.url} target="_blank" rel="noreferrer noopener" className="block truncate text-white/80 hover:text-white">
                      {j.url}
                    </a>
                    <span className="block text-white/45">{j.errorMessage}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-white/45 flex items-center gap-2">
              <Users className="w-4 h-4" /> Nothing failed this week.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
