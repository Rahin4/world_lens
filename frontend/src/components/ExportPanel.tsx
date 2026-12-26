import { useState } from 'react';
import { useTheme } from '../lib/theme-context';

export interface ChartExportItem {
  targetId: string;
  bundle: 'geo' | 'cartesian';
  filename: string;
}

interface Props {
  item: ChartExportItem;
}

interface PlotlyWithExport {
  downloadImage?: (figure: unknown, options: Record<string, unknown>) => Promise<string>;
}

// Full HD output: 1280 x 720 layout units at scale 1.5 = 1920 x 1080 pixels.
const FULL_HD = { width: 1280, height: 720, scale: 1.5 } as const;

/** Small export row under one graph: Full HD JPEG image, or the page as a PDF file. */
export function ChartExport({ item }: Props) {
  const { isDark, printPage } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exportJpeg = async () => {
    setError(null);
    const hdRoot = document.getElementById(item.targetId);
    const hd = hdRoot?.querySelector('canvas.map-canvas') as (HTMLCanvasElement & { __wlExportHD?: () => string }) | null;
    if (hd?.__wlExportHD) {
      try { const a = document.createElement('a'); a.href = hd.__wlExportHD(); a.download = item.filename + '.jpg'; a.click(); } catch { setError('Could not export the map image.'); }
      return;
    }
    const root = document.getElementById(item.targetId);
    const gd = root?.querySelector('.js-plotly-plot') as
      | (HTMLElement & { data?: unknown[]; layout?: Record<string, unknown> })
      | null;
    if (!gd || !gd.data || !gd.layout) {
      setError('The chart is not ready yet. Wait for it to load, then try again.');
      return;
    }
    setBusy(true);
    try {
      const module =
        await import('plotly.js-cartesian-dist-min');
      const Plotly = module.default as unknown as PlotlyWithExport;
      if (!Plotly.downloadImage) throw new Error('Image export is not available in this browser.');
      // JPEG has no transparency, so use the page paper color (light or dark) behind the chart.
      const paper = isDark ? '#171e26' : '#ffffff';
      const figure = {
        data: gd.data,
        layout: {
          ...gd.layout,
          width: FULL_HD.width,
          height: FULL_HD.height,
          paper_bgcolor: paper,
          plot_bgcolor: paper,
        },
      };
      await Plotly.downloadImage(figure, {
        format: 'jpeg',
        ...FULL_HD,
        setBackground: 'opaque',
        filename: item.filename,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not export the image.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="chart-export">
      <button
        type="button"
        className="export-chip"
        onClick={exportJpeg}
        disabled={busy}
        title="Download this graph as a Full HD (1920 × 1080) JPEG image"
      >
        {busy ? 'Preparing…' : 'JPEG · Full HD'}
      </button>
      <button
        type="button"
        className="export-chip"
        onClick={printPage}
        title="Print this page or save it as a PDF file"
      >
        PDF
      </button>
      {error ? (
        <span className="form-error export-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
