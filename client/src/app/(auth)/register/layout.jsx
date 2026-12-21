import { pageMeta } from '@/lib/seo';

// the page is a client component, so its search title lives here
export const metadata = pageMeta({
  title: 'Sign up free | Framity AI Caption Generator',
  description: 'Create a free Framity account: AI captions for Reels, Shorts and TikTok in Hindi, Hinglish and English. No credit card required.',
  path: '/register',
});

export default function RegisterLayout({ children }) {
  return children;
}
