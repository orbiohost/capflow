import path from 'path';
import { fileURLToPath } from 'url';

// server/api/src -> server/
const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_DIR = path.resolve(here, '../..');

// Local dev reads server/.env. In Docker the variables come from compose instead.
try {
  process.loadEnvFile(path.join(SERVER_DIR, '.env'));
} catch {
  // no .env file, that's fine
}

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function int(name, fallback) {
  const value = parseInt(env[name] ?? '', 10);
  return Number.isFinite(value) ? value : fallback;
}

function secret(name) {
  const value = env[name] || '';
  const weak = value.length < 32 || ['change-me', 'changeme', 'secret'].includes(value);
  if (weak) {
    console.error(`${name} is missing or too short. Generate one with: openssl rand -base64 32`);
    process.exit(1);
  }
  return value;
}

function required(name) {
  if (!env[name]) {
    console.error(`${name} is not set (see server/.env.example)`);
    process.exit(1);
  }
  return env[name];
}

required('DATABASE_URL');

const appUrl = new URL(env.APP_URL || 'http://localhost:3000');

export const config = {
  isProd,
  port: int('PORT', 4000),
  appOrigin: appUrl.origin,
  // the site's own addresses: APP_URL, plus earlier ones that still work after a domain change
  siteOrigins: new Set([
    appUrl.origin,
    ...(env.OLD_APP_URLS || '').split(',').map((u) => u.trim()).filter(Boolean).map((u) => new URL(u).origin),
  ]),
  secureCookies: appUrl.protocol === 'https:',
  sessionSecret: secret('SESSION_SECRET'),
  sessionDays: int('SESSION_DAYS', 7),
  // how many reverse proxies sit in front of us (nginx = 1, nginx + next rewrite = 2)
  trustProxy: int('TRUST_PROXY', 1),

  s3: {
    bucket: required('S3_BUCKET'),
    region: required('AWS_REGION'),
    endpoint: env.S3_ENDPOINT || undefined,
  },
  // the service that opens projects for AI assistants while the editor is closed (server/renderer);
  // empty = assistants need the editor open for pictures, scripts and previews
  rendererUrl: (env.RENDERER_URL || '').replace(/\/+$/, ''),
  rendererMaxMb: int('RENDERER_MAX_MB', 1500),
  fontsDir: path.join(SERVER_DIR, 'assets', 'fonts'),

  // optional server-wide ceiling on top of the plans' limits; 0 = none (plans decide)
  maxUploadMb: int('MAX_UPLOAD_SIZE_MB', 0),
  autoDeleteHours: int('AUTO_DELETE_HOURS', 48),
  // Online payments. Test keys start with rzp_test_, live keys with rzp_live_.
  razorpay: {
    keyId: env.RAZORPAY_KEY_ID || '',
    keySecret: env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '',
  },

  // Emails to users (verification, forgotten passwords) through Resend. Both or neither.
  mail: { key: env.RESEND_API_KEY || '', from: env.MAIL_FROM || '' },
  // "Continue with Google"
  google: { clientId: env.GOOGLE_CLIENT_ID || '', clientSecret: env.GOOGLE_CLIENT_SECRET || '' },

  // these accounts get the admin role once their address is proven (email link or Google)
  adminEmails: (env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
};
