import { SITE_URL } from '@/lib/seo';

// /robots.txt. Private app pages are not blocked here: they send "X-Robots-Tag: noindex"
// (next.config.mjs), which crawlers only see if they may fetch the page.
export default function robots() {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/admin', '/lab', '/connect'] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
