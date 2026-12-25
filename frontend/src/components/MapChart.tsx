import { useMemo } from 'react';
import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-geo-dist-min';
import type { Country, MapValue } from '../api/client';
import { formatCompact, formatValue } from '../lib/format';
import { PLOTLY_CONFIG, chartTheme } from '../lib/theme';
import { useTheme } from '../lib/theme-context';

const Plot = createPlotlyComponent(Plotly);

interface Props {
  values: MapValue[];
  countries: Country[];
  name: string;
  unit: string;
  decimals: number;
  year: number;
  scale: 'linear' | 'log';
  sourceName: string;
  height?: number;
  onSelectCountry: (iso3: string) => void;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[Math.min(base + 1, sorted.length - 1)];
  return sorted[base] + rest * (next - sorted[base]);
}

/** World choropleth. Geometry is self-hosted from /geo/world_110m.json. */
export default function MapChart({
  values,
  countries,
  name,
  unit,
  decimals,
  year,
  scale,
  sourceName,
  height = 520,
  onSelectCountry,
}: Props) {
  const { isDark } = useTheme();
  const t = chartTheme(isDark);

  const figure = useMemo(() => {
    if (values.length === 0) return null;
    const nameByIso = new Map(countries.map((c) => [c.iso3, c.name]));
    const sorted = values.map((v) => v.value).sort((a, b) => a - b);
    const low = quantile(sorted, 0.02);
    const high = quantile(sorted, 0.98);
    const canLog = low > 0 && high > 0;
    const effectiveScale = scale === 'log' && canLog ? 'log' : 'linear';
    const logLow = Math.log10(Math.max(low, 1e-9));
    const logHigh = Math.log10(Math.max(high, 1e-8));
    const count = values.length;

    const colorbar: Record<string, unknown> = {
      thickness: 12,
      len: 0.7,
      x: 1.01,
      outlinewidth: 0,
      tickfont: { size: 11, color: t.text },
      ticks: 'outside',
      tickcolor: t.border,
    };

    if (effectiveScale === 'log') {
      const tickvals: number[] = [];
      const ticktext: string[] = [];
      const startExp = Math.floor(logLow);
      const endExp = Math.ceil(logHigh);
      for (let exp = startExp; exp <= endExp; exp += 1) {
        const value = 10 ** exp;
        if (value >= low && value <= high) {
          tickvals.push(Math.log10(value));
          ticktext.push(formatCompact(value));
        }
      }
      if (tickvals.length < 3) {
        for (let exp = startExp; exp <= endExp; exp += 1) {
          for (const multiple of [2, 5]) {
            const value = multiple * 10 ** exp;
            if (value > low && value < high) {
              tickvals.push(Math.log10(value));
              ticktext.push(formatCompact(value));
            }
          }
        }
        const paired = tickvals
          .map((v, i) => ({ v, text: ticktext[i] }))
          .sort((a, b) => a.v - b.v);
        colorbar.tickvals = paired.map((p) => p.v);
        colorbar.ticktext = paired.map((p) => p.text);
      } else {
        colorbar.tickvals = tickvals;
        colorbar.ticktext = ticktext;
      }
    } else {
      colorbar.tickformat = '~s';
    }

    const trace = {
      type: 'choropleth',
      locationmode: 'ISO-3',
      locations: values.map((v) => v.iso3),
      z: values.map((v) => (effectiveScale === 'log' ? Math.log10(v.value) : v.value)),
      customdata: values.map((v) => [
        nameByIso.get(v.iso3) ?? v.iso3,
        formatValue(v.value, unit, decimals),
        v.rank,
        count,
        year,
        sourceName,
      ]),
      colorscale: t.colorscale,
      zmin: effectiveScale === 'log' ? logLow : low,
      zmax: effectiveScale === 'log' ? logHigh : high,
      marker: { line: { width: 0.3, color: t.border } },
      colorbar,
      hovertemplate:
        '<b>%{customdata[0]}</b><br>%{customdata[1]} (%{customdata[4]})<br>Rank %{customdata[2]} of %{customdata[3]}<br>' +
        '<span style="font-size:11px">%{customdata[5]}</span><extra></extra>',
      hoverlabel: { bgcolor: t.hoverBg, bordercolor: t.border, font: { color: t.hoverText, size: 12 } },
    };

    const layout = {
      height,
      margin: { l: 0, r: 0, t: 8, b: 0 },
      paper_bgcolor: t.paper,
      plot_bgcolor: t.paper,
      font: { family: 'inherit', color: t.text, size: 12 },
      showlegend: false,
      dragmode: false,
      geo: {
        scope: 'world',
        resolution: 110,
        projection: { type: 'natural earth' },
        showland: true,
        landcolor: t.land,
        showcountries: true,
        countrycolor: t.border,
        countrywidth: 0.4,
        showcoastlines: false,
        showocean: true,
        oceancolor: t.ocean,
        showframe: false,
        bgcolor: t.paper,
        lataxis: { range: [-58, 84] },
        lonaxis: { range: [-180, 180] },
      },
    };
    return { trace, layout };
  }, [values, countries, unit, decimals, year, scale, sourceName, height, t, name]);

  if (!figure) {
    return (
      <div className="chart-empty" style={{ height }}>
        <p>
          <strong>No data for {year}.</strong> Try another year, or pick a different indicator.
        </p>
      </div>
    );
  }

  return (
    <Plot
      data={[figure.trace]}
      layout={figure.layout}
      config={PLOTLY_CONFIG}
      style={{ width: '100%', height }}
      useResizeHandler
      onClick={(event: { points?: { location?: string }[] }) => {
        const iso3 = event?.points?.[0]?.location;
        if (iso3) onSelectCountry(iso3);
      }}
    />
  );
}
