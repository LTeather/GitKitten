import { useState } from 'react';

interface Props {
  path: string;
  before: string | null;
  after: string | null;
}

function ImageSide({ source, label, path }: { source: string; label: string; path: string }) {
  const [size, setSize] = useState('');
  const [failed, setFailed] = useState(false);
  return (
    <figure className="image-side">
      <figcaption>{label}</figcaption>
      <div className="image-checkerboard">
        {failed ? (
          <p>Unable to decode this image.</p>
        ) : (
          <img
            src={source}
            alt={`${label}: ${path}`}
            onLoad={(event) =>
              setSize(`${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`)
            }
            onError={() => setFailed(true)}
          />
        )}
      </div>
      <small>{size}</small>
    </figure>
  );
}

export function ImageComparison({ path, before, after }: Props) {
  if (!before && !after)
    return <div className="empty-state">Image is unavailable at this revision.</div>;
  return (
    <div
      className={`image-comparison ${before && after ? 'two-images' : ''}`}
      aria-label="Image preview"
    >
      {before && (
        <ImageSide key={before} source={before} label={after ? 'Before' : 'Removed'} path={path} />
      )}
      {after && (
        <ImageSide key={after} source={after} label={before ? 'After' : 'Added'} path={path} />
      )}
    </div>
  );
}
