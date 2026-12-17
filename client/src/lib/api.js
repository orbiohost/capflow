// Every call to the API server goes through here. Requests are same-origin (/api is proxied
// to the server), so the httpOnly session cookie rides along automatically.
// The Android app says so on every call: some tools (the Video downloader) are not offered there.
// Same check as platformKind() in features/platform, without loading the platform code here.
const appHeaders = () =>
  typeof window !== 'undefined' && !window.__TAURI__?.core && window.Capacitor?.isNativePlatform?.() ? { 'X-Framity-App': 'android' } : {};

export async function api(url, { body, ...init } = {}) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: { ...appHeaders(), ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    body: body && !isForm && typeof body !== 'string' ? JSON.stringify(body) : body,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || `Request failed (${res.status})`);
    error.status = res.status;
    // a code lets callers tell errors apart without reading the text (e.g. STORAGE_FULL, which
    // also carries neededBytes / usedBytes / limitBytes)
    if (data.code) {
      error.code = data.code;
      const { error: _message, code: _code, ...details } = data;
      error.details = details;
    }
    throw error;
  }
  return data;
}

/** The plan's storage cannot take this file. err.details: { neededBytes, usedBytes, limitBytes }. */
export const isStorageFull = (err) => err?.code === 'STORAGE_FULL';
