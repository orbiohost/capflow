'use client';

import { useEffect } from 'react';
import { startPwa } from './pwa';

// Runs once per page load on every page: registers the service worker and starts listening for
// the browser's install events, so the dashboard's Install button knows what to offer.
export function PwaRuntime() {
  useEffect(() => {
    startPwa();
  }, []);
  return null;
}

