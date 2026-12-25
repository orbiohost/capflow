'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowUpRight, Check, Copy, Loader2, LogOut, Upload } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { AVATAR_SHAPES, ShapeAvatar } from '@/components/account/avatars';
import { Avatar } from '@/components/account/UserMenu';
import { toast } from '@/components/ui/dialogs';
import { GoogleLogo, googleError, useGoogle } from '@/features/auth/Google';
import { accountApi, fmtDate } from '@/features/account/api';
import { ErrorNote, inputClass } from '@/features/account/ui';
import { cn } from '@/lib/cn';
import { APP_VERSION, BUILD_DATE, BUILD_SHA, EDITOR_VERSION } from '@/lib/version';

const btn = {
  primary: 'h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-white text-black hover:bg-white/90 disabled:opacity-40 disabled:cursor-not-allowed',
  secondary:
    'h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-white/[0.06] border border-white/[0.09] text-white hover:bg-white/[0.1] disabled:opacity-40 disabled:cursor-not-allowed',
  ghost: 'h-9 px-3 rounded-[10px] text-[13px] font-medium text-white/60 hover:text-white hover:bg-white/[0.06] disabled:opacity-40',
};

// One settings group: what it is on the left, the controls on the right
function Section({ title, description, children, danger }) {
  return (
    <section className="grid gap-5 md:grid-cols-[220px_1fr] md:gap-10 py-8 border-t border-white/[0.07] first:border-t-0 first:pt-0">
      <div>
        <h2 className={cn('text-[15px] font-semibold', danger ? 'text-ios-red' : 'text-white')}>{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-white/45">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Label({ children, hint }) {
  return (
    <span className="flex items-baseline justify-between gap-3 mb-1.5">
      <span className="text-[13px] font-medium text-white/75">{children}</span>
      {hint && <span className="text-[12px] text-white/35">{hint}</span>}
    </span>
  );
}

// square-crops the picture from its centre and shrinks it to 256px before it leaves the browser
async function toAvatarImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPG, PNG or WebP image');
  if (file.size > 15 * 1024 * 1024) throw new Error('That image is over 15 MB');
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  bitmap.close?.();
  const webp = canvas.toDataURL('image/webp', 0.86);
  // browsers without a WebP encoder hand back a PNG; JPEG is smaller then
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.88);
}

