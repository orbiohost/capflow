// Search-engine basics shared by every public page: the site's address, the default share image,
// the page metadata helper and the schema.org (JSON-LD) blocks Google reads for rich results.
// The address comes from APP_URL (a build arg in client/Dockerfile, set by the deploy); a local
// or missing value falls back to the production domain so links in the sitemap are never localhost.
import { DEFAULT_PLANS } from '@framity/shared';

const envUrl = (process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_URL || '').replace(/\/+$/, '');
export const SITE_URL = /^https:\/\//.test(envUrl) ? envUrl : 'https://framity.com';
export const SITE_NAME = 'Framity';

// The year searchers type ("best caption app 2027"). Bump it each January.
export const SEO_YEAR = 2027;

// Search results show about 60 characters of a title and 155 of a description
export const SITE_TITLE = 'Framity: AI Video Editor with Captions, Voice & Motion';
export const SITE_DESCRIPTION =
  'Edit Reels, Shorts and videos in your browser. AI captions in Hindi, Hinglish and English, AI voices, motion graphics and effects. Start free.';

export const SITE_KEYWORDS = [
  // global
  'AI video editor',
  'online video editor',
  'video editor for Reels',
  'text to speech for videos',
  'online motion graphics',
  'After Effects alternative online',
  'video transitions',
  'AI caption generator',
  'auto subtitle generator',
  'best caption app 2027',
  'best AI caption app',
  'animated captions',
  'word by word captions',
  'karaoke captions',
  'captions for Reels',
  'YouTube Shorts captions',
  'TikTok captions',
  'auto captions for video',
  'subtitle generator online',
  'SRT generator',
  'transparent captions for Premiere Pro',
  'lyric video maker',
  'podcast clip captions',
  // India
  'Hindi AI voice',
  'Hindi caption generator',
  'Hindi subtitle generator',
  'Hinglish captions',
  'Hindi to English subtitles',
  'caption app India',
  'Reels caption app India',
  'Devanagari captions',
  'Tamil Telugu Marathi Bengali subtitles',
];

/**
 * Metadata for a public page: title, description, its canonical URL and matching share cards.
 * `path` is the page's own path ('/pricing'); every page sets one so it never inherits another's.
 */
export function pageMeta({ title, description, path = '/', keywords, type = 'website', image }) {
  // a page's own openGraph replaces the parent's, file-based image included, so always name one
  const images = [image || { url: '/opengraph-image', width: 1200, height: 630, alt: `${SITE_NAME}: AI video editor with captions, voice and motion graphics` }];
  return {
    title,
    description,
    ...(keywords ? { keywords } : {}),
    alternates: { canonical: path },
    openGraph: { type, url: path, siteName: SITE_NAME, title, description, locale: 'en_IN', images },
    twitter: { card: 'summary_large_image', title, description, images },
  };
}

export const abs = (path = '/') => `${SITE_URL}${path === '/' ? '' : path}`;

// ---- schema.org blocks ----

export const organizationLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': `${SITE_URL}/#org`,
  name: 'Orbio',
  url: SITE_URL,
  logo: abs('/icons/icon-512.png'),
  brand: { '@type': 'Brand', name: SITE_NAME },
});

export const websiteLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${SITE_URL}/#website`,
  url: SITE_URL,
  name: SITE_NAME,
  description: SITE_DESCRIPTION,
  inLanguage: 'en',
  publisher: { '@id': `${SITE_URL}/#org` },
});

/** n: the counts of features/landing/numbers.js */
export function softwareLd(n) {
  const prices = DEFAULT_PLANS.filter((p) => p.isActive !== false).map((p) => Number(p.priceMonthly) || 0);
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    '@id': `${SITE_URL}/#app`,
    name: SITE_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    applicationCategory: 'MultimediaApplication',
    applicationSubCategory: 'Video editor',
    operatingSystem: 'Web, Android, iOS, Windows, macOS, Linux',
    image: abs('/opengraph-image'),
    screenshot: abs('/landing/studio.webp'),
    inLanguage: ['en', 'hi'],
    availableLanguage: ['English', 'Hindi', 'Hinglish', 'Bengali', 'Marathi', 'Tamil', 'Telugu', 'Gujarati', 'Kannada', 'Malayalam', 'Punjabi', 'Urdu'],
    featureList: [
      'Video editor with a timeline, layers and keyframes',
      'AI word-by-word captions',
      `${n.templates} animated caption templates`,
      'Hindi (Devanagari), Hinglish and English transcription',
      'One-click translation with timing kept',
      'Transparent WebM and green-screen export',
      'SRT, WebVTT, ASS, LRC, SBV, TTML, TXT, CSV and JSON export',
      `Text to speech with ${n.voices} AI voices`,
      `${n.sounds} sound effects and music`,
      `${n.motion} motion graphics, maps and charts`,
      `${n.transitions} transitions and ${n.effects} effects`,
      'Editing with AI assistants such as Claude and ChatGPT',
      'Background removal and media converter',
    ],
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: 'INR',
      lowPrice: Math.min(...prices),
      highPrice: Math.max(...prices),
      offerCount: prices.length,
    },
    publisher: { '@id': `${SITE_URL}/#org` },
  };
}

export const faqLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
});

/** crumbs: [['Guides', '/guides'], ['Caption your first video', '/guides/...']]; Home is added first. */
export const breadcrumbLd = (crumbs) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [['Home', '/'], ...crumbs].map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(path) })),
});

export const articleLd = ({ title, description, path }) => ({
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: title,
  description,
  url: abs(path),
  mainEntityOfPage: abs(path),
  image: abs('/opengraph-image'),
  author: { '@id': `${SITE_URL}/#org` },
  publisher: { '@id': `${SITE_URL}/#org` },
  inLanguage: 'en',
});
