import './fonts/inter.css';
import './globals.css';
import { Providers } from '@/components/Providers';
import { Navbar } from '@/components/Navbar';
import { PWA_BOOT_SCRIPT } from '@/features/install/bootScript';
import { NativeBridge } from '@/features/platform/NativeBridge';
import { JsonLd } from '@/components/JsonLd';
import { organizationLd, SITE_DESCRIPTION, SITE_KEYWORDS, SITE_NAME, SITE_TITLE, SITE_URL, websiteLd } from '@/lib/seo';

// Defaults for every page. Public pages override title, description and canonical with pageMeta()
// (lib/seo.js); there is deliberately no canonical here, or every page would point at the home page.
export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  applicationName: SITE_NAME,
  creator: 'Orbio',
  publisher: 'Orbio',
  category: 'video editing',
  openGraph: { type: 'website', siteName: SITE_NAME, locale: 'en_IN', title: SITE_TITLE, description: SITE_DESCRIPTION },
  twitter: { card: 'summary_large_image', title: SITE_TITLE, description: SITE_DESCRIPTION },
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
