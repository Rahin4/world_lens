import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { SearchBox } from './SearchBox';
import { useTheme } from '../lib/theme-context';

export function Layout({ children }: { children: ReactNode }) {
  const { isDark, toggle } = useTheme();
  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand" aria-label="WorldLens home">
            <span className="brand-mark" aria-hidden="true">
              ◍
            </span>
            WorldLens
          </Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>
              Explore
            </NavLink>
            <NavLink to="/compare">Compare</NavLink>
            <NavLink to="/library">Data library</NavLink>
            <NavLink to="/sources">Sources &amp; about</NavLink>
          </nav>
          <div className="topbar-tools">
            <SearchBox />
            <button
              type="button"
              className="icon-btn"
              onClick={toggle}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={isDark ? 'Light theme' : 'Dark theme'}
            >
              {isDark ? '☀' : '☾'}
            </button>
          </div>
        </div>
      </header>
      <main className="main" id="main">
        {children}
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <p>
            WorldLens makes open economic, energy, and climate data easy to explore. Data from the World Bank World
            Development Indicators and Our World in Data, licensed under CC BY 4.0. Read the{' '}
            <Link to="/sources">sources and method</Link> for attribution and limits.
          </p>
          <p className="footer-links">
            <a href="/docs" target="_blank" rel="noreferrer">
              API docs
            </a>
            <span aria-hidden="true">·</span>
            <a href="/api/v1/health" target="_blank" rel="noreferrer">
              Data status (JSON)
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
