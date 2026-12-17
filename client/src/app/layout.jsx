import './globals.css';
import { Providers } from '@/components/Providers';
import { Navbar } from '@/components/Navbar';
import { PWA_BOOT_SCRIPT } from '@/features/install/bootScript';
import { NativeBridge } from '@/features/platform/NativeBridge';

export const metadata = {
  title: 'Framity - Free AI Caption Generator for Reels & Shorts',
  description:
    'Generate viral word-by-word animated captions for TikTok, YouTube Shorts, and Instagram Reels. Runs fully offline with the Framity Studio and Framity Nova speech engines.',
  keywords: ['AI captions', 'lyric video captions', 'reels subtitles', 'shorts captions', 'hindi caption generator', 'caption translator'],
  applicationName: 'Framity',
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
