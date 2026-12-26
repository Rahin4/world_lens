import type { SourceRef } from '../api/client';

/** CC BY 4.0 attribution line shown next to every chart, table, and download. */
export function Attribution({ source, prefix = 'Source' }: { source: SourceRef; prefix?: string }) {
  return (
    <p className="attribution">
      {prefix}:{' '}
      {source.homepage ? (
        <a href={source.homepage} target="_blank" rel="noopener noreferrer">
          {source.name}
        </a>
      ) : (
        source.name
      )}
      . {source.attribution_text}{' '}
      {source.terms_url ? (
        <a href={source.terms_url} target="_blank" rel="noopener noreferrer">
          License terms
        </a>
      ) : null}
    </p>
  );
}
