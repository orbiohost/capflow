// Checks accounts and payments without a database or the internet: verification emails, forgotten
// passwords, Google, free credits, who may do what, and every way a payment can go. Resend, Google and
// Razorpay are played here.
//
//   npm run check:accounts
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { memoryDb } from './memory-db.js';

// never the real database or the real keys
const mine = {
  DATABASE_URL: 'mongodb://127.0.0.1:1/accounts-check?serverSelectionTimeoutMS=300&connectTimeoutMS=300', APP_URL: 'http://localhost:3000', NODE_ENV: 'test', TRUST_PROXY: '1',
  RESEND_API_KEY: 're_check', MAIL_FROM: 'Framity <hello@framity.test>', GOOGLE_CLIENT_ID: 'check.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'check-secret',
  S3_BUCKET: 'check', AWS_REGION: 'ap-south-1', S3_ENDPOINT: 'http://127.0.0.1:1', AWS_ACCESS_KEY_ID: 'check', AWS_SECRET_ACCESS_KEY: 'check',
  RAZORPAY_KEY_ID: 'rzp_live_check', RAZORPAY_KEY_SECRET: 'check-key-secret', RAZORPAY_WEBHOOK_SECRET: 'check-webhook-secret', ADMIN_EMAILS: 'boss@framity.test,boss@gmail.com',
};
Object.assign(process.env, mine);
await import('./load-env.js');
Object.assign(process.env, mine);
const { default: jwt } = await import('jsonwebtoken');
const { config } = await import('../src/config.js');
const { prisma } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { addCycle, clearPlanCache, currentUsage } = await import('../src/lib/plans.js');
const { sameMailbox } = await import('../src/lib/accounts.js');
const { issueToken, verifyToken } = await import('../src/lib/mcp/tokens.js');

const { tables, table } = memoryDb({});
for (const name of ['user', 'plan', 'setting', 'emailToken', 'freeGrant', 'mcpToken', 'payment', 'invoice', 'project', 'job', 'studioMedia', 'studioProject', 'storageFile', 'brandAsset', 'usageEvent', 'folder', 'aiRequest', 'aiEdit', 'aiProfile']) {
  Object.defineProperty(prisma, name, { value: table(name) });
}
// what the schema fills in by itself
const create = prisma.payment.create;
prisma.payment.create = (q) => create({ data: { status: 'created', kind: 'plan', updatedAt: new Date(), ...q.data } });
let transactionsDown = false;
Object.defineProperty(prisma, '$transaction', { value: async (work) => { if (transactionsDown) throw new Error('down'); return work(prisma); } });
let numbers = 0;
Object.defineProperty(prisma, '$runCommandRaw', { value: async () => ({ value: { seq: ++numbers } }) });
const plan = (code, price, credits, extra) => tables.plan.push({ id: code, code, name: code, priceMonthly: price, priceYearly: price * 10, creditsPerMonth: credits, storageMb: 1000, isActive: true, sortOrder: price, trialDays: 0, maxResolution: '1080p', ...extra });
plan('free', 0, 50);
plan('mini', 99, 300);
plan('pro', 399, 2000);
clearPlanCache();

