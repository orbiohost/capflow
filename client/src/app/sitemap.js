import { TEMPLATE_CATEGORIES } from '@framity/shared';
import { GUIDES } from '@/features/guides/guides';
import { FEATURE_PAGES } from '@/features/landing/featurePages';
import { USE_CASES } from '@/features/seo/useCases';
import { aiEditorOn } from '@/lib/launch';
import { abs } from '@/lib/seo';

// /sitemap.xml: every public page. Submit it once in Google Search Console and Bing Webmaster Tools.
export default async function sitemap() {
  const now = new Date();
  const page = (path, priority, changeFrequency = 'weekly') => ({ url: abs(path), lastModified: now, changeFrequency, priority });
  return [
    page('/', 1, 'daily'),
    page('/caption-generator', 0.9),
    ...USE_CASES.map((u) => page(`/caption-generator/${u.slug}`, 0.9)),
    page('/features', 0.9),
    ...((await aiEditorOn()) ? [page('/features/ai-editor', 0.9)] : []),
    ...FEATURE_PAGES.map((f) => page(`/features/${f.slug}`, 0.9)),
    page('/templates', 0.8),
    ...TEMPLATE_CATEGORIES.map((c) => page(`/templates/${c.id}`, 0.7)),
    page('/pricing', 0.8),
    page('/faq', 0.6, 'monthly'),
    page('/guides', 0.6),
    ...GUIDES.map((g) => page(`/guides/${g.slug}`, 0.5, 'monthly')),
    page('/about', 0.4, 'monthly'),
    page('/register', 0.5, 'monthly'),
  ];
}
