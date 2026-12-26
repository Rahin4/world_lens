import { useState } from 'react';

export interface ChartExportItem { targetId: string; bundle: 'geo' | 'cartesian'; filename: string; }
interface Props { item: ChartExportItem; }

/** Export row: Full HD (1920x1080) JPEG of the chart, or page-as-PDF. Charts are now SVG/canvas, so export serializes the live SVG (or canvas) at HD scale — no chart library needed. */
export function ChartExport({ item }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const exportJpeg = async () => {
    setError(null); setBusy(true);
    try {
      const root = document.getElementById(item.targetId);
      if (!root) throw new Error('The chart is not ready yet. Wait for it to load, then try again.');
      const canvas = root.querySelector('canvas.map-canvas') as (HTMLCanvasElement & { __wlExportHD?: () => string }) | null;
      const a = document.createElement('a');
      if (canvas?.__wlExportHD) { a.href = canvas.__wlExportHD(); a.download = item.filename + '.jpg'; a.click(); return; }
      const svg = root.querySelector('svg.wl-svg') as SVGSVGElement | null;
      if (!svg) throw new Error('The chart is not ready yet. Wait for it to load, then try again.');
      const xml = new XMLSerializer().serializeToString(svg);
      const blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>' + xml], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('Could not render the chart image.')); img.src = url; });
      const out = document.createElement('canvas'); out.width = 1920; out.height = 1080;
      const ctx = out.getContext('2d'); if (!ctx) throw new Error('Could not create the image.');
      const dark = document.documentElement.getAttribute('data-theme') === 'dark';
      ctx.fillStyle = dark ? '#171e26' : '#ffffff'; ctx.fillRect(0, 0, 1920, 1080);
      const scale = Math.min(1920 / img.width, 1080 / img.height);
      const dw = img.width * scale, dh = img.height * scale;
      ctx.drawImage(img, (1920 - dw) / 2, (1080 - dh) / 2, dw, dh);
      URL.revokeObjectURL(url);
      a.href = out.toDataURL('image/jpeg', 0.92); a.download = item.filename + '.jpg'; a.click();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not export the image.'); }
    finally { setBusy(false); }
  };
  const printPage = () => window.print();
  return (
    <div className="chart-export">
      <button type="button" className="export-chip" onClick={exportJpeg} disabled={busy} title="Download this graph as a Full HD (1920 x 1080) JPEG image">{busy ? 'Preparing…' : 'JPEG · Full HD'}</button>
      <button type="button" className="export-chip" onClick={printPage} title="Print this page or save it as a PDF file">PDF</button>
      {error ? <span className="form-error export-error" role="alert">{error}</span> : null}
    </div>);
}
