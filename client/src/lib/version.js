// Build information, baked in at build time by next.config.mjs (see its `env`).
// Bump "version" / "editorVersion" in client/package.json for a release.

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || '0.0.0';
export const EDITOR_VERSION = process.env.NEXT_PUBLIC_EDITOR_VERSION || APP_VERSION;
export const BUILD_SHA = process.env.NEXT_PUBLIC_BUILD_SHA || 'dev';
export const BUILD_DATE = process.env.NEXT_PUBLIC_BUILD_DATE || '';
