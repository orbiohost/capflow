// The web app manifest (/manifest.webmanifest). It is what makes Framity installable as its own
// app on Android, iOS, Windows, macOS, Linux and ChromeOS: own window and taskbar/dock icon,
// no address bar, its own entry in the app launcher. See src/features/install for the install UI
// and public/sw.js for the offline cache that makes the installed app start fast.
export default function manifest() {
  return {
    id: '/dashboard',
    name: 'Framity Studio',
    short_name: 'Framity',
    description: 'The AI video editor for Reels, Shorts and more: captions, voices, motion graphics and effects.',
    start_url: '/dashboard',
    scope: '/',
    // its own window with no browser UI; older browsers fall back down the list
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'any',
    background_color: '#0b0908',
    theme_color: '#0b0908',
    categories: ['photo', 'productivity', 'entertainment'],
    lang: 'en',
    dir: 'ltr',
    prefer_related_applications: false,
    // lets the site ask the browser "is the app installed?" (navigator.getInstalledRelatedApps)
    related_applications: [{ platform: 'webapp', url: '/manifest.webmanifest' }],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    // Framity in the phone's share menu: public/sw.js keeps the files, the AI Editor takes them
    share_target: {
      action: '/ai-editor/share', method: 'POST', enctype: 'multipart/form-data',
      params: { title: 'title', text: 'text', files: [{ name: 'files', accept: ['video/*', 'audio/*', 'image/jpeg', 'image/png', 'image/webp'] }] },
    },
    // right-click the taskbar icon / long-press the home screen icon
    shortcuts: [
      {
        name: 'New caption project',
        short_name: 'New project',
        url: '/dashboard?new=1',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
      {
        name: 'Video Studio',
        short_name: 'Studio',
        url: '/studio',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
      {
        name: 'Projects',
        url: '/projects',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
    ],
  };
}
