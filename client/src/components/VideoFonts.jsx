// The fonts people use in their videos (titles, captions, motion graphics), by their own names, from Google Fonts.
// Only for the pages that edit or draw videos: put it in their layout. The page waits for the list, so a canvas never
// draws a title before its font is known. Public pages don't need it: caption previews have their own files
// (CaptionFontFaces) and the site's font is in app/layout.jsx.
const FAMILIES = [
  'Alex+Brush',
  'Alfa+Slab+One',
  'Allura',
  'Anton',
  'Archivo+Black',
  'Bangers',
  'Bebas+Neue',
  'Dancing+Script:wght@700',
  'DM+Serif+Display:ital@0;1',
  'Fredoka:wght@600;700',
  'Great+Vibes',
  'Hind:wght@400;600;700',
  'Khand:wght@400;500;600;700',
  'Anek+Devanagari:wght@800',
  'Inter:wght@400;500;600;700;800;900',
  'JetBrains+Mono:wght@400;500;600',
  'Inter+Tight:ital,wght@0,700;0,800;0,900;1,700',
  'Luckiest+Guy',
  'Montserrat:ital,wght@0,400;0,600;0,700;0,800;0,900;1,700',
  'Mukta:wght@400;600;700',
  'Noto+Sans+Devanagari:wght@400;600;700',
  'Nunito:wght@700;800;900',
  'Oswald:wght@600;700',
  'Outfit:wght@600;700;800;900',
  'Playfair+Display:ital,wght@0,700;1,700',
  'Plus+Jakarta+Sans:wght@700;800',
  'Poppins:ital,wght@0,400;0,600;0,700;0,800;0,900;1,700',
];
const HREF = `https://fonts.googleapis.com/css2?${FAMILIES.map((f) => `family=${f}`).join('&')}&display=swap`;

export function VideoFonts() {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link rel="stylesheet" href={HREF} precedence="default" />
    </>
  );
}
