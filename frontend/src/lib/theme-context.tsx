import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type Theme = 'light' | 'dark';

interface ThemeValue {
  theme: Theme;
  isDark: boolean;
  toggle: () => void;
  printPage: () => void;
}

const ThemeContext = createContext<ThemeValue>({ theme: 'light', isDark: false, toggle: () => {}, printPage: () => window.print() });
const STORAGE_KEY = 'worldlens-theme';

function initialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  // True only while the print dialog opens, so dark-mode charts print in light colours.
  const [printLight, setPrintLight] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    const done = () => setPrintLight(false);
    window.addEventListener('afterprint', done);
    return () => window.removeEventListener('afterprint', done);
  }, []);

  const toggle = useCallback(() => setTheme((current) => (current === 'dark' ? 'light' : 'dark')), []);

  const printPage = useCallback(() => {
    if (theme !== 'dark') {
      window.print();
      return;
    }
    setPrintLight(true);
    // Wait for the charts to redraw in light colours, then open the print dialog.
    window.setTimeout(() => {
      window.print();
      setPrintLight(false);
    }, 320);
  }, [theme]);

  const value = useMemo<ThemeValue>(
    () => ({ theme, isDark: theme === 'dark' && !printLight, toggle, printPage }),
    [theme, printLight, toggle, printPage],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}
