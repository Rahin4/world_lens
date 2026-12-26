import { useEffect, useRef, useState } from 'react';

/** Measure a chart container's pixel width (ResizeObserver), defaulting to 800. */
export function useChartWidth<T extends HTMLElement = HTMLDivElement>(fallback = 800) {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => setWidth(Math.max(280, el.clientWidth));
    apply();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', apply); return () => window.removeEventListener('resize', apply); }
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}
