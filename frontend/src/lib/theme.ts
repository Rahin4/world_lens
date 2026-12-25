// Chart colours for light and dark mode. Palette is colour-blind safe (Okabe-Ito + Viridis).

export interface ChartTheme {
  isDark: boolean;
  paper: string;
  plot: string;
  text: string;
  muted: string;
  grid: string;
  land: string;
  border: string;
  ocean: string;
  hoverBg: string;
  hoverText: string;
  colors: string[];
  colorscale: [number, string][];
}

export const SERIES_COLORS = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#D55E00', '#56B4E9'];

export const VIRIDIS: [number, string][] = [
  [0, '#440154'],
  [0.111, '#482878'],
  [0.222, '#3e4989'],
  [0.333, '#31688e'],
  [0.444, '#26828e'],
  [0.556, '#1f9e89'],
  [0.667, '#35b779'],
  [0.778, '#6ece58'],
  [0.889, '#b5de2b'],
  [1, '#fde725'],
];

export function chartTheme(isDark: boolean): ChartTheme {
  return {
    isDark,
    paper: isDark ? '#171e26' : '#ffffff',
    plot: isDark ? '#171e26' : '#ffffff',
    text: isDark ? '#dde5ec' : '#1f2933',
    muted: isDark ? '#9aa7b4' : '#5b6472',
    grid: isDark ? '#2c3946' : '#e5e8ec',
    land: isDark ? '#26323d' : '#e3e7eb',
    border: isDark ? '#3a4857' : '#c7ced6',
    ocean: isDark ? '#0f1419' : '#f3f6f9',
    hoverBg: isDark ? '#0f1419' : '#ffffff',
    hoverText: isDark ? '#e8edf2' : '#111827',
    colors: SERIES_COLORS,
    colorscale: VIRIDIS,
  };
}

export const PLOTLY_CONFIG = {
  displaylogo: false,
  responsive: true,
  topojsonURL: '/geo/',
  modeBarButtonsToRemove: ['lasso2d', 'select2d', 'toImage'],
  modeBarButtonsToAdd: [],
} as const;
