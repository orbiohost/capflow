import { useEffect, useState } from 'react';

/**
 * True from the moment an element is on screen or close to it, and from then on. Previews wait for this before they
 * draw, so the fonts of cards further down the page load only when someone scrolls to them.
 */
export function useNear(ref, margin = '400px') {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, near, margin]);
  return near;
}
