'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { api } from '@/lib/api';
import { clearOfflinePages } from '@/features/install/pwa';

const AuthContext = createContext(null);

const USAGE_EVENT = 'capflow:usage-changed';

/** Call after something used (or may have used) minutes, e.g. a transcription finished.
 *  Every header / menu showing minutes reloads them from the server. */
export function notifyUsageChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(USAGE_EVENT));
}

// Holds the signed-in user and their minutes. The session itself is an httpOnly cookie set by
// the API server, so the browser never sees the token, we only ask the server who we are.
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [usage, setUsage] = useState(null); // { used, limit, planName, trial }
  const [status, setStatus] = useState('loading'); // loading | signed-in | signed-out

  const applyUser = (u, nextUsage = null) => {
    setUser(u);
    setUsage(u ? nextUsage : null);
    setStatus(u ? 'signed-in' : 'signed-out');
  };

  const refresh = useCallback(async () => {
    try {
      const data = await api('/api/auth/me');
      applyUser(data.user, data.usage);
    } catch {
      applyUser(null);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Minutes change when a video finishes transcribing. Look again when the tab comes back, when
  // some part of the app says usage changed (notifyUsageChanged), and on every page change, so
  // headers like the landing page's minutes pill never show a stale count.
  const signedIn = status === 'signed-in';
  useEffect(() => {
    if (!signedIn) return undefined;
    const onFocus = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener(USAGE_EVENT, refresh);
    return () => {
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener(USAGE_EVENT, refresh);
    };
  }, [signedIn, refresh]);

  const pathname = usePathname();
  const firstPath = useRef(true);
  useEffect(() => {
    if (firstPath.current) {
      firstPath.current = false; // the mount effect above already loaded it
      return;
    }
    if (signedIn) refresh();
    // only the path matters here; signedIn is read at that moment
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const login = async (email, password) => {
    const data = await api('/api/auth/login', { method: 'POST', body: { email, password } });
    applyUser(data.user);
    refresh();
    return data.user;
  };

  const register = async (name, email, password) => {
    const data = await api('/api/auth/register', { method: 'POST', body: { name, email, password } });
    applyUser(data.user);
    refresh();
    return data.user;
  };

  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearOfflinePages(); // the installed app's offline copies of signed-in pages
    applyUser(null);
  };

  // after a profile edit, so the menu shows the new name straight away
  const patchUser = (fields) => setUser((u) => (u ? { ...u, ...fields } : u));

  return (
    <AuthContext.Provider value={{ user, usage, status, login, register, logout, refresh, patchUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

// Minutes left, % used and a short label, from the usage the auth context holds
export function creditsOf(usage) {
  if (!usage) return null;
  const limit = Math.max(usage.limit || 0, 0);
  const used = Math.max(usage.used || 0, 0);
  const left = Math.max(limit - used, 0);
  const pct = limit ? Math.min((used / limit) * 100, 100) : 100;
  const trial = usage.trial || null;
  const blocked = !!trial?.expired || left <= 0;
  // storage in bytes ({ used, limit }), or null from an older API
  const s = usage.storage;
  const storage = s
    ? { used: Math.max(s.used || 0, 0), limit: Math.max(s.limit || 0, 0), pct: s.limit ? Math.min(((s.used || 0) / s.limit) * 100, 100) : 100 }
    : null;
  return {
    limit,
    used,
    left,
    pct,
    trial,
    oneTime: !!usage.oneTime,
    blocked,
    low: !blocked && pct >= 80,
    planName: usage.planName,
    free: (usage.planCode || 'free') === 'free',
    storage,
    storageFull: !!storage && storage.used >= storage.limit,
  };
}
