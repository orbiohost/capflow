import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const clientDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(clientDir, '..');

// Build info shown under Settings → About. The versions live in client/package.json
// ("version" for the app, "editorVersion" for the Studio editor); the commit and date come from
// the CI/deploy (BUILD_SHA / BUILD_DATE build args) or, in a local checkout, from git.
const pkg = JSON.parse(fs.readFileSync(path.join(clientDir, 'package.json'), 'utf8'));
const gitSha = () => {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: repoRoot, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
};
const buildEnv = {
  NEXT_PUBLIC_APP_VERSION: pkg.version,
  NEXT_PUBLIC_EDITOR_VERSION: pkg.editorVersion || pkg.version,
  NEXT_PUBLIC_BUILD_SHA: (process.env.BUILD_SHA || gitSha() || 'dev').slice(0, 12),
  NEXT_PUBLIC_BUILD_DATE: process.env.BUILD_DATE || new Date().toISOString(),
};

// Where the API server lives. The browser only ever talks to this app; /api/* is forwarded
// server-side, so cookies stay first-party and there's no CORS to configure.
// In Docker nginx sends /api straight to the server and this rewrite is just a fallback.
const apiUrl = process.env.API_URL || 'http://localhost:4000';

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    // the AI Editor listens on /ai-editor, which is mostly reached without loading a new page: the
    // header of the first page counts, so the microphone is allowed on all of them
    value: 'camera=(), microphone=(self), geolocation=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com")',
  },
  // Razorpay opens popups for 3-D Secure and UPI and talks back to the opener
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
];

if (process.env.NODE_ENV === 'production' && (process.env.APP_URL || '').startsWith('https://')) {
  securityHeaders.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' });
}

const NOINDEX_PATHS = [
  '/admin/:path*', '/lab/:path*', '/connect/:path*', '/editor/:path*', '/studio/:path*',
  '/dashboard/:path*', '/projects/:path*', '/account/:path*', '/billing/:path*', '/brand/:path*',
  '/connectors/:path*', '/reel-templates/:path*', '/storage/:path*', '/tools/:path*', '/usage/:path*',
];

const nextConfig = {
  reactStrictMode: false,
  poweredByHeader: false,
  output: 'standalone',
  env: buildEnv,
  // @framity/shared is plain ES modules with no build step
  transpilePackages: ['@framity/shared'],
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },

  experimental: {
    // the /api rewrite waits while the API streams an upload to S3; the default 30s is too short
    proxyTimeout: 15 * 60 * 1000,
  },

  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${apiUrl}/api/:path*` },
      // OAuth discovery for the MCP connector (AI assistants): the documents live on the API server.
      // Clients ask at the root and with the resource's path appended (/api/mcp), so both are mapped.
      { source: '/.well-known/oauth-protected-resource', destination: `${apiUrl}/api/oauth/meta/protected-resource` },
      { source: '/.well-known/oauth-protected-resource/:path*', destination: `${apiUrl}/api/oauth/meta/protected-resource` },
      { source: '/.well-known/oauth-authorization-server', destination: `${apiUrl}/api/oauth/meta/authorization-server` },
      { source: '/.well-known/oauth-authorization-server/:path*', destination: `${apiUrl}/api/oauth/meta/authorization-server` },
      { source: '/.well-known/openid-configuration', destination: `${apiUrl}/api/oauth/meta/authorization-server` },
    ];
  },

  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // signed-in and internal pages: never in search results (public pages are listed in app/sitemap.js)
      ...NOINDEX_PATHS.map((source) => ({ source, headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] })),
      // the installable app's service worker (public/sw.js): always re-checked, scoped to the whole site
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      // the Studio records screen / webcam / microphone; the later rule wins for this header
      {
        source: '/studio/:path*',
        headers: [
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
