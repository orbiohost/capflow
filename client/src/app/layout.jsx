import './globals.css';
import { Providers } from '@/components/Providers';
import { Navbar } from '@/components/Navbar';
import { PWA_BOOT_SCRIPT } from '@/features/install/bootScript';
import { NativeBridge } from '@/features/platform/NativeBridge';
import { JsonLd } from '@/components/JsonLd';
import { organizationLd, SEO_YEAR, SITE_DESCRIPTION, SITE_KEYWORDS, SITE_NAME, SITE_URL, websiteLd } from '@/lib/seo';

// Defaults for every page. Public pages override title, description and canonical with pageMeta()
// (lib/seo.js); there is deliberately no canonical here, or every page would point at the home page.
export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: `Framity: Best AI Caption Generator App ${SEO_YEAR} for Reels, Shorts & TikTok`,
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  applicationName: SITE_NAME,
  creator: 'Orbio',
  publisher: 'Orbio',
  category: 'video editing',
  openGraph: { type: 'website', siteName: SITE_NAME, locale: 'en_IN', title: `${SITE_NAME}: AI Caption Generator`, description: SITE_DESCRIPTION },
  twitter: { card: 'summary_large_image', title: `${SITE_NAME}: AI Caption Generator`, description: SITE_DESCRIPTION },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 } },
  // Search Console / Bing Webmaster ownership: set these env vars at build time once you have the codes
  verification: {
    ...(process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : {}),
    ...(process.env.BING_SITE_VERIFICATION ? { other: { 'msvalidate.01': process.env.BING_SITE_VERIFICATION } } : {}),
  },
  // the installable app: app/manifest.js, public/sw.js, features/install
  icons: { apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Framity', statusBarStyle: 'black' },
  formatDetection: { telephone: false },
};

export const viewport = {
  themeColor: '#0b0908',
  colorScheme: 'dark',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PWA_BOOT_SCRIPT }} />
        <JsonLd data={[organizationLd(), websiteLd()]} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Alex+Brush&family=Alfa+Slab+One&family=Allura&family=Anton&family=Archivo+Black&family=Bangers&family=Bebas+Neue&family=Dancing+Script:wght@700&family=DM+Serif+Display:ital@0;1&family=Fredoka:wght@600;700&family=Great+Vibes&family=Hind:wght@400;600;700&family=Khand:wght@400;500;600;700&family=Anek+Devanagari:wght@800&family=Inter:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600&family=Inter+Tight:ital,wght@0,700;0,800;0,900;1,700&family=Luckiest+Guy&family=Montserrat:ital,wght@0,400;0,600;0,700;0,800;0,900;1,700&family=Mukta:wght@400;600;700&family=Noto+Sans+Devanagari:wght@400;600;700&family=Nunito:wght@700;800;900&family=Oswald:wght@600;700&family=Outfit:wght@600;700;800;900&family=Playfair+Display:ital,wght@0,700;1,700&family=Plus+Jakarta+Sans:wght@700;800&family=Poppins:ital,wght@0,400;0,600;0,700;0,800;0,900;1,700&display=swap"
        />
      </head>
      <body className="min-h-screen flex flex-col bg-ink text-slate-100 antialiased selection:bg-brand-pink/80 selection:text-white">
        <Providers>
          <NativeBridge />
          <Navbar />
          <main className="flex-1 flex flex-col">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
