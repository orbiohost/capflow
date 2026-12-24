import { ImageResponse } from 'next/og';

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
          background: 'radial-gradient(circle at 80% 0%, #ff5f6d55, transparent 55%), radial-gradient(circle at 0% 100%, #ffc37144, transparent 50%), #0b0908',
          color: 'white',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <div style={{ width: 56, height: 56, borderRadius: 16, background: 'linear-gradient(135deg,#ff5f6d,#ffc371)', display: 'flex' }} />
          <div style={{ fontSize: 40, fontWeight: 700 }}>Framity</div>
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
