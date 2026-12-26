'use client';

import { useEffect, useState } from 'react';
import { Check, ExternalLink, Info, RotateCcw, Save } from 'lucide-react';
import { TEMPLATES } from '@framity/shared';
import { adminApi, inr } from '@/features/admin/api';
import { AnnouncementBar } from '@/components/AnnouncementBar';
import { Badge, Button, Card, ErrorNote, Field, Input, NumberInput, PageHeader, Segmented, Select, Spinner, Textarea, Toggle } from '@/features/admin/components/ui';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { TemplatePreview } from '@/features/captions/TemplatePreview';

// Admin -> Website & offers: one card per section of the site settings. New options go into the
// matching card (and DEFAULT_SITE in server/api/src/lib/settings.js).
const PREVIEW_TEMPLATE = TEMPLATES.find((t) => t.id === 'hi-desi-tadka') || TEMPLATES[0];

export default function AdminWebsitePage() {
  const [site, setSite] = useState(null);
  const [saved, setSaved] = useState(null); // last saved copy, to know what changed
  const [plans, setPlans] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    adminApi
      .customization()
      .then((s) => {
        setSite(s);
        setSaved(s);
      })
      .catch((e) => setError(e.message));
    adminApi.plans().then((d) => setPlans(d.plans || [])).catch(() => {});
  }, []);

  if (!site) return error ? <ErrorNote>{error}</ErrorNote> : <Spinner />;

  const dirty = JSON.stringify(site) !== JSON.stringify(saved);
  // set(section, key)(valueOrEvent)
  const set = (section, key) => (v) =>
    setSite((s) => ({ ...s, [section]: { ...s[section], [key]: v?.target ? (v.target.type === 'checkbox' ? v.target.checked : v.target.value) : v } }));

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      const next = await adminApi.saveCustomization(site);
      setSite(next);
      setSaved(next);
      setFlash(true);
      setTimeout(() => setFlash(false), 2500);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-5xl pb-24">
      <CaptionFontFaces />
      <PageHeader
        title="Website & offers"
        subtitle="What visitors see and who can join. Saved changes reach every visitor within a minute."
        actions={
          <a href="/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[11px] text-[13px] font-semibold text-white/70 hover:text-white bg-white/[0.06] border border-white/[0.08]">
            View site <ExternalLink className="w-3.5 h-3.5" />
          </a>
        }
      />

      <div className="space-y-5">
        <ErrorNote>{error}</ErrorNote>
        <AnnouncementCard a={site.announcement} set={(k) => set('announcement', k)} />
        <OfferCard offer={site.offer} plans={plans} set={(k) => set('offer', k)} />
        <SignupsCard signups={site.signups} set={(k) => set('signups', k)} />

        <Card
          title="Home page hero"
          description="The phone on the landing page: a looping demo clip, the animated captions, or both."
        >
          <div className="p-5 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_220px] gap-8">
            <div className="space-y-4">
              <Field
                label="Video link"
                hint="A direct link to an MP4 or WebM file (S3, Cloudinary, your CDN). YouTube and Instagram page links won't play. Vertical 9:16 clips fit best; it loops, muted until the visitor first taps. Leave empty to show only the animated captions."
              >
                <Input value={site.hero.videoUrl} onChange={set('hero', 'videoUrl')} placeholder="https://…/demo-clip.mp4" />
              </Field>
              <Field label="Poster image (optional)" hint="A still shown while the video loads, ideally the clip's first frame.">
                <Input value={site.hero.posterUrl} onChange={set('hero', 'posterUrl')} placeholder="https://…/demo-clip.jpg" />
              </Field>
              <Toggle checked={site.hero.showCaptions} onChange={set('hero', 'showCaptions')} label="Show the animated template captions on top of the video" />
            </div>
            <div>
              <div className="text-[12.5px] font-medium text-white/70 mb-2">Preview</div>
              <PhonePreview hero={site.hero} />
            </div>
          </div>
        </Card>
      </div>

      {/* save bar: only while something changed, always in reach */}
      <div
        className={`fixed inset-x-3 bottom-[max(1.25rem,env(safe-area-inset-bottom))] lg:left-[256px] z-40 flex justify-center pointer-events-none transition-all duration-300 ease-apple ${dirty || flash ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 invisible'}`}
      >
        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-3 pl-4 pr-2 py-2 rounded-2xl glass-menu max-lg:!bg-[#201a17] whitespace-nowrap">
          {flash && !dirty ? (
            <span className="flex items-center gap-1.5 pr-2 text-[13px] text-emerald-300"><Check className="w-4 h-4" /> Saved. It&apos;s live.</span>
          ) : (
            <>
              <span className="text-[13px] text-white/75">Unsaved<span className="max-sm:hidden"> changes</span></span>
              <Button variant="ghost" onClick={() => setSite(saved)} disabled={saving}>
                <RotateCcw className="w-4 h-4" /> Discard
              </Button>
              <Button variant="primary" onClick={save} disabled={saving}>
                <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save & publish'}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function AnnouncementCard({ a, set }) {
  return (
    <Card
      title="Announcement bar"
      description="One line at the very top of every page: a launch, a price change, planned downtime."
      actions={<Toggle checked={a.enabled} onChange={set('enabled')} label={a.enabled ? 'On' : 'Off'} />}
    >
      <div className="p-5 space-y-4">
        <Field label="Message">
          <Input value={a.message} onChange={set('message')} maxLength={200} placeholder="New: Hindi word-by-word captions are 2× faster" />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Link text (optional)">
            <Input value={a.linkLabel} onChange={set('linkLabel')} maxLength={40} placeholder="See what's new" />
          </Field>
          <Field label="Link (optional)" hint="A page on this site like /pricing, or a full https:// link.">
            <Input value={a.linkUrl} onChange={set('linkUrl')} placeholder="/pricing" />
          </Field>
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-4">
          <div>
            <div className="text-[12.5px] font-medium text-white/70 mb-1.5">Style</div>
            <Segmented value={a.tone} onChange={set('tone')} options={[['info', 'News'], ['success', 'Good news'], ['warning', 'Heads-up']]} />
          </div>
          <div>
            <div className="text-[12.5px] font-medium text-white/70 mb-1.5">Show to</div>
            <Segmented value={a.audience} onChange={set('audience')} options={[['everyone', 'Everyone'], ['visitors', 'Visitors'], ['members', 'Signed-in users']]} />
          </div>
        </div>
        <div>
          <div className="text-[12.5px] font-medium text-white/70 mb-1.5">Preview</div>
          <div className="rounded-xl overflow-hidden border border-white/[0.07]">
            {a.message ? (
              <AnnouncementBar preview={{ ...a, enabled: true }} />
            ) : (
              <div className="py-3 text-center text-[12.5px] text-white/35">Write a message to see it here</div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

// ISO <-> the value a datetime-local input wants (in the admin's own time zone)
const toLocalInput = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function OfferCard({ offer, plans, set }) {
  const paid = plans.filter((p) => p.priceMonthly > 0 || p.priceYearly > 0);
  const plan = plans.find((p) => p.code === offer.planCode);
  const regular = plan ? (offer.cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly) : 0;
  const pct = regular > 0 && offer.price > 0 ? Math.round((1 - offer.price / regular) * 100) : null;
  const end = new Date(offer.endsAt).getTime();
  const msLeft = end - Date.now();
  const state = !offer.enabled ? ['slate', 'Off'] : !(msLeft > 0) ? ['amber', 'Ended'] : ['emerald', `Live · ${leftLabel(msLeft)} left`];

  return (
    <Card
      title="Limited-time offer"
      description="The countdown strip above the header and the discounted price on one plan's card."
      actions={
        <>
          <Badge tone={state[0]}>{state[1]}</Badge>
          <Toggle checked={offer.enabled} onChange={set('enabled')} label="" />
        </>
      }
    >
      <div className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Name" hint="Shown in the strip, e.g. “Diwali offer”.">
            <Input value={offer.label} onChange={set('label')} maxLength={40} />
          </Field>
          <Field label="Ends">
            <Input type="datetime-local" value={toLocalInput(offer.endsAt)} onChange={(e) => set('endsAt')(e.target.value ? new Date(e.target.value).toISOString() : offer.endsAt)} />
          </Field>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_160px] gap-4 items-end">
          <Field label="Plan">
            <Select value={offer.planCode} onChange={set('planCode')}>
              {!plan && <option value={offer.planCode}>{offer.planCode}</option>}
              {paid.map((p) => (
                <option key={p.code} value={p.code}>{p.name}</option>
              ))}
            </Select>
          </Field>
          <div>
            <div className="text-[12.5px] font-medium text-white/70 mb-1.5">Billing</div>
            <Segmented value={offer.cycle} onChange={set('cycle')} options={[['monthly', 'Monthly'], ['yearly', 'Yearly']]} />
          </div>
          <Field label="Offer price (₹, excl. GST)">
            <NumberInput value={offer.price} onChange={set('price')} min={1} />
          </Field>
        </div>
        {plan && (
          <p className="text-[12.5px] text-white/50">
            Regular {plan.name} {offer.cycle} price is <span className="text-white/80">{inr(regular)}</span>
            {pct !== null && pct > 0 && <> · visitors see <span className="text-brand-soft font-medium">{pct}% off</span></>}
            {pct !== null && pct <= 0 && <span className="text-amber-300"> · the offer isn&apos;t lower than the regular price</span>}
          </p>
        )}
        <p className="flex items-start gap-2 text-[12px] text-white/40">
          <Info className="w-3.5 h-3.5 mt-px shrink-0" />
          The offer changes what the pricing page shows. Checkout still charges the plan&apos;s own price, so change the plan&apos;s price under Plans &amp; pricing if buyers should pay the offer price.
        </p>
      </div>
    </Card>
  );
}

const leftLabel = (ms) => {
  const h = Math.floor(ms / 3.6e6);
  return h >= 48 ? `${Math.floor(h / 24)} days` : h >= 1 ? `${h} h` : `${Math.max(1, Math.round(ms / 6e4))} min`;
};

function SignupsCard({ signups, set }) {
  return (
    <Card title="New sign-ups" description="Pause sign-ups during an incident or a private beta. People who already have an account can still sign in.">
      <div className="p-5 space-y-4">
        <Toggle
          checked={signups.open}
          onChange={set('open')}
          label={signups.open ? 'Anyone can create an account' : 'Sign-ups are paused'}
          hint="Admin emails (ADMIN_EMAILS on the server) can always sign up."
        />
        {!signups.open && (
          <Field label="Message on the sign-up page">
            <Textarea value={signups.closedMessage} onChange={set('closedMessage')} maxLength={200} />
          </Field>
        )}
      </div>
    </Card>
  );
}

function PhonePreview({ hero }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [hero.videoUrl]);
  const clip = hero.videoUrl && !failed ? hero.videoUrl : null;
  const captions = !clip || hero.showCaptions;

  return (
    <div>
      <div className="mx-auto w-[200px] rounded-[2rem] p-[5px] bg-gradient-to-b from-white/25 to-white/5">
        <div className="relative rounded-[1.7rem] overflow-hidden bg-black">
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-40 w-14 h-4 rounded-full bg-black" />
          {clip && (
            <video
              key={clip}
              src={clip}
              poster={hero.posterUrl || undefined}
              autoPlay
              muted
              loop
              playsInline
              onError={() => setFailed(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          )}
          {captions ? (
            <TemplatePreview template={PREVIEW_TEMPLATE} play="always" transparent={!!clip} className="relative w-full" />
          ) : (
            <div className="relative w-full aspect-[9/16]" />
          )}
        </div>
      </div>
      {hero.videoUrl && failed && (
        <p className="mt-3 text-[11px] text-amber-400 text-center">
          This link didn&apos;t play. Check it opens the video file itself, not a web page.
        </p>
      )}
    </div>
  );
}
