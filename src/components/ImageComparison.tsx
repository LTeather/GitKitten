import { useState } from 'react';
import { dataUrlBytes, formatBytes, sizeDifference } from '../images';
import { displayPath } from '../paths';

interface Props {
  path: string;
  before: string | null;
  after: string | null;
}

function ImageSide({
  source,
  label,
  path,
  kind,
}: {
  source: string;
  label: string;
  path: string;
  kind: 'removed' | 'added';
}) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);
  return (
    <figure className={`image-side ${kind}`}>
      <figcaption>{label}</figcaption>
      <div className="image-checkerboard">
        {failed ? (
          <p>Unable to decode this image.</p>
        ) : (
          <img
            src={source}
            alt={`${label}: ${displayPath(path)}`}
            onLoad={(event) =>
              setSize({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })
            }
            onError={() => setFailed(true)}
          />
        )}
      </div>
      <small>
        {size && (
          <>
            <span>
              <b>W:</b> {size.width}px
            </span>
            <span>
              <b>H:</b> {size.height}px
            </span>
          </>
        )}
        <span>
          <b>Size:</b> {formatBytes(dataUrlBytes(source))}
        </span>
      </small>
    </figure>
  );
}

export function ImageComparison({ path, before, after }: Props) {
  if (!before && !after)
    return <div className="empty-state">Image is unavailable at this revision.</div>;
  const difference =
    before && after ? sizeDifference(dataUrlBytes(before), dataUrlBytes(after)) : null;
  return (
    <div
      className={`image-comparison ${before && after ? 'two-images' : ''}`}
      aria-label="Image preview"
    >
      {before && (
        <ImageSide
          key={before}
          source={before}
          label={after ? 'Before' : 'Removed'}
          path={path}
          kind="removed"
        />
      )}
      {after && (
        <ImageSide
          key={after}
          source={after}
          label={before ? 'After' : 'Added'}
          path={path}
          kind="added"
        />
      )}
      {before && after && (
        <p className="image-difference">
          Diff:{' '}
          {difference ? (
            <span className={difference.startsWith('+') ? 'file-added' : 'file-removed'}>
              {difference}
            </span>
          ) : (
            'No size difference'
          )}
        </p>
      )}
    </div>
  );
}