// ---- the services outside ----
const mails = [], money = new Map(), refunds = [];
let person = null, mailDown = false, refundDown = false, hook = null;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, init);
  if (u === 'https://api.resend.com/emails') {
    if (mailDown) return json({ message: 'down' }, 422);
    mails.push(JSON.parse(init.body));
    return json({ id: 'm' });
  }
  if (u === 'https://oauth2.googleapis.com/token') {
    const b = new URLSearchParams(String(init.body));
    if (b.get('code') !== 'good' || crypto.createHash('sha256').update(b.get('code_verifier')).digest('base64url') !== person.challenge) return json({ error: 'invalid_grant' }, 400);
    return json({ id_token: jwt.sign({ iss: 'https://accounts.google.com', aud: config.google.clientId, nonce: person.nonce, email_verified: true, name: 'G Person', ...person.claims }, 'x', { expiresIn: '1h' }) });
  }
  const pay = /razorpay\.com\/v1\/(orders|payments)(?:\/([^/]+))?(?:\/(\w+))?$/.exec(u);
  if (pay?.[1] === 'orders') return json({ id: `order_${crypto.randomBytes(6).toString('hex')}` });
  if (pay) {
    await hook?.(pay[3] || 'fetch');
    const p = money.get(pay[2]);
    if (pay[3] === 'refund') {
      if (refundDown) return json({ error: { description: 'no balance' } }, 400);
      refunds.push(pay[2]);
      p.amount_refunded = p.amount;
      return json({ id: 'rfnd_1' });
    }
    return json(p);
  }
  throw new Error(`unexpected request to ${u}`);
};

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}/api`;
let ip = 0;
/** One browser: its own cookies and its own address on the internet. */
const browser = () => {
  const jar = new Map(), from = `10.0.${++ip >> 8}.${ip & 255}`;
  const go = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': from, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(c);
      if (v) jar.set(k, v); else jar.delete(k);
    }
    return { status: res.status, to: res.headers.get('location'), ...(await res.json().catch(() => ({}))) };
  };
  return { jar, go, get: (p) => go('GET', p), post: (p, b = {}) => go('POST', p, b) };
};
const row = (email) => tables.user.find((u) => u.email === email);
const soon = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const tokenTo = async (email) => { await soon(); return /#token=([\w-]+)/.exec(mails.findLast((m) => m.to[0] === email)?.text || '')?.[1]; };
const signUp = async (email, password = 'secret123') => { const b = browser(); return { b, ...(await b.post('/auth/register', { name: 'Test', email, password })) }; };
/** A confirmed account, signed in. */
const member = async (email, fields = {}) => {
  const { b } = await signUp(email);
  await b.post('/auth/verify', { token: await tokenTo(email) });
  Object.assign(row(email), fields);
  return b;
};
const google = async (b, claims, path = '/auth/google', change = (u) => u) => {
  const start = await b.get(path);
  const q = new URL(start.to).searchParams;
  person = { nonce: q.get('nonce'), challenge: q.get('code_challenge'), claims };
  return b.get(change(`/auth/google/callback?code=good&state=${q.get('state')}`));
};

let failed = 0, good = 0;
const check = async (name, fn) => {
  try {
    await fn();
    good++;
    console.log(`ok    ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}\n      ${String(err.stack).split('\n').slice(0, 4).join('\n      ')}`);
  }
};
const quiet = console.error;
if (!process.argv.includes('--errors')) console.error = () => {};

// ---- email ----
await check('a new account has to confirm its address first', async () => {
  const { b, status, user } = await signUp('ann@example.com');
  assert.equal(status, 201);
  assert.equal(user.needsVerify, true);
  for (const path of ['/projects', '/billing', '/studio/projects', '/storage', '/ai']) assert.equal((await b.get(path)).code, 'EMAIL_UNVERIFIED', path);
  assert.equal((await b.post('/billing/checkout', { planCode: 'mini', cycle: 'monthly' })).code, 'EMAIL_UNVERIFIED');
  assert.equal((await b.post('/account/mcp/tokens', { name: 'x' })).code, 'EMAIL_UNVERIFIED');
  assert.equal((await b.get('/auth/me')).user.needsVerify, true);
  const token = await tokenTo('ann@example.com');
  assert.ok(token);
  assert.ok(!tables.emailToken.some((t) => JSON.stringify(t).includes(token)), 'only the hash is kept');
  assert.equal((await browser().post('/auth/verify', { token })).signedIn, false, 'the link signs nobody in');
  assert.equal((await b.get('/auth/me')).user.needsVerify, false);
  assert.equal((await b.get('/billing')).status, 200);
  assert.equal((await b.post('/auth/verify', { token })).code, 'LINK_EXPIRED', 'works once');
});
await check('send again: not twice in a minute, and an old link has an end', async () => {
  const { b } = await signUp('again@example.com');
  assert.equal((await b.post('/auth/verify/send')).status, 429);
  const token = await tokenTo('again@example.com');
  tables.emailToken.find((t) => t.email === 'again@example.com').expiresAt = new Date(Date.now() - 1);
  assert.equal((await b.post('/auth/verify', { token })).code, 'LINK_EXPIRED');
});
await check('the address of an admin alone makes nobody an admin', async () => {
  const { b, user } = await signUp('boss@framity.test');
  assert.equal(user.role, 'user');
  assert.equal((await b.post('/auth/login', { email: 'boss@framity.test', password: 'secret123' })).user.role, 'user');
  assert.notEqual((await b.get('/admin/users')).status, 200);
  await b.post('/auth/verify', { token: await tokenTo('boss@framity.test') });
  assert.equal(row('boss@framity.test').role, 'admin');
});
await check('without a mail service nobody has to confirm, and nobody becomes admin', async () => {
  const key = config.mail.key;
  config.mail.key = '';
  tables.user.splice(tables.user.indexOf(row('boss@framity.test')), 1);
  const { b, user } = await signUp('boss@framity.test');
  config.mail.key = key;
  assert.equal(user.needsVerify, false);
  assert.equal(user.role, 'user');
  assert.equal((await b.get('/projects')).status, 200);
});
await check('accounts from before are not asked', async () => {
  tables.user.push({ id: 'old', email: 'old@example.com', name: 'Old', role: 'user', plan: 'free', status: 'active', passwordHash: row('ann@example.com').passwordHash, creditsUsed: 0 });
  const b = browser();
  assert.equal((await b.post('/auth/login', { email: 'old@example.com', password: 'secret123' })).user.needsVerify, false);
  assert.equal((await b.get('/projects')).status, 200);
});
await check('forgot password: same answer for everybody, works once, others are out', async () => {
  const b = await member('forgot@example.com');
  await issueToken({ userId: row('forgot@example.com').id, name: 'x' });
  const count = mails.length;
  assert.deepEqual(await browser().post('/auth/forgot', { email: 'nobody@example.com' }), await browser().post('/auth/forgot', { email: 'forgot@example.com' }));
  const token = await tokenTo('forgot@example.com');
  assert.equal(mails.length, count + 1);
  const other = browser();
  assert.equal((await other.post('/auth/verify', { token })).code, 'LINK_EXPIRED', 'another kind of link');
  assert.equal((await other.post('/auth/reset', { token, password: 'short' })).status, 400);
  assert.equal((await other.post('/auth/reset', { token, password: 'newsecret1' })).status, 200);
  assert.equal((await other.get('/auth/me')).user.email, 'forgot@example.com');
  assert.equal((await b.get('/auth/me')).user, null, 'the old device is signed out');
  assert.equal(tables.mcpToken.filter((t) => t.userId === row('forgot@example.com').id).length, 0);
  assert.equal((await browser().post('/auth/login', { email: 'forgot@example.com', password: 'secret123' })).status, 401);
  assert.equal((await other.post('/auth/reset', { token, password: 'newsecret2' })).code, 'LINK_EXPIRED');
});
await check('a new password signs the other devices out', async () => {
  const b = await member('pass@example.com'), other = browser();
  await other.post('/auth/login', { email: 'pass@example.com', password: 'secret123' });
  assert.equal((await b.post('/account/password', { currentPassword: 'wrong', newPassword: 'newsecret1' })).status, 400);
  assert.equal((await b.post('/account/password', { currentPassword: 'secret123', newPassword: 'newsecret1' })).status, 200);
  assert.ok((await b.get('/auth/me')).user);
  assert.equal((await other.get('/auth/me')).user, null);
});
await check('a mail service that is down does not stop a sign-up', async () => {
  mailDown = true;
  assert.equal((await signUp('down@example.com')).status, 201);
  mailDown = false;
});

// ---- free credits ----
await check('one mailbox gets the free credits once', async () => {
  assert.equal(sameMailbox('A.b+shop@googlemail.com'), 'ab@gmail.com');
  assert.equal(sameMailbox('a.b+x@example.com'), 'a.b@example.com');
  const b = await member('free.one@gmail.com');
  assert.equal((await currentUsage(row('free.one@gmail.com').id)).remaining, 50);
  await member('freeone+2@gmail.com');
  assert.equal((await currentUsage(row('freeone+2@gmail.com').id)).remaining, 0);
  assert.equal((await b.go('DELETE', '/account', { password: 'secret123', confirm: 'DELETE' })).status, 200);
  await member('free.one@gmail.com');
  assert.equal((await currentUsage(row('free.one@gmail.com').id)).remaining, 0, 'not again after deleting the account');
});
await check('throw-away mailboxes are refused', async () => {
  assert.equal((await signUp('x@mailinator.com')).status, 400);
  assert.equal((await signUp('x@sub.yopmail.com')).status, 400);
});

// ---- Google ----
await check('sign up and log in with Google', async () => {
  const b = browser();
  const r = await google(b, { sub: 'g1', email: 'Gina@gmail.com' }, '/auth/google?next=/projects');
  assert.equal(r.to, 'http://localhost:3000/projects');
  const u = row('gina@gmail.com');
  assert.ok(u.emailVerifiedAt && u.googleId === 'g1' && !u.passwordHash);
  assert.equal((await b.get('/billing')).status, 200);
  assert.equal((await google(browser(), { sub: 'g1', email: 'gina@gmail.com' })).to, 'http://localhost:3000/dashboard');
  assert.equal(tables.user.filter((x) => x.googleId === 'g1').length, 1);
  assert.equal((await browser().post('/auth/login', { email: 'gina@gmail.com', password: 'not-a-real-password' })).status, 401, 'no password, no password login');
});
await check('Google: answers that do not belong to this browser are refused', async () => {
  const a = browser(), c = { sub: 'g2', email: 'x2@gmail.com' };
  assert.match((await google(a, c, '/auth/google', (u) => `${u}x`)).to, /google=expired/);
  await a.get('/auth/google');
  const q = '/auth/google/callback?code=good&state=abc';
  assert.match((await browser().get(q)).to, /google=expired/);
  assert.match((await google(browser(), { ...c, aud: 'other' })).to, /google=google/);
  assert.match((await google(browser(), { ...c, nonce: 'other' })).to, /google=google/);
  assert.match((await google(browser(), { ...c, email_verified: false })).to, /google=unverified/);
  assert.match((await google(browser(), c, '/auth/google', (u) => u.replace('code=good', 'error=access_denied'))).to, /google=cancelled/);
  assert.equal(row('x2@gmail.com'), undefined);
});
await check('Google: only pages of ours to go on to', async () => {
  for (const [i, next] of ['//evil.com', 'https://evil.com', '/\\evil.com', '/%09/evil.com'].entries()) {
    const to = (await google(browser(), { sub: `n${i}`, email: `n${i}@gmail.com` }, `/auth/google?next=${encodeURIComponent(next)}`)).to;
    assert.ok(new URL(to).origin === 'http://localhost:3000', to);
  }
});
await check('an account prepared by somebody else for my address is mine alone afterwards', async () => {
  const { b: thief } = await signUp('victim@gmail.com', 'thief1234');
  await google(browser(), { sub: 'g3', email: 'victim@gmail.com' });
  assert.equal((await thief.get('/auth/me')).user, null);
  assert.equal((await browser().post('/auth/login', { email: 'victim@gmail.com', password: 'thief1234' })).status, 401);
});
await check('a confirmed account keeps its password when Google joins', async () => {
  const b = await member('both@gmail.com');
  assert.equal((await google(browser(), { sub: 'g4', email: 'both@gmail.com' })).to, 'http://localhost:3000/dashboard');
  assert.ok((await b.get('/auth/me')).user);
  assert.equal((await browser().post('/auth/login', { email: 'both@gmail.com', password: 'secret123' })).status, 200);
});
await check('Google on an address Google does not run: no way into an account, and no admin', async () => {
  await member('work@example.com');
  assert.match((await google(browser(), { sub: 'g5', email: 'work@example.com' })).to, /google=password/);
  assert.equal(row('work@example.com').googleId, undefined);
  tables.user.splice(tables.user.indexOf(row('boss@framity.test')), 1);
  await google(browser(), { sub: 'g6', email: 'boss@framity.test' });
  assert.equal(row('boss@framity.test').role, 'user');
  assert.equal(row('boss@framity.test').mustVerify, true);
  await google(browser(), { sub: 'g7', email: 'boss@gmail.com' });
  assert.equal(row('boss@gmail.com').role, 'admin');
});
await check('connect and disconnect Google on the account page', async () => {
  const b = await member('link@example.com');
  assert.match((await google(b, { sub: 'g8', email: 'other@example.com' }, '/auth/google?link=1')).to, /account\?google=connected/);
  assert.deepEqual((await b.get('/account')).signIn, { password: true, google: true });
  const c = await member('link2@example.com');
  assert.match((await google(c, { sub: 'g8', email: 'other@example.com' }, '/auth/google?link=1')).to, /account\?google=taken/);
  assert.equal((await b.post('/auth/google/disconnect')).status, 200);
  assert.equal((await b.get('/account')).signIn.google, false);
  assert.match((await browser().get('/auth/google?link=1')).to, /\/login/);
});
await check('Google only: password and delete need a fresh login', async () => {
  const b = browser();
  await google(b, { sub: 'g9', email: 'only@gmail.com' });
  assert.equal((await b.post('/auth/google/disconnect')).status, 400);
  const fresh = b.jar.get('capflow_session');
  b.jar.set('capflow_session', jwt.sign({ sub: row('only@gmail.com').id, v: 0, iat: Math.floor(Date.now() / 1000) - 3600 }, config.sessionSecret, { expiresIn: '7d' }));
  assert.equal((await b.post('/account/password', { newPassword: 'newsecret1' })).code, 'LOGIN_AGAIN');
  assert.equal((await b.go('DELETE', '/account', { confirm: 'DELETE' })).code, 'LOGIN_AGAIN');
  b.jar.set('capflow_session', fresh);
  assert.equal((await b.post('/account/password', { newPassword: 'newsecret1' })).status, 200);
  assert.equal((await browser().post('/auth/login', { email: 'only@gmail.com', password: 'newsecret1' })).status, 200);
});
await check('suspended accounts stay out', async () => {
  row('gina@gmail.com').status = 'suspended';
  assert.match((await google(browser(), { sub: 'g1', email: 'gina@gmail.com' })).to, /google=suspended/);
  const n = mails.length;
  await browser().post('/auth/forgot', { email: 'gina@gmail.com' });
  await soon();
  assert.equal(mails.length, n);
});
await check('a token made for something else is not a login', async () => {
  const b = browser(), id = row('ann@example.com').id;
  for (const audience of ['upload', 'mcp-upload', 'brand-asset']) {
    b.jar.set('capflow_session', jwt.sign({ sub: id }, config.sessionSecret, { audience, expiresIn: '1h' }));
    assert.equal((await b.get('/auth/me')).user, null, audience);
  }
});

// ---- plans and payments ----
const DAY = 86400000, inDays = (n) => new Date(Date.now() + n * DAY), near = (a, b) => assert.ok(Math.abs(new Date(a) - new Date(b)) < 2 * 3600000, `${a} is not ${b}`);
await prisma.setting.create({ data: { key: 'billing', id: 'billing', value: JSON.stringify({ legalName: 'Check', address: 'Street 1', state: '27', gstRegistered: false, invoicePrefix: 'T' }) } });
const order = async (b, body, path = '/billing/checkout') => {
  const r = await b.post(path, body);
  assert.equal(r.status, 201, JSON.stringify(r));
  const id = `pay_${crypto.randomBytes(6).toString('hex')}`;
  money.set(id, { id, order_id: r.checkout.orderId, amount: r.checkout.amount, currency: 'INR', status: 'captured', amount_refunded: 0, created_at: Math.floor(Date.now() / 1000) });
  return { orderId: r.checkout.orderId, paymentId: id, signature: crypto.createHmac('sha256', config.razorpay.keySecret).update(`${r.checkout.orderId}|${id}`).digest('hex') };
};
const verify = (b, o) => b.post('/billing/verify', o);
const event = async (name, o, more = {}, secret = config.razorpay.webhookSecret) => {
  const body = JSON.stringify({ event: name, payload: { payment: { entity: { ...money.get(o.paymentId) } }, ...more } });
  const res = await fetch(`${base}/webhooks/razorpay`, { method: 'POST', body, headers: { 'x-razorpay-signature': crypto.createHmac('sha256', secret).update(body).digest('hex') } });
  return res.status;
};
const paid = (o) => tables.payment.find((p) => p.orderId === o.orderId);
const mini = { planCode: 'mini', cycle: 'monthly' };

await check('a plan is paid once, however often the news comes', async () => {
  const b = await member('buyer@example.com'), o = await order(b, mini);
  assert.equal((await verify(b, { ...o, signature: 'a'.repeat(64) })).status, 400);
  assert.equal((await verify(await member('thief@example.com'), o)).status, 404);
  assert.equal(await event('payment.captured', o, {}, 'wrong'), 400);
  const all = await Promise.all([verify(b, o), event('payment.captured', o), event('order.paid', o)]);
  assert.deepEqual([all[0].status, all[1], all[2]], [200, 200, 200]);
  assert.equal(tables.invoice.filter((i) => i.paymentRef === o.paymentId).length, 1);
  assert.equal(row('buyer@example.com').plan, 'mini');
  near(row('buyer@example.com').planExpiresAt, addCycle(new Date(), 'monthly'));
});
await check('two renewals ordered at the same time add up', async () => {
  const b = await member('renew@example.com', { plan: 'mini', planExpiresAt: inDays(5) });
  const one = await order(b, mini), two = await order(b, mini);
  await verify(b, one);
  await verify(b, two);
  near(row('renew@example.com').planExpiresAt, addCycle(addCycle(inDays(5), 'monthly'), 'monthly'));
});
await check('a second plan while another is active: the money goes back', async () => {
  const b = await member('two@example.com'), one = await order(b, { planCode: 'pro', cycle: 'monthly' }), two = await order(b, mini);
  await verify(b, one);
  const r = await verify(b, two);
  assert.equal(r.code, 'RETURNED');
  assert.deepEqual(refunds.splice(0), [two.paymentId]);
  assert.equal(await event('payment.captured', two), 200, 'Razorpay does not have to try again');
  assert.equal(refunds.length, 0);
  assert.equal(row('two@example.com').plan, 'pro');
  assert.equal((await b.post('/billing/checkout', mini)).status, 400);
});
await check('an order paid weeks later, at the old price: the money goes back', async () => {
  const b = await member('late@example.com'), o = await order(b, mini);
  paid(o).createdAt = inDays(-30);
  refundDown = true;
  assert.equal((await verify(b, o)).status, 502);
  assert.equal(paid(o).status, 'failed', 'an admin sees it');
  refundDown = false;
  assert.equal((await verify(b, o)).code, 'RETURNED');
  assert.equal(row('late@example.com').plan, 'free');
  refunds.length = 0;
});
await check('a wrong amount or an unfinished payment gives nothing', async () => {
  const b = await member('cheap@example.com'), o = await order(b, mini);
  money.get(o.paymentId).amount = 100;
  assert.equal((await verify(b, o)).status, 502);
  const p = await order(b, mini);
  money.get(p.paymentId).status = 'failed';
  assert.equal((await verify(b, p)).status, 502);
  assert.equal(row('cheap@example.com').plan, 'free');
});
await check('credits are added once, also when the server went down in between', async () => {
  const b = await member('pack@example.com', { plan: 'mini', planExpiresAt: inDays(20) });
  const { creditPacks } = await b.get('/billing');
  assert.equal(creditPacks.canBuy, true);
  const pack = creditPacks.packs[0], o = await order(b, { packCode: pack.code }, '/billing/checkout-credits');
  const p = paid(o);
  // it dies after the invoice: the credits and "paid" come together or not at all
  transactionsDown = true;
  assert.equal((await verify(b, o)).status, 502);
  transactionsDown = false;
  Object.assign(p, { status: 'fulfilling', updatedAt: new Date(Date.now() - 10 * 60000) }); // and never got to say so
  assert.equal(await event('payment.captured', o), 200);
  assert.equal(await event('payment.captured', o), 200);
  assert.equal(row('pack@example.com').topupCredits, pack.credits);
  assert.equal(tables.invoice.filter((i) => i.paymentRef === o.paymentId).length, 1);
});
await check('a refund or a lost dispute takes back what was paid for', async () => {
  const b = await member('back@example.com'), one = await order(b, mini), two = await order(b, mini);
  await verify(b, one);
  await verify(b, two);
  const refund = (o) => { money.get(o.paymentId).amount_refunded = money.get(o.paymentId).amount; return event('refund.processed', o); };
  money.get(two.paymentId).amount_refunded = 100;
  assert.equal(await event('refund.processed', two), 200);
  assert.equal(paid(two).status, 'paid', 'a part of the money: nothing changes');
  assert.equal(await refund(two), 200);
  assert.equal(await refund(two), 200);
  assert.equal(row('back@example.com').plan, 'mini', 'the other month stays');
  near(row('back@example.com').planExpiresAt, addCycle(new Date(), 'monthly'));
  assert.equal(await event('payment.dispute.lost', one, { dispute: { entity: { amount: money.get(one.paymentId).amount } } }), 200);
  assert.equal(row('back@example.com').plan, 'free');
  assert.equal((await currentUsage(row('back@example.com').id)).remaining, 0);
  assert.equal(tables.invoice.find((i) => i.paymentRef === one.paymentId).status, 'refunded');
  assert.equal((await verify(b, one)).status, 409, 'the same payment does not give it again');
  assert.equal(row('back@example.com').plan, 'free');

  const c = await member('back2@example.com', { plan: 'mini', planExpiresAt: inDays(20) }), pack = (await c.get('/billing')).creditPacks.packs[0], p = await order(c, { packCode: pack.code }, '/billing/checkout-credits');
  await verify(c, p);
  row('back2@example.com').topupCredits -= 10; // spent
  await refund(p);
  assert.equal(row('back2@example.com').topupCredits, 0);
});
await check('a refund in Admin: the admin decides about the plan, Razorpay\'s message changes nothing', async () => {
  const admin = await member('root@example.com', { role: 'admin' }), b = await member('kept@example.com'), o = await order(b, mini);
  await verify(b, o);
  const invoice = tables.invoice.find((i) => i.paymentRef === o.paymentId);
  assert.equal((await admin.go('PATCH', `/admin/invoices/${invoice.id}`, { status: 'refunded', revokePlan: false })).status, 200);
  assert.equal(await event('refund.processed', o), 200);
  assert.equal(row('kept@example.com').plan, 'mini');
  assert.equal(paid(o).status, 'refunded');
});
await check('a plan that has ended is over everywhere, and bought credits stay usable', async () => {
  const b = await member('ended@example.com', { plan: 'pro', planExpiresAt: inDays(-1), creditsUsed: 1500, topupCredits: 100, usageResetAt: new Date() });
  const { token } = await issueToken({ userId: row('ended@example.com').id, name: 'x' });
  const usage = await currentUsage(row('ended@example.com').id);
  assert.equal(usage.plan.code, 'free');
  assert.equal(usage.remaining, 100);
  Object.assign(row('ended@example.com'), { plan: 'pro', planExpiresAt: inDays(-1) });
  assert.equal((await verifyToken(token)).user.plan, 'free');
  assert.equal((await b.get('/auth/me')).user.plan, 'free');
});
await check('test cards are for admins on the live site', async () => {
  const b = await member('test@example.com'), was = config.razorpay.keyId;
  Object.assign(config, { isProd: true, secureCookies: true });
  config.razorpay.keyId = 'rzp_test_x';
  assert.equal((await b.post('/billing/checkout', mini)).status, 503);
  assert.equal((await b.get('/billing')).payments.enabled, false);
  row('test@example.com').role = 'admin';
  assert.equal((await b.post('/billing/checkout', mini)).status, 201);
  Object.assign(config, { isProd: false, secureCookies: false });
  config.razorpay.keyId = was;
});
await check('a month from the 31st', () => {
  assert.equal(addCycle(new Date(2027, 0, 31, 10), 'monthly').toDateString(), new Date(2027, 1, 28).toDateString());
  assert.equal(addCycle(new Date(2028, 1, 29), 'yearly').toDateString(), new Date(2029, 1, 28).toDateString());
  assert.equal(addCycle(new Date(2027, 2, 15), 'monthly').toDateString(), new Date(2027, 3, 15).toDateString());
});

console.error = quiet;
console.log(failed ? `\n${failed} failed, ${good} ok` : `\nAll ${good} good`);
process.exit(failed ? 1 : 0);
