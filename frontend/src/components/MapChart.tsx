import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiGet, type Country, type CountryProfile, type MapValue } from '../api/client';
import { formatValue } from '../lib/format';
import { chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import type { MapRegion } from '../lib/mapRegions';
import { buildCategoryColours, type ColorMode } from '../lib/mapGroups';
import { MinusIcon, PlusIcon, ResetIcon } from './Icons';

/* Canvas world map: replaces Plotly-Geo SVG (1.34MB bundle, re-rendered SVG
   on every pan/zoom/year). Geometry fetched once as countries-50m.json,
   each country is a cached Path2D in Natural Earth space; pan, zoom,
   pinch and playback are single rAF-coalesced canvas redraws. Hover is a
   bbox-pruned ray-cast with no re-render. */

interface Props {
  values: MapValue[]; countries: Country[]; name: string; unit: string;
  decimals: number; year: number; scale: 'linear' | 'log'; sourceName: string;
  region: MapRegion; compact?: boolean; height?: number;
  colorMode?: ColorMode;
  onSelectCountry: (iso3: string) => void;
}
interface ViewRange { lon: [number, number]; lat: [number, number] }
interface CountryGeom { id: string; path: Path2D; bbox: [number, number, number, number]; polys: number[][][] }
interface RawGeom { id: string; polys: number[][][] }

const MIN_LON_SPAN = 14;
const MIN_LAT_SPAN = 9;

function project(lonDeg: number, latDeg: number): [number, number] {
  const lam = (lonDeg * Math.PI) / 180;
  const phi = (Math.max(-89, Math.min(89, latDeg)) * Math.PI) / 180;
  const p2 = phi * phi, p4 = p2 * p2, p6 = p4 * p2, p8 = p6 * p2, p10 = p8 * p2;
  const x = lam * (0.8707 - 0.131979 * p2 - 0.013791 * p4 + 0.003971 * p6 - 0.001529 * p8);
  const y = phi * (1.007226 + 0.015085 * p2 - 0.044475 * p6 + 0.028874 * p8 - 0.005916 * p10);
  return [x, y];
}
function unproject(x: number, y: number): [number, number] {
  let phi = y;
  for (let i = 0; i < 6; i++) {
    const p2 = phi * phi, p6 = p2 * p2 * p2, p8 = p6 * p2, p10 = p8 * p2;
    const f = phi * (1.007226 + 0.015085 * p2 - 0.044475 * p6 + 0.028874 * p8 - 0.005916 * p10) - y;
    const d = 1.007226 + 0.045255 * p2 - 0.311325 * p6 + 0.259748 * p8 - 0.06508 * p10;
    phi -= f / d;
  }
  const p2 = phi * phi, p4 = p2 * p2, p6 = p4 * p2, p8 = p6 * p2;
  const k = 0.8707 - 0.131979 * p2 - 0.013791 * p4 + 0.003971 * p6 - 0.001529 * p8;
  return [((x / k) * 180) / Math.PI, (phi * 180) / Math.PI];
}
let geomPromise: Promise<CountryGeom[]> | null = null;
/** Warm the geometry cache (fetch + Path2D build) during idle time so the
 *  first map paint never waits on the 1.4 MB download. Safe to call repeatedly. */
export function preloadGeometry(): void {
  void loadGeometry().catch(() => undefined);
}
function loadGeometry(): Promise<CountryGeom[]> {
  if (!geomPromise) {
    geomPromise = fetch('/geo/countries-50m.json', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('geometry ' + r.status))))
      .then((data: { countries: RawGeom[] }) => data.countries.map((c) => {
        const path = new Path2D();
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const poly of c.polys) for (const ring of poly) {
          for (let i = 0; i < ring.length; i += 2) {
            const lon = ring[i], lat = ring[i + 1];
            if (lon < x0) x0 = lon; if (lon > x1) x1 = lon;
            if (lat < y0) y0 = lat; if (lat > y1) y1 = lat;
            const pt = project(lon, lat);
            if (i === 0) path.moveTo(pt[0], pt[1]); else path.lineTo(pt[0], pt[1]);
          }
          path.closePath();
        }
        return { id: c.id, path, bbox: [x0, y0, x1, y1] as [number, number, number, number], polys: c.polys };
      }))
      .catch((err) => { geomPromise = null; throw err; });
  }
  return geomPromise;
}
function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos), rest = pos - base;
  const next = sorted[Math.min(base + 1, sorted.length - 1)];
  return sorted[base] + rest * (next - sorted[base]);
}
function clampAxis(range: [number, number], base: [number, number], minSpan: number): [number, number] {
  const baseSpan = base[1] - base[0];
  const span = Math.min(baseSpan, Math.max(Math.min(minSpan, baseSpan), range[1] - range[0]));
  const center = Math.min(base[1] - span / 2, Math.max(base[0] + span / 2, (range[0] + range[1]) / 2));
  return [center - span / 2, center + span / 2];
}
function clampView(lon: [number, number], lat: [number, number], base: ViewRange): ViewRange {
  return { lon: clampAxis(lon, base.lon, MIN_LON_SPAN), lat: clampAxis(lat, base.lat, MIN_LAT_SPAN) };
}
function flagEmoji(iso2: string | null | undefined): string {
  if (!iso2 || iso2.length !== 2) return '';
  // Windows Chrome cannot render regional-indicator flags and shows them as
  // two unrelated letters (e.g. "DE") — that reads as broken text. Only use
  // flags where the platform supports them; elsewhere show nothing cleanly.
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Windows|Win32|Win64/.test(ua)) return '';
  return String.fromCodePoint(...[...iso2.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)));
}
function rgbOf(c: string): [number, number, number] { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
function sampleScale(stops: [number, string][], tval: number): string {
  const tt = Math.max(0, Math.min(1, tval));
  for (let i = 1; i < stops.length; i++) {
    if (tt <= stops[i][0]) {
      const p0 = stops[i - 1][0], p1 = stops[i][0];
      const f = p1 === p0 ? 0 : (tt - p0) / (p1 - p0);
      const a = rgbOf(stops[i - 1][1]), b = rgbOf(stops[i][1]);
      return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * f) + ',' + Math.round(a[1] + (b[1] - a[1]) * f) + ',' + Math.round(a[2] + (b[2] - a[2]) * f) + ')';
    }
  }
  return stops[stops.length - 1][1];
}
function pointInRing(ring: number[], lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function hitTest(geoms: CountryGeom[], lon: number, lat: number): string | null {
  for (const g of geoms) {
    const b = g.bbox;
    if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
    for (const poly of g.polys) {
      if (poly.length && pointInRing(poly[0], lon, lat)) {
        let hole = false;
        for (let r = 1; r < poly.length; r++) if (pointInRing(poly[r], lon, lat)) { hole = true; break; }
        if (!hole) return g.id;
      }
    }
  }
  return null;
}

export default function MapChart({
  values, countries, name, unit, decimals, year, scale, sourceName, region,
  compact = false, height = 520, colorMode = 'value', onSelectCountry,
}: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);
  const queryClient = useQueryClient();
  void compact;

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [geoms, setGeoms] = useState<CountryGeom[] | null>(null);
  const [geomError, setGeomError] = useState(false);
  const [hoverIso, setHoverIso] = useState<string | null>(null);
  const hoverCardRef = useRef<HTMLDivElement>(null);

  const base = useMemo<ViewRange>(
    () => ({ lon: [...region.lon] as [number, number], lat: [...region.lat] as [number, number] }),
    [region],
  );
  const baseRef = useRef(base); baseRef.current = base;
  const viewRef = useRef<ViewRange>(base);
  const frameRef = useRef<number | null>(null);
  const sizeRef = useRef({ w: 0, h: height });
  const hoverRef = useRef<string | null>(null);
  const dragRef = useRef<{ id: number; x: number; y: number; view: ViewRange; moved: boolean } | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ dist: number; mx: number; my: number } | null>(null);
  const suppressClickRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const pendingHitRef = useRef(false);
  const lastTapRef = useRef<{ iso: string; time: number } | null>(null);

  // Value-mode colour scale (indicator value -> viridis colour).
  const valueColours = useMemo(() => {
    const sorted = values.map((v) => v.value).sort((a, b) => a - b);
    const low = quantile(sorted, 0.02), high = quantile(sorted, 0.98);
    const useLog = scale === 'log' && low > 0 && high > 0;
    const lo = useLog ? Math.log10(Math.max(low, 1e-9)) : low;
    const hi = useLog ? Math.log10(Math.max(high, 1e-8)) : high;
    const map = new Map<string, string>();
    for (const v of values) {
      const z = useLog ? Math.log10(Math.max(v.value, 1e-9)) : v.value;
      map.set(v.iso3, sampleScale(t.colorscale, hi === lo ? 0.5 : (z - lo) / (hi - lo)));
    }
    return { map, low, high };
  }, [values, scale, t.colorscale]);

  // Category-mode colours (income group / world region), independent of the year.
  const category = useMemo(
    () => (colorMode === 'value' ? null : buildCategoryColours(countries, colorMode)),
    [colorMode, countries],
  );

  const colorByIso = useMemo(
    () => (category ? { map: category.colours, low: 0, high: 0 } : valueColours),
    [category, valueColours],
  );
  const colorRef = useRef(colorByIso); colorRef.current = colorByIso;
  const themeRef = useRef(t); themeRef.current = t;
  const geomRef = useRef<CountryGeom[] | null>(null); geomRef.current = geoms;

  const valueByIso = useMemo(() => new Map(values.map((v) => [v.iso3, v])), [values]);
  const countryByIso = useMemo(() => new Map(countries.map((c) => [c.iso3, c])), [countries]);
  const hoverPoint = hoverIso ? valueByIso.get(hoverIso) : undefined;
  const hoverCountry = hoverIso ? countryByIso.get(hoverIso) : undefined;

  const transformFor = (W: number, H: number, view: ViewRange) => {
    const cl = (view.lon[0] + view.lon[1]) / 2, ca = (view.lat[0] + view.lat[1]) / 2;
    const pts = [
      project(view.lon[0], view.lat[0]), project(view.lon[1], view.lat[0]),
      project(view.lon[0], view.lat[1]), project(view.lon[1], view.lat[1]),
      project(cl, view.lat[0]), project(cl, view.lat[1]),
      project(view.lon[0], ca), project(view.lon[1], ca),
    ];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const pt of pts) { x0 = Math.min(x0, pt[0]); x1 = Math.max(x1, pt[0]); y0 = Math.min(y0, pt[1]); y1 = Math.max(y1, pt[1]); }
    const s = Math.min(W / Math.max(1e-9, x1 - x0), H / Math.max(1e-9, y1 - y0));
    return { s, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };
  const pixelToLonLat = (px: number, py: number, W: number, H: number) => {
    const tr = transformFor(W, H, viewRef.current);
    return unproject(tr.cx + (px - W / 2) / tr.s, tr.cy - (py - H / 2) / tr.s);
  };

  const drawTo = (ctx: CanvasRenderingContext2D, W: number, H: number, dpr: number) => {
    const th = themeRef.current;
    const g = geomRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = th.ocean;
    ctx.fillRect(0, 0, W, H);
    if (!g) return;
    const tr = transformFor(W, H, viewRef.current);
    const s = tr.s;
    ctx.setTransform(s * dpr, 0, 0, -s * dpr, (W / 2 - tr.cx * s) * dpr, (H / 2 + tr.cy * s) * dpr);
    const colors = colorRef.current.map;
    ctx.lineJoin = 'round';
    // Viewport culling: CountryGeom.bbox is in lon/lat DEGREES, so cull
    // against the view's lon/lat range directly. (Comparing degrees to
    // projected Natural Earth coords hid most of the world — do not mix.)
    // Cull against the area ACTUALLY on screen. transformFor fits the view
    // by the tighter axis, so on a tall phone canvas the shown lon/lat area
    // is much taller than the view rect (and vice versa on wide screens).
    // Culling against the raw view rect therefore skipped countries that
    // were visible — they "disappeared" on mobile zoom. Derive the shown
    // rect from the transform instead: projected canvas corners -> lon/lat.
    const halfWP = W / (2 * s), halfHP = H / (2 * s);
    const shownPts = [
      unproject(tr.cx - halfWP, tr.cy - halfHP), unproject(tr.cx - halfWP, tr.cy + halfHP),
      unproject(tr.cx + halfWP, tr.cy - halfHP), unproject(tr.cx + halfWP, tr.cy + halfHP),
      unproject(tr.cx, tr.cy - halfHP), unproject(tr.cx, tr.cy + halfHP),
      unproject(tr.cx - halfWP, tr.cy), unproject(tr.cx + halfWP, tr.cy),
    ];
    let vLon0 = Infinity, vLon1 = -Infinity, vLat0 = Infinity, vLat1 = -Infinity;
    for (const p of shownPts) {
      if (p[0] < vLon0) vLon0 = p[0]; if (p[0] > vLon1) vLon1 = p[0];
      if (p[1] < vLat0) vLat0 = p[1]; if (p[1] > vLat1) vLat1 = p[1];
    }
    const visible = (c: CountryGeom) =>
      c.bbox[2] >= vLon0 - 1 && c.bbox[0] <= vLon1 + 1 && c.bbox[3] >= vLat0 - 1 && c.bbox[1] <= vLat1 + 1;
    // Grey land fill + border, then coloured land fill (both culled).
    ctx.fillStyle = th.land;
    ctx.strokeStyle = th.border;
    ctx.lineWidth = 1 / s;
    for (const c of g) if (!colors.has(c.id) && visible(c)) { ctx.fill(c.path); ctx.stroke(c.path); }
    ctx.lineWidth = 1.1 / s;
    for (const c of g) { const col = colors.get(c.id); if (col && visible(c)) { ctx.fillStyle = col; ctx.fill(c.path); } }
    ctx.strokeStyle = th.coast;
    for (const c of g) if (colors.has(c.id) && visible(c)) ctx.stroke(c.path);
    const hov = hoverRef.current;
    if (hov) {
      const c = g.find((x) => x.id === hov);
      if (c) {
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fill(c.path);
        ctx.strokeStyle = th.isDark ? '#7dd3fc' : '#0b5e8a';
        ctx.lineWidth = 2.4 / s;
        ctx.stroke(c.path);
      }
    }
  };

  const scheduleDraw = () => {
    if (frameRef.current != null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = (window.devicePixelRatio || 1);
      drawTo(canvas.getContext('2d')!, sizeRef.current.w, sizeRef.current.h, dpr);
    });
  };

  useEffect(() => {
    let alive = true;
    loadGeometry().then((g) => { if (alive) setGeoms(g); }).catch(() => { if (alive) setGeomError(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const el = wrapRef.current, canvas = canvasRef.current;
    if (!el || !canvas) return;
    const dpr = (window.devicePixelRatio || 1);
    const apply = () => {
      const w = Math.max(160, el.clientWidth);
      sizeRef.current = { w, h: height };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = '100%';
      canvas.style.height = height + 'px';
      scheduleDraw();
    };
    apply();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', apply); return () => window.removeEventListener('resize', apply); }
    const ro = new ResizeObserver(() => { if (frameRef.current == null) apply(); });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, geoms]);

  useEffect(() => { hoverRef.current = hoverIso; scheduleDraw(); }, [hoverIso, values, t, geoms, colorMode, countries]); // eslint-disable-line
  useEffect(() => { viewRef.current = base; scheduleDraw(); }, [base]); // eslint-disable-line

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    (canvas as unknown as { __wlExportHD?: () => string }).__wlExportHD = () => {
      const off = document.createElement('canvas');
      off.width = 1920; off.height = 1080;
      drawTo(off.getContext('2d')!, 1920, 1080, 1);
      return off.toDataURL('image/jpeg', 0.92);
    };
  });

  useEffect(() => {
    if (!hoverIso) return;
    const timer = window.setTimeout(() => {
      void queryClient.prefetchQuery({
        queryKey: ['country', hoverIso],
        queryFn: () => apiGet<CountryProfile>('/countries/' + hoverIso),
        staleTime: 5 * 60_000,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [hoverIso, queryClient]);

  const positionHoverCard = (clientX: number, clientY: number) => {
    const card = hoverCardRef.current, wrap = wrapRef.current;
    if (!card || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    // Small screens: CSS docks the card as a bottom sheet (left/right/bottom
    // set in the stylesheet, transform forced to none). JS must not set a
    // tap-point transform here or the card slides half off the screen.
    if (rect.width < 760) return;
    const flipX = x > rect.width - 320, flipY = y > rect.height - 210;
    card.style.transform = 'translate(' + (flipX ? x - 296 : x + 16) + 'px,' + (flipY ? y - 176 : y + 14) + 'px)';
  };
  useEffect(() => {
    if (hoverIso) positionHoverCard(lastPointerRef.current.x, lastPointerRef.current.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoverIso]);

  const applyView = (lon: [number, number], lat: [number, number]) => {
    viewRef.current = clampView(lon, lat, baseRef.current);
    scheduleDraw();
  };
  /** Rescale a lon/lat rect about an anchor point keeping ONE units-per-pixel
   *  scale (matching transformFor's fit). Zooming both spans by the same
   *  factor on a tall phone canvas made the shown rect differ from the view
   *  rect, so visible countries were culled and "disappeared" when pinching. */
  const scaleViewAbout = (view: ViewRange, anchor: [number, number], factor: number): ViewRange => {
    const sz = sizeRef.current;
    const lonSpan = view.lon[1] - view.lon[0], latSpan = view.lat[1] - view.lat[0];
    const upp = Math.max(lonSpan / Math.max(1, sz.w), latSpan / Math.max(1, sz.h)); // match fit-scale
    const newLonSpan = lonSpan * factor, newLatSpan = latSpan * factor;
    const fx = (anchor[0] - view.lon[0]) / lonSpan, fy = (anchor[1] - view.lat[0]) / latSpan;
    void upp;
    const clon = anchor[0] - fx * newLonSpan, clat = anchor[1] - fy * newLatSpan;
    return clampView([clon, clon + newLonSpan], [clat, clat + newLatSpan], baseRef.current);
  };
  const zoomAtPixel = (px: number, py: number, factor: number) => {
    const sz = sizeRef.current;
    const a = pixelToLonLat(px, py, sz.w, sz.h);
    viewRef.current = scaleViewAbout(viewRef.current, a, factor);
    scheduleDraw();
  };
  const zoomBy = (factor: number) => zoomAtPixel(sizeRef.current.w / 2, sizeRef.current.h / 2, factor);
  const resetView = () => applyView(baseRef.current.lon, baseRef.current.lat);

  const wrapPoint = (e: { clientX: number; clientY: number }) => {
    const rect = wrapRef.current ? wrapRef.current.getBoundingClientRect() : null;
    return rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : { x: 0, y: 0 };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.map-zoom-btn')) return;
    pointersRef.current.set(e.pointerId, wrapPoint(e));
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* optional */ }
    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      pinchRef.current = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2 };
      dragRef.current = null;
      suppressClickRef.current = true;
    } else {
      dragRef.current = {
        id: e.pointerId, x: e.clientX, y: e.clientY,
        view: { lon: [...viewRef.current.lon] as [number, number], lat: [...viewRef.current.lat] as [number, number] },
        moved: false,
      };
      suppressClickRef.current = false;
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    const p = wrapPoint(e);
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, p);

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
      const prev = pinchRef.current;
      if (prev.dist > 0 && dist > 0) zoomAtPixel(mx, my, prev.dist / dist);
      const view = viewRef.current, sz = sizeRef.current;
      const upp2 = Math.max((view.lon[1] - view.lon[0]) / Math.max(1, sz.w), (view.lat[1] - view.lat[0]) / Math.max(1, sz.h));
      const dLon = (mx - prev.mx) * upp2;
      const dLat = (my - prev.my) * upp2;
      applyView([view.lon[0] - dLon, view.lon[1] - dLon], [view.lat[0] + dLat, view.lat[1] + dLat]);
      pinchRef.current = { dist, mx, my };
      suppressClickRef.current = true;
      return;
    }

    const drag = dragRef.current;
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      // Touch vertical swipe = page scroll (browser handles it via pan-y):
      // never pan the map for a mostly-vertical touch drag, or the page
      // feels stuck when the finger starts on the map.
      if (e.pointerType !== 'mouse' && Math.abs(dy) > Math.abs(dx) * 1.4 && Math.abs(dy) > 4) return;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      suppressClickRef.current = true;
      const sz = sizeRef.current;
      const lonSpan = drag.view.lon[1] - drag.view.lon[0];
      const latSpan = drag.view.lat[1] - drag.view.lat[0];
      // Use the dominant axis scale for both: panning at different lon/lat
      // rates drifted the view off the rendered fit on tall canvases.
      const upp = Math.max(lonSpan / Math.max(1, sz.w), latSpan / Math.max(1, sz.h));
      const dLon = dx * upp;
      const dLat = dy * upp;
      applyView([drag.view.lon[0] - dLon, drag.view.lon[1] - dLon], [drag.view.lat[0] + dLat, drag.view.lat[1] + dLat]);
      return;
    }

    if (e.pointerType === 'mouse' && geomRef.current && !pendingHitRef.current) {
      pendingHitRef.current = true;
      const hx = p.x, hy = p.y;
      window.requestAnimationFrame(() => {
        pendingHitRef.current = false;
        const g = geomRef.current; if (!g) return;
        const sz = sizeRef.current;
        const ll = pixelToLonLat(hx, hy, sz.w, sz.h);
        const iso = hitTest(g, ll[0], ll[1]);
        setHoverIso((prev) => (prev === iso ? prev : iso));
      });
    }
    if (hoverIso) positionHoverCard(e.clientX, e.clientY);
  };

  const endPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const wasPinch = pinchRef.current != null;
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const drag = dragRef.current;
    if (drag && drag.id === e.pointerId) {
      dragRef.current = null;
      if (drag.moved) window.setTimeout(() => { suppressClickRef.current = false; }, 150);
    } else if (wasPinch) {
      window.setTimeout(() => { suppressClickRef.current = false; }, 200);
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const p = wrapPoint(e);
    zoomAtPixel(p.x, p.y, e.deltaY < 0 ? 0.82 : 1.22);
  };

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) return;
    if ((e.target as HTMLElement).closest('.map-zoom-btn')) return;
    const g = geomRef.current; if (!g) return;
    const rect = wrapRef.current ? wrapRef.current.getBoundingClientRect() : null;
    if (!rect) return;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    const ll = pixelToLonLat(e.clientX - rect.left, e.clientY - rect.top, sizeRef.current.w, sizeRef.current.h);
    const iso = hitTest(g, ll[0], ll[1]);
    if (!iso) { setHoverIso(null); lastTapRef.current = null; return; }
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && last.iso === iso && now - last.time < 400) {
      lastTapRef.current = null;
      onSelectCountry(iso); // double-click / double-tap: open the country page
      return;
    }
    lastTapRef.current = { iso, time: now };
    setHoverIso(iso); // single click/tap: just show (pin) the HD profile card
  };

  if (!values.length && colorMode === 'value') {
    return (
      <div className="chart-empty" style={{ height }}>
        <p><strong>No data for {year}.</strong> Try another year, or pick a different indicator.</p>
      </div>
    );
  }

  const grad = 'linear-gradient(to right, ' + t.colorscale.map((s) => s[1]).join(', ') + ')';

  return (
    <>
    <div
      ref={wrapRef}
      className="map-wrap map-canvas-wrap"
      data-region={region.id}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onPointerLeave={() => setHoverIso(null)}
      onWheel={onWheel}
      onClick={onClick}
    >
      <canvas ref={canvasRef} className="map-canvas" role="img" aria-label={geoms ? 'World map canvas' : 'Loading map'} />
      {!geoms && !geomError ? <div className="map-loading" aria-hidden="true" /> : null}
      {geomError ? <div className="map-loading map-loading-error">Map geometry failed to load. Please refresh the page.</div> : null}

      {/* zoom controls moved below the map (see map-controls-bar in the outer return) */}
      {hoverIso && hoverCountry ? (
        <div className="map-hover-card" ref={hoverCardRef} role="status" aria-label={'Profile for ' + hoverCountry.name}>
          <div className="map-hover-head">
            <span className="map-hover-flag" aria-hidden="true">{flagEmoji(hoverCountry.iso2)}</span>
            <span className="map-hover-titles">
              <strong>{hoverCountry.name}</strong>
              <span>{hoverCountry.iso3}{hoverCountry.capital ? ' · ' + hoverCountry.capital : ''}</span>
            </span>
            <span className="map-hover-year">{year}</span>
          </div>
          {[hoverCountry.region, hoverCountry.income_level].filter(Boolean).length ? (
            <p className="map-hover-meta">{[hoverCountry.region, hoverCountry.income_level].filter(Boolean).join(' · ')}</p>
          ) : null}
          <p className="map-hover-indicator">{name}</p>
          {hoverPoint ? (
            <>
              <p className="map-hover-value">{formatValue(hoverPoint.value, unit, decimals)}</p>
              <div className="map-hover-rankbar" aria-hidden="true">
                <span style={{ width: String(Math.max(2, Math.min(100, (1 - (hoverPoint.rank - 1) / Math.max(1, values.length)) * 100))) + '%' }} />
              </div>
              <p className="map-hover-rank">Rank #{hoverPoint.rank} of {values.length} economies</p>
            </>
          ) : (
            <p className="map-hover-value muted">No {year} data</p>
          )}
          <p className="map-hover-foot">
            <span>{sourceName}</span>
            <span className="map-hover-open">Double-click for full profile →</span>
          </p>
        </div>
      ) : null}
    </div>
    <div className="map-year-corner" role="note" aria-label={'Year shown: ' + year}>
      <span className="map-year-corner-label">Year</span>
      <strong className="map-year-corner-value" key={year}>{year}</strong>
    </div>
    <div className="map-controls-bar" aria-label="Map controls">
      <div className="map-controls-group" role="group" aria-label="Map zoom">
        <button type="button" className="map-zoom-btn" onClick={() => zoomBy(0.62)} aria-label="Zoom in" title="Zoom in"><PlusIcon size={16} /></button>
        <button type="button" className="map-zoom-btn" onClick={() => zoomBy(1.6)} aria-label="Zoom out" title="Zoom out (stops at the first view)"><MinusIcon size={16} /></button>
        <button type="button" className="map-zoom-btn map-zoom-reset" onClick={resetView} aria-label="Reset map view" title={'Reset to ' + region.label + ' view'}><ResetIcon size={16} /></button>
        <span className="map-controls-label">Zoom</span>
      </div>
      <div className="map-legend" role="note" aria-label="What the map colours mean">
        <span className="map-legend-title">What the colours mean</span>
        {category ? (
          <>
            <span className="map-legend-swatches">
              {category.groups.map((g) => (
                <span className="map-legend-swatch" key={g.key}>
                  <span className="map-swatch-dot" style={{ background: g.color }} />
                  {g.label} <span className="muted">({g.count})</span>
                </span>
              ))}
              {category.unclassified > 0 ? (
                <span className="map-legend-swatch">
                  <span className="map-swatch-dot" style={{ background: '#9aa7b4' }} />
                  Not classified <span className="muted">({category.unclassified})</span>
                </span>
              ) : null}
            </span>
            <span className="map-legend-caption">
              Colours show {colorMode === 'income' ? 'income group' : 'world region'} for every economy &middot; grey-blue = not classified. Tap a country for its {year} value.
            </span>
          </>
        ) : (
          <>
            <span className="map-legend-row">
              <span>{formatValue(colorByIso.low, unit, decimals)}</span>
              <span className="map-legend-bar" style={{ background: grad }} />
              <span>{formatValue(colorByIso.high, unit, decimals)}</span>
            </span>
            <span className="map-legend-caption">Dark purple = lowest values &middot; yellow = highest (extremes capped, see note below). Grey = no data.</span>
          </>
        )}
      </div>
      <p className="map-controls-hint muted">Tap or click a country to preview it. Double-tap to open its profile. Drag to pan, pinch or scroll to zoom.</p>
    </div>
    </>
  );
}
