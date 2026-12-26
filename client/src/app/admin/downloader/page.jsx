'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, HardDrive, RefreshCw, Search, Trash2, Users, XCircle } from 'lucide-react';
import { formatMb } from '@framity/shared';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { adminApi, fmtDate } from '@/features/admin/api';
import { Badge, Button, Card, ErrorNote, Field, Input, PageHeader, Select, Spinner, Stat, Textarea, Toggle } from '@/features/admin/components/ui';

/**
 * Admin -> Video downloader: who may use Tools -> Video downloader (chosen accounts while it is
 * tried out, then everyone, never blocked ones), a switch and a daily test link per site, the best
 * quality per plan, where copyright complaints go, and the recent downloads, which can be removed.
 */
export default function AdminDownloaderPage() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');

  const apply = (d) => {
    setData(d);
    setForm({
      enabled: d.settings.enabled,
      emails: d.settings.emails.join('\n'),
      blocked: d.settings.blocked.join('\n'),
      sites: { ...d.settings.sites },
      qualities: { ...d.settings.qualities },
      testLinks: { ...d.settings.testLinks },
      reportEmail: d.settings.reportEmail,
    });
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
          blocked: form.blocked.split(/[\s,;]+/).filter(Boolean),
          sites: form.sites,
          qualities: form.qualities,
          testLinks: form.testLinks,
          reportEmail: form.reportEmail.trim(),
        }),
      );
      toast.success('Saved');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  // the importer looks for a "Test now" once a minute
  const testing = data?.health?.requestedAt && (!data.health.ranAt || data.health.requestedAt > data.health.ranAt);
  const testNow = async () => {
    setBusy('test');
    try {
      const { health } = await adminApi.testDownloader();
      setData((d) => ({ ...d, health }));
      toast.success('The importer tests the links within a minute. Refresh to see the results.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy('');
    }
  };

  const search = async (e) => {
    e?.preventDefault();
    setBusy('search');
    try {
      setData(await adminApi.downloader(query.trim()));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };

  const remove = async (job) => {
    const ok = await confirmDialog(
      `Remove “${job.title || job.url}” from ${job.email || 'this account'}? The file is deleted from Storage and from any project that uses it.`,
      { title: 'Remove after a copyright complaint', confirmLabel: 'Remove file', danger: true },
    );
    if (!ok) return;
    setBusy(job.id);
    try {
      setData(await adminApi.removeDownload(job.id, query.trim()));
      toast.success('File removed');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy('');
    }
  };

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data || !form) return <Spinner />;

  return (
    <div className="max-w-4xl">
      <PageHeader
        bar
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
        <Section title="Who can use it" description="Admin accounts only see the admin console, so test it with a normal account listed here.">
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
            <Field label="Blocked accounts" hint="Emails, one per line. Accounts with repeat copyright complaints. They never see the downloader, even when it is on for everyone.">
              <Textarea
                rows={3}
                value={form.blocked}
                onChange={(e) => setForm((f) => ({ ...f, blocked: e.target.value }))}
                placeholder="someone@example.com"
              />
            </Field>
            <p className="text-[12px] text-white/45">The downloader is always hidden in the Android app.</p>
          </div>
        </Section>

        <Section title="Best quality per plan" description="The highest quality each plan may download. “Plan default” follows the plan's export resolution.">
          <div className="grid sm:grid-cols-2 gap-3">
            {data.plans.map((p) => (
              <Field key={p.code} label={p.name}>
                <Select
                  value={form.qualities[p.code] ?? ''}
                  onChange={(e) =>
                    setForm((f) => {
                      const qualities = { ...f.qualities };
                      if (e.target.value) qualities[p.code] = Number(e.target.value);
                      else delete qualities[p.code];
                      return { ...f, qualities };
                    })
                  }
                >
                  <option value="">Plan default ({qualityLabel(p.defaultQuality)})</option>
                  {data.qualitySteps.map((q) => (
                    <option key={q} value={q}>
                      {qualityLabel(q)}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
        </Section>

        <Section title="Copyright complaints" description="Shown on the downloader page, so rights holders know where to write.">
          <Field label="Report address" hint={`Leave empty to use the business email${data.billingEmail ? ` (${data.billingEmail})` : ''}.`}>
            <Input
              type="email"
              value={form.reportEmail}
              onChange={(e) => setForm((f) => ({ ...f, reportEmail: e.target.value }))}
              placeholder="copyright@example.com"
            />
          </Field>
        </Section>

        <Section title="Sites" description="Switch a site off when it blocks the server or when its terms rule it out. Its links are then refused with a plain message.">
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
        </Section>

        <Section
          title="Daily test links"
          description="One public video per site. The importer checks them once a day, so you hear about a site that stopped working before users do."
          actions={
            <Button size="sm" onClick={testNow} disabled={busy === 'test' || testing}>
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} /> {testing ? 'Testing…' : 'Test now'}
            </Button>
          }
        >
          <div className="space-y-3">
            {data.sites.map((s) => {
              const r = data.health?.results?.[s.id];
              return (
                <Field key={s.id} label={s.name}>
                  <Input
                    value={form.testLinks[s.id] ?? ''}
                    onChange={(e) => setForm((f) => ({ ...f, testLinks: { ...f.testLinks, [s.id]: e.target.value } }))}
                    placeholder="https://…"
                  />
                  {r && (
                    <p className={`mt-1 text-[12px] flex items-center gap-1.5 ${r.ok ? 'text-emerald-300/80' : 'text-amber-300/90'}`}>
                      {r.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                      {r.ok ? 'Working' : 'Not working'}: {r.message} · {fmtDate(r.at)}
                    </p>
                  )}
                </Field>
              );
            })}
            <p className="text-[12px] text-white/45">Save after changing a link. A link the downloader would refuse is not kept.</p>
          </div>
        </Section>

        <Section
          title="Recent downloads"
          description="The latest 50. When a rights holder complains, find the download by its link or title and remove the file. Put repeat offenders in Blocked accounts."
        >
          <form onSubmit={search} className="flex gap-2 mb-3">
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Link or title" />
            <Button type="submit" disabled={busy === 'search'}>
              <Search className="w-3.5 h-3.5" /> Find
            </Button>
          </form>
          {data.recent.length ? (
            <ul className="divide-y divide-white/[0.06] text-[13px]">
              {data.recent.map((j) => (
                <li key={j.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4">
                  <span className="w-24 shrink-0 text-white/45">{fmtDate(j.updatedAt)}</span>
                  <span className="min-w-0 flex-1">
                    <a href={j.url} target="_blank" rel="noreferrer noopener" className="block truncate text-white/80 hover:text-white">
                      {j.title || j.url}
                    </a>
                    <span className="block truncate text-white/45">
                      {j.email || 'Deleted account'} · {j.destination === 'device' ? 'Device' : j.destination === 'project' ? 'Project' : 'Storage'}
                      {j.bytes ? ` · ${formatMb(j.bytes / 1024 / 1024)}` : ''}
                    </span>
                  </span>
                  {j.status === 'removed' ? (
                    <Badge tone="slate">Removed</Badge>
                  ) : (
                    <Button size="sm" variant="danger" onClick={() => remove(j)} disabled={busy === j.id}>
                      <Trash2 className="w-3.5 h-3.5" /> Remove file
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-white/45">{query ? 'No download matches.' : 'Nothing downloaded yet.'}</p>
          )}
        </Section>

        <Section title="Failed downloads" description="The last 7 days. Many failures from one site usually mean it is blocking the server, or yt-dlp needs the weekly rebuild.">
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
        </Section>
      </div>
    </div>
  );
}

/** (a Card has no space of its own around what is in it) */
const Section = ({ children, ...card }) => <Card {...card}><div className="p-5">{children}</div></Card>;

const qualityLabel = (q) => (q >= 2160 ? '4K' : `${q}p`);
