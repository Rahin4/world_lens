import { Link } from 'react-router-dom';

const EMAIL = 'rahin4464@gmail.com';
const GITHUB = 'https://rahin4.github.io';

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CodeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="m9 8-5 4 5 4M15 8l5 4-5 4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function ContactPage() {
  return (
    <div className="page contact-page">
      <section className="contact-hero">
        <p className="contact-eyebrow">Contact us</p>
        <h1>Talk to the team behind Orbichron</h1>
        <p className="contact-lede">
          Orbichron is a product of Need Systems. Write to us with questions, bug reports, or ideas for new
          indicators and features.
        </p>
        <div className="contact-actions">
          <a className="btn contact-btn-primary" href={`mailto:${EMAIL}`}>
            <MailIcon />
            {EMAIL}
          </a>
          <a className="btn contact-btn-ghost" href={GITHUB} target="_blank" rel="noopener noreferrer">
            <CodeIcon />
            rahin4.github.io
          </a>
        </div>
      </section>

      <div className="two-col contact-grid">
        <article className="card contact-card">
          <div className="contact-person">
            <span className="contact-avatar" aria-hidden="true">
              <MailIcon />
            </span>
            <div>
              <p className="eyebrow">Developer</p>
              <h2>Developer contact</h2>
              <p className="muted contact-org">Need Systems</p>
            </div>
          </div>
          <dl className="contact-list">
            <div>
              <dt>Email</dt>
              <dd>
                <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
              </dd>
            </div>
            <div>
              <dt>GitHub</dt>
              <dd>
                <a href={GITHUB} target="_blank" rel="noopener noreferrer">
                  rahin4.github.io
                </a>
              </dd>
            </div>
          </dl>
          <a className="btn btn-primary contact-wide" href={`mailto:${EMAIL}?subject=Orbichron%20question`}>
            Send an email
          </a>
        </article>

        <article className="card contact-card">
          <p className="eyebrow">Product of Need Systems</p>
          <h2>About Need Systems</h2>
          <p>
            Need Systems builds Orbichron and other data products. Orbichron turns open data from the World Bank and
            Our World in Data into a fast map and chart tool that runs on a read-only data file.
          </p>
          <p className="muted">
            Every value keeps its source, license, and attribution. The code and design follow one rule: show the
            number, name the source, and keep the page quick.
          </p>
          <Link className="text-link" to="/sources">
            Read the sources and method →
          </Link>
        </article>
      </div>

      <section className="contact-topics" aria-label="What to write about">
        <article className="card contact-topic">
          <h3>Data questions</h3>
          <p className="muted">Ask about an indicator, a year, a source, or a coverage gap.</p>
        </article>
        <article className="card contact-topic">
          <h3>Bug reports</h3>
          <p className="muted">Tell us the page, the device, and what you expected to see.</p>
        </article>
        <article className="card contact-topic">
          <h3>Ideas and work with Need Systems</h3>
          <p className="muted">Suggest a new indicator, a feature, or a data project.</p>
        </article>
      </section>
    </div>
  );
}
