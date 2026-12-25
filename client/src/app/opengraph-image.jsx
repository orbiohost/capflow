import { ImageResponse } from 'next/og';
import { LOGO } from '@framity/shared/brand';

const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO.width} ${LOGO.height}"><defs><linearGradient id="f" x1="0" y1="5.75" x2="${LOGO.markWidth}" y2="5.75" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${LOGO.from}"/><stop offset="1" stop-color="${LOGO.to}"/></linearGradient></defs><path fill="url(#f)" d="${LOGO.mark}"/><path fill="#fdfdfd" d="${LOGO.word}"/></svg>`;
const LOGO_SRC = `data:image/svg+xml;base64,${Buffer.from(logo).toString('base64')}`;

// The share card every page uses on WhatsApp, X, LinkedIn, Facebook, Slack and Google Discover
// (1200x630). Pages can still pass their own image through pageMeta({ image }).
export const alt = 'Framity: AI video editor with captions, voice and motion graphics';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpengraphImage() {
  const words = ['The', 'AI', 'video', 'editor', 'for', 'Reels,', 'Shorts', 'and', 'everything', 'after'];
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 72,
          background: 'radial-gradient(circle at 80% 0%, #ff397044, transparent 55%), radial-gradient(circle at 0% 100%, #ffd14830, transparent 50%), #0b0908',
          color: 'white',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex' }}>
          <img src={LOGO_SRC} alt="" width={Math.round(72 * (LOGO.width / LOGO.height))} height={72} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, fontSize: 84, fontWeight: 800, lineHeight: 1.05, letterSpacing: -3 }}>
          {words.map((w, i) => (
            <span
              key={w}
              style={
                i === 3
                  ? { background: '#ffd148', color: '#1a1206', padding: '0 14px', borderRadius: 14, transform: 'rotate(-2deg)' }
                  : { color: i > 6 ? 'rgba(255,255,255,0.45)' : 'white' }
              }
            >
              {w}
            </span>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 28, color: 'rgba(255,255,255,0.7)' }}>
          <span>Captions · Voice · Motion graphics · Effects</span>
          <span>framity.com</span>
        </div>
      </div>
    ),
    size,
  );
}
