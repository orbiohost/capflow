import { useEffect, useState } from 'react';
import { api } from './api';

// What the admin set under Customization. Fetched once per page load and shared.
let request = null;
const loadSite = () => {
  request ??= api('/api/site')
    .then((d) => d.site)
    .catch(() => null);
  return request;
};

/** The public site settings, or null until they arrive (or if they can't be loaded). */
export function useSite() {
  const [site, setSite] = useState(null);
  useEffect(() => {
    let alive = true;
    loadSite().then((s) => alive && setSite(s));
    return () => {
      alive = false;
    };
  }, []);
  return site;
}
