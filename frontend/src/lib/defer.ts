import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createElement } from 'react';

/**
 * Reveal-timing helpers so heavy charts below the fold do not compete with
 * the first paint of the page. Both helpers fall back to "visible" when the
 * browser lacks IntersectionObserver (very old browsers / tests).
 */

/** True once the referenced element nears the viewport (or after a timeout fallback). */
export function useNearViewport<T extends HTMLElement>(margin = '800px') {
  const [el, setEl] = useState<T | null>(null);
  const ref = useCallback((node: T | null) => setEl(node), []);
  const [near, setNear] = useState(false);

  useEffect(() => {
    if (!el || near) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: margin },
    );
    observer.observe(el);
    const fallback = window.setTimeout(() => setNear(true), 4000);
    return () => {
      observer.disconnect();
      window.clearTimeout(fallback);
    };
  }, [el, margin, near]);

  return { ref, near };
}

/** True after the page has been idle for a short moment (requestIdleCallback when available). */
export function useIdleReady(delayMs = 600) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const mark = () => {
      if (!cancelled) setReady(true);
    };
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof idle === 'function') {
      const id = idle(mark, { timeout: delayMs });
      return () => {
        cancelled = true;
        (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(mark, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [delayMs]);
  return ready;
}


/** Render children only once the wrapper nears the viewport (default 800px ahead).
 *  Until then shows the fallback (defaults to an empty box of the given height).
 *  Use around heavy/lazy chart mounts so their chunks are not fetched or parsed
 *  until the user actually approaches them. No JSX: this file is .ts. */
export function NearViewport({ height = 300, margin = '800px', children, fallback }: {
  height?: number;
  margin?: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { ref, near } = useNearViewport<HTMLDivElement>(margin);
  return createElement(
    'div',
    { ref },
    near ? children : (fallback ?? createElement('div', { style: { height }, 'aria-hidden': true })),
  );
}
