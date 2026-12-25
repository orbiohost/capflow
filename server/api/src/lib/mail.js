// Emails to users, through Resend (https://resend.com/docs/api-reference/emails/send-email).
// Plain fetch, so there's no SDK to keep updated.
import crypto from 'crypto';
import { config } from '../config.js';

export const mailOn = () => !!(config.mail.key && config.mail.from);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Resolves to whether it was handed over. Never throws: the user can ask for it again. */
async function send({ to, subject, html, text }) {
  if (!mailOn()) return false;
  const id = crypto.randomUUID();
  for (let tries = 0; tries < 2; tries++) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        // the same key on the second try: one email even when only the answer got lost
        headers: { Authorization: `Bearer ${config.mail.key}`, 'Content-Type': 'application/json', 'Idempotency-Key': id },
        body: JSON.stringify({ from: config.mail.from, to: [to], subject, html, text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return true;
      const body = await res.json().catch(() => ({}));
      console.error(`mail: Resend answered ${res.status}: ${String(body.message || body.name || '').slice(0, 200)}`);
      if (res.status < 500 && res.status !== 429) return false;
    } catch (err) {
      console.error('mail: not sent,', err.message);
    }
  }
  return false;
}

// Tables and inline styles, because that is what mail programs understand
function letter({ title, lines, button, url, small }) {
  const p = (t, style = '') => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3f3a37;${style}">${esc(t)}</p>`;
  return `<!doctype html><html lang="en"><body style="margin:0;padding:0;background:#f5f2ef">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f2ef;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;padding:32px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif"><tr><td>
<p style="margin:0 0 24px;font-size:18px;font-weight:700;color:#0b0908">Framity</p>
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0b0908">${esc(title)}</h1>
${lines.map((l) => p(l)).join('\n')}
<p style="margin:24px 0"><a href="${esc(url)}" style="display:inline-block;background:#0b0908;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:13px 22px;border-radius:10px">${esc(button)}</a></p>
${p(small, 'font-size:13px;color:#8a827c')}
<p style="margin:0;font-size:12px;line-height:1.5;color:#8a827c;word-break:break-all">Button not working? Open this address:<br>${esc(url)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

const mail = (to, subject, parts) => send({ to, subject, html: letter(parts), text: [parts.title, ...parts.lines, `${parts.button}: ${parts.url}`, parts.small].join('\n\n') });

export const sendVerifyMail = (to, url) => mail(to, 'Confirm your email for Framity', {
  title: 'Confirm your email',
  lines: ['Open this link to confirm your address and start using your Framity account.'],
  button: 'Confirm email', url,
  small: 'The link works once, for 24 hours. If you did not sign up for Framity, ignore this email.',
});

export const sendResetMail = (to, url) => mail(to, 'Set a new Framity password', {
  title: 'Set a new password',
  lines: ['Somebody, hopefully you, asked for a new password for your Framity account.'],
  button: 'Choose a password', url,
  small: 'The link works once, for 1 hour. If you did not ask for it, ignore this email: your password stays as it is.',
});