function AvatarPicker({ profile, onSaved }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(''); // 'photo' | shape id | 'remove'
  const current = profile.avatar || null;

  const run = async (key, fn) => {
    setBusy(key);
    try {
      const { profile: p } = await fn();
      onSaved(p);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) run('photo', async () => accountApi.uploadAvatar(await toAvatarImage(file)));
  };

  const pick = (avatar) => avatar !== current && run(avatar || 'remove', () => accountApi.updateProfile({ avatar }));

  return (
    <div>
      <div className="flex items-center gap-5">
        <div className="relative">
          <Avatar user={profile} size="2xl" className="ring-1 ring-white/10" />
          {busy && (
            <span className="absolute inset-0 rounded-full bg-black/55 flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-white" />
            </span>
          )}
        </div>
        <div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy} className={cn(btn.secondary, 'inline-flex items-center gap-1.5')}>
              <Upload className="w-3.5 h-3.5" /> Upload photo
            </button>
            {current && (
              <button type="button" onClick={() => pick(null)} disabled={!!busy} className={btn.ghost}>
                Remove
              </button>
            )}
          </div>
          <p className="mt-2 text-[12px] text-white/40">JPG, PNG or WebP. Cropped to a square.</p>
        </div>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onFile} />
      </div>

      <div className="mt-6">
        <Label>Or pick an avatar</Label>
        <div role="radiogroup" aria-label="Avatar" className="grid grid-cols-6 sm:grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2.5 max-w-[420px]">
          {AVATAR_SHAPES.map((s) => {
            const value = `shape:${s.id}`;
            const on = current === value;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={s.id}
                disabled={!!busy}
                onClick={() => pick(value)}
                className={cn(
                  'relative aspect-square rounded-full overflow-hidden transition-transform hover:scale-[1.06] focus-visible:outline-none',
                  on ? 'ring-2 ring-white ring-offset-2 ring-offset-ink' : 'ring-1 ring-white/10 hover:ring-white/30',
                )}
              >
                <ShapeAvatar shape={s} className="w-full h-full" />
                {on && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                    <Check className="w-4 h-4 text-white" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function NameForm({ profile, onSaved }) {
  const [name, setName] = useState(profile.name || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dirty = name.trim() !== (profile.name || '');

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await accountApi.updateProfile({ name });
      onSaved(res.profile);
      toast.success('Name updated');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      <ErrorNote>{error}</ErrorNote>
      <label className="block">
        <Label>Full name</Label>
        <div className="flex gap-2">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          {dirty && (
            <button type="submit" disabled={saving} className={cn(btn.primary, 'shrink-0')}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          )}
        </div>
      </label>
      <label className="block">
        <Label hint="Contact support to change it">Email</Label>
        <input className={inputClass} value={profile.email} disabled />
      </label>
    </form>
  );
}

function PasswordForm({ has, onSaved }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const ready = (!has || form.currentPassword) && form.newPassword && form.confirm;

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (form.newPassword !== form.confirm) return setError('The new passwords do not match');
    setSaving(true);
    try {
      await accountApi.changePassword({ currentPassword: form.currentPassword, newPassword: form.newPassword });
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      toast.success(has ? 'Password changed. Your other devices are signed out.' : 'Password set');
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      <ErrorNote>{error}</ErrorNote>
      {has ? (
        <label className="block">
          <Label>Current password</Label>
          <input type="password" autoComplete="current-password" className={inputClass} value={form.currentPassword} onChange={set('currentPassword')} />
        </label>
      ) : (
        <p className="text-[13px] leading-relaxed text-white/50">You sign in with Google. Set a password to log in with your email too, for example in the Windows and Android apps.</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <Label>New password</Label>
          <input type="password" autoComplete="new-password" className={inputClass} value={form.newPassword} onChange={set('newPassword')} />
        </label>
        <label className="block">
          <Label>Confirm new password</Label>
          <input type="password" autoComplete="new-password" className={inputClass} value={form.confirm} onChange={set('confirm')} />
        </label>
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] text-white/40">At least 8 characters, with letters and numbers.</p>
        <button type="submit" disabled={!ready || saving} className={btn.secondary}>
          {saving ? 'Saving…' : has ? 'Update password' : 'Set password'}
        </button>
      </div>
    </form>
  );
}

function GoogleAccount({ signIn, onChanged }) {
  const { google } = useGoogle();
  const [busy, setBusy] = useState(false);
  if (!google && !signIn.google) return null;
  const disconnect = async () => {
    setBusy(true);
    try {
      await accountApi.disconnectGoogle();
      toast.success('Google disconnected');
      onChanged();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-6 pt-6 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <div className="text-[13px] font-medium text-white/75 flex items-center gap-2"><GoogleLogo className="w-4 h-4" /> Google</div>
        <p className="mt-0.5 text-[12px] text-white/40">{signIn.google ? 'Connected. You can log in with one click.' : 'Connect it to log in with one click.'}</p>
      </div>
      {signIn.google ? (
        <button type="button" onClick={disconnect} disabled={busy || !signIn.password} title={signIn.password ? undefined : 'Set a password first'} className={cn(btn.secondary, 'shrink-0')}>
          Disconnect
        </button>
      ) : (
        <a href="/api/auth/google?link=1" className={cn(btn.secondary, 'shrink-0 inline-flex items-center')}>Connect Google</a>
      )}
    </div>
  );
}

function Sessions() {
  const [busy, setBusy] = useState(false);
  const signOutOthers = async () => {
    setBusy(true);
    try {
      await accountApi.signOutOthers();
      toast.success('Signed out of all other devices');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-6 pt-6 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <div className="text-[13px] font-medium text-white/75">Other sessions</div>
        <p className="mt-0.5 text-[12px] text-white/40">Signed in on a shared or lost device? End every session except this one.</p>
      </div>
      <button type="button" onClick={signOutOthers} disabled={busy} className={cn(btn.secondary, 'shrink-0 inline-flex items-center gap-1.5')}>
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
        Sign out other devices
      </button>
    </div>
  );
}

function DeleteAccount({ hasPassword }) {
  const router = useRouter();
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const remove = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await accountApi.remove({ password, confirm });
      await logout();
      router.replace('/');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-[14px] border border-ios-red/20 bg-ios-red/[0.04]">
        <p className="text-[13px] text-white/55">
          Issued GST invoices are kept for tax records. Time left on a paid plan is not refunded.
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="shrink-0 h-9 px-4 rounded-[10px] text-[13px] font-semibold border border-ios-red/35 text-ios-red hover:bg-ios-red/10"
        >
          Delete account
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={remove} className="space-y-4 p-4 rounded-[14px] border border-ios-red/25 bg-ios-red/[0.04]">
      <div className="flex gap-2 text-[13px] text-[#FF6961]">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        All your projects and exported videos are deleted immediately.
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {hasPassword && (
          <label className="block">
            <Label>Your password</Label>
            <input type="password" autoComplete="current-password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        <label className="block">
          <Label>Type DELETE to confirm</Label>
          <input className={inputClass} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className={btn.ghost}>
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || (hasPassword && !password) || confirm !== 'DELETE'}
          className="h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-ios-red hover:brightness-110 text-white disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {busy ? 'Deleting…' : 'Permanently delete'}
        </button>
      </div>
    </form>
  );
}

function AboutVersion() {
  const built = BUILD_DATE ? new Date(BUILD_DATE) : null;
  const rows = [
    ['Framity', `v${APP_VERSION}`],
    ['Studio editor', `v${EDITOR_VERSION}`],
    ['Build', BUILD_SHA],
    ['Released', built && !Number.isNaN(built.getTime()) ? fmtDate(built) : '—'],
  ];
  const copy = async () => {
    const text = `Framity v${APP_VERSION} · Editor v${EDITOR_VERSION} · build ${BUILD_SHA}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Version info copied');
    } catch {
      toast.error('Could not copy');
    }
  };
  return (
    <div className="p-4 rounded-[14px] border border-white/[0.08] bg-white/[0.02]">
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-white/40">{k}</dt>
            <dd className="mt-0.5 font-semibold text-white tabular-nums truncate font-mono text-[12.5px]">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 pt-4 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-[12px] text-white/40">Include these when you contact support about a problem.</p>
        <button type="button" onClick={copy} className={cn(btn.secondary, 'shrink-0 inline-flex items-center gap-1.5')}>
          <Copy className="w-3.5 h-3.5" /> Copy version info
        </button>
      </div>
    </div>
  );
}

export default function AccountPage() {
  const { patchUser, usage } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = () =>
    accountApi
      .get()
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
    // back from Google
    const google = new URLSearchParams(window.location.search).get('google');
    if (!google) return;
    window.history.replaceState(null, '', window.location.pathname);
    if (google === 'connected') toast.success('Google connected');
    else toast.error(googleError(google));
  }, []);

  if (!data) {
    return (
      <div className="flex justify-center py-24">
        {error ? <p className="text-ios-red text-sm">{error}</p> : <Loader2 className="w-7 h-7 text-white/40 animate-spin" />}
      </div>
    );
  }

  const { profile, stats, signIn = { password: true, google: false } } = data;
  const paid = profile.plan !== 'free';
  const onSaved = (p) => {
    setData((d) => ({ ...d, profile: { ...d.profile, ...p } }));
    patchUser({ name: p.name, avatar: p.avatar ?? null });
  };

  return (
    <div className="max-w-[920px]">
      {/* header: who you are, at a glance */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-8 mb-8 border-b border-white/[0.07]">
        <Avatar user={profile} size="xl" className="ring-1 ring-white/10" />
        <div className="min-w-0 flex-1">
          <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-white truncate">{profile.name || 'Your account'}</h1>
          <p className="text-[13.5px] text-white/45 truncate">
            {profile.email} · Member since {fmtDate(profile.createdAt)}
          </p>
        </div>
        <dl className="flex gap-8 text-[13px]">
          {[
            ['Projects', stats.projects],
            ['Exports', stats.exports],
            ['Last sign-in', fmtDate(profile.lastLoginAt)],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-white/40">{k}</dt>
              <dd className="mt-0.5 font-semibold text-white tabular-nums">{typeof v === 'number' ? v.toLocaleString('en-IN') : v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <Section title="Profile picture" description="Shown in the sidebar and menus. Upload your own photo or choose one of ours.">
        <AvatarPicker profile={profile} onSaved={onSaved} />
      </Section>

      <Section title="Personal details" description="Your name also goes on invoices when no billing name is set.">
        <NameForm profile={profile} onSaved={onSaved} />
      </Section>

      <Section title="Security" description="Change your password and manage where you're signed in.">
        <PasswordForm key={String(signIn.password)} has={signIn.password} onSaved={load} />
        <GoogleAccount signIn={signIn} onChanged={load} />
        <Sessions />
      </Section>

      <div id="ai-connectors" className="scroll-mt-24">
        <Section title="AI connectors" description="Let Claude, ChatGPT, Antigravity or another AI assistant read and edit your Studio projects. Their edits appear in your open editor right away, and Ctrl+Z undoes them.">
          <Link
            href="/connectors"
            className="flex items-center justify-between gap-3 p-4 rounded-[14px] border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04] transition-colors"
          >
            <span className="text-[13.5px] text-white/80">Connector URL, connected apps and access tokens</span>
            <span className="text-[13px] font-semibold text-white">Open AI connectors →</span>
          </Link>
        </Section>
      </div>

      <Section title="Plan & billing" description="Subscription, GST details and invoices.">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-[14px] border border-white/[0.08] bg-white/[0.02]">
          <div>
            <div className="text-[14px] font-semibold text-white capitalize">{paid ? `${usage?.planName || profile.plan} plan` : 'Free plan'}</div>
            <p className="mt-0.5 text-[12.5px] text-white/45">
              {paid
                ? `${profile.billingCycle ? `Billed ${profile.billingCycle} · ` : ''}active until ${fmtDate(profile.planExpiresAt)}`
                : 'Upgrade for more credits and watermark-free exports.'}
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Link href="/billing/invoices" className={cn(btn.ghost, 'inline-flex items-center')}>
              Invoices
            </Link>
            <Link href="/billing" className={cn(btn.secondary, 'inline-flex items-center gap-1')}>
              Manage plan <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </Section>

      <Section title="About" description="The version of Framity and of the Studio editor you are using.">
        <AboutVersion />
      </Section>

      <Section title="Delete account" description="Permanently removes your account, projects and videos." danger>
        <DeleteAccount hasPassword={signIn.password} />
      </Section>
    </div>
  );
}
