import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { SearchBox } from './SearchBox';
import { Logo } from './Logo';
import { CompareIcon, LibraryIcon, MailIcon, MapIcon, MoonIcon, SourcesIcon, SunIcon } from './Icons';
import { useTheme } from '../lib/theme-context';
import { API_BASE, apiUrl } from '../api/client';

export function Layout({ children }: { children: ReactNode }) {
  const { isDark, toggle } = useTheme();
  // Mobile header: slides away while scrolling down, returns on scroll up.
  // Desktop keeps the sticky header pinned at all times.
  const [headerHidden, setHeaderHidden] = useState(false);
  const lastY = useRef(0);
  const ticking = useRef(false);

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 760px)');
    if (!mobile.matches) return;
    lastY.current = window.scrollY;
    const onScroll = () => {
      if (ticking.current) return;
      ticking.current = true;
      window.requestAnimationFrame(() => {
        ticking.current = false;
        const y = window.scrollY;
        const delta = y - lastY.current;
        // Hide after scrolling past the header height; small jitters ignored.
        if (y > 140 && delta > 4) setHeaderHidden(true);
        else if (delta < -4 || y <= 140) setHeaderHidden(false);
        lastY.current = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className={`topbar${headerHidden ? ' topbar-hidden' : ''}`} aria-hidden={headerHidden || undefined}>
        <div className="topbar-inner">
          <Link to="/" className="brand" aria-label="WorldLens home">
            <Logo size={26} />
            WorldLens
          </Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>
              Explore
            </NavLink>
            <NavLink to="/compare">Compare</NavLink>
            <NavLink to="/library">Data library</NavLink>
            <NavLink to="/sources">Sources &amp; about</NavLink>
            <NavLink to="/contact">Contact</NavLink>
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
              {isDark ? <SunIcon size={18} /> : <MoonIcon size={18} />}
            </button>
          </div>
        </div>
      </header>
      <main className="main" id="main">
        {children}
      </main>
      <footer className="footer">
        <div className="footer-inner footer-grid">
          <div className="footer-brand">
            <Link to="/" className="footer-brand-name" aria-label="WorldLens home">
              <Logo size={26} /> WorldLens
            </Link>
            <p className="footer-tagline">
              Open economic, energy and climate data for about 235 economies — as maps, rankings and trends you can
              actually read. Data from the World Bank and Our World in Data, CC BY 4.0.
            </p>
            <a className="footer-github" href="https://rahin4.github.io/" target="_blank" rel="noopener noreferrer">
              <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0-3.07-1.87-3.75-3.65-3.95.29-.25.54-.73.54-1.48 0-.33-.01-.6-.01-.68.97-.11 2.05-.48 2.05-2.21 0-.49-.07-.89-.17-1.27.58-.13 1.27-.32 1.81-.6z"/>
              </svg>
              rahin4.github.io
            </a>
          </div>
          <nav className="footer-col" aria-label="Explore WorldLens">
            <h3>Explore</h3>
            <NavLink to="/" end className={({ isActive }) => (isActive ? 'footer-nav-link active' : 'footer-nav-link')}><MapIcon size={16} /> Map &amp; trends</NavLink>
            <NavLink to="/compare" className={({ isActive }) => (isActive ? 'footer-nav-link active' : 'footer-nav-link')}><CompareIcon size={16} /> Compare countries</NavLink>
            <NavLink to="/library" className={({ isActive }) => (isActive ? 'footer-nav-link active' : 'footer-nav-link')}><LibraryIcon size={16} /> Data library</NavLink>
            <NavLink to="/sources" className={({ isActive }) => (isActive ? 'footer-nav-link active' : 'footer-nav-link')}><SourcesIcon size={16} /> Sources &amp; about</NavLink>
            <NavLink to="/contact" className={({ isActive }) => (isActive ? 'footer-nav-link active' : 'footer-nav-link')}><MailIcon size={16} /> Contact</NavLink>
          </nav>
          <div className="footer-col">
            <h3>Data &amp; developers</h3>
            {/* API links point at the API host when the site and API are deployed apart. */}
            <a href={`${API_BASE}/docs`} target="_blank" rel="noopener noreferrer">API documentation</a>
            <a href={apiUrl('/health')} target="_blank" rel="noopener noreferrer">Data status (JSON)</a>
            <a href="https://rahin4.github.io/" target="_blank" rel="noopener noreferrer">GitHub — rahin4.github.io</a>
            <Link to="/sources">Attribution &amp; licenses (CC BY 4.0)</Link>
          </div>
          <div className="footer-col">
            <h3>Good to know</h3>
            <p className="footer-note">Grey on the map means “no data that year” — never zero.</p>
            <p className="footer-note">Every chart and download carries its source and license.</p>
            <p className="footer-note">A product of Need Systems.</p>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} WorldLens · Need Systems</span>
          <span className="footer-bottom-links">
            <Link to="/sources">Sources &amp; method</Link>
            <a href="https://rahin4.github.io/" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
