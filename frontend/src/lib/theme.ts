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

const LIGHT_THEME: ChartTheme = {
  isDark: false,
  paper: '#ffffff',
  plot: '#ffffff',
  text: '#0f1c28',
  muted: '#3f5468',
  grid: '#e5e8ec',
  land: '#e3e7eb',
  border: '#c7ced6',
  ocean: '#f3f6f9',
  hoverBg: '#ffffff',
  hoverText: '#111827',
  colors: SERIES_COLORS,
  colorscale: VIRIDIS,
};

const DARK_THEME: ChartTheme = {
  isDark: true,
  paper: '#171e26',
  plot: '#171e26',
  text: '#dde5ec',
  muted: '#9aa7b4',
  grid: '#2c3946',
  land: '#26323d',
  border: '#3a4857',
  ocean: '#0f1419',
  hoverBg: '#0f1419',
  hoverText: '#e8edf2',
  colors: SERIES_COLORS,
  colorscale: VIRIDIS,
};

// Return the same object for each mode, so chart figure memos stay stable across renders.
export function chartTheme(isDark: boolean): ChartTheme {
  return isDark ? DARK_THEME : LIGHT_THEME;
}

export const PLOTLY_CONFIG = {
  displaylogo: false,
  responsive: true,
  topojsonURL: '/geo/',
  modeBarButtonsToRemove: ['lasso2d', 'select2d', 'toImage'],
  modeBarButtonsToAdd: [],
  // Smoother interaction: no double-click reset surprises, and Plotly skips
  // expensive re-renders while the user is interacting with a chart.
  doubleClick: false as const,
  showSendToCloud: false as const,
} as const;
