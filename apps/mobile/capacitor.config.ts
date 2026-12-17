/*
 * Framity Studio for Android. The app opens the hosted editor (FRAMITY_APP_URL when you run
 * `npx cap sync`); www/offline.html shows when it can't be reached.
 */
import type { CapacitorConfig } from '@capacitor/cli';

const url = (process.env.FRAMITY_APP_URL || 'http://10.0.2.2:3000').replace(/\/+$/, '');

const config: CapacitorConfig = {
  appId: 'app.framity.studio',
  appName: 'Framity',
  webDir: 'www',
  server: {
    url: `${url}/studio`,
    // a local dev server is plain http; the hosted editor is https
    cleartext: url.startsWith('http://'),
    errorPath: 'offline.html',
  },
  android: {
    backgroundColor: '#0b0908',
    // the WebView's own file chooser, camera capture and media playback stay on
    allowMixedContent: false,
    webContentsDebuggingEnabled: process.env.NODE_ENV !== 'production',
  },
  plugins: {
    StatusBar: { style: 'DARK', backgroundColor: '#0b0908', overlaysWebView: false },
  },
};

export default config;
