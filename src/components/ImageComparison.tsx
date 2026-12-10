import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  dataUrlBytes,
  formatBytes,
  IMAGE_MODES,
  rememberedImageMode,
  rememberImageMode,
  sizeDifference,
  type ImageMode,
} from '../images';
import { displayPath } from '../paths';

interface Props {
  path: string;
  before: string | null;
  after: string | null;
}

interface Size {
  width: number;
  height: number;
}
/** An image's natural size once it has loaded, or `failed` when it cannot be decoded. */
function useImageSize(source: string | null): Size | 'failed' | null {
  const [size, setSize] = useState<{ source: string | null; value: Size | 'failed' | null }>({
    source,
    value: null,
  });
  useEffect(() => {
    if (!source) return;
    let current = true;
    const image = new Image();
    image.onload = () =>
      current &&
      setSize({ source, value: { width: image.naturalWidth, height: image.naturalHeight } });
    image.onerror = () => current && setSize({ source, value: 'failed' });
    image.src = source;
    return () => {
      current = false;
    };
  }, [source]);
  return size.source === source ? size.value : null;
}

function Facts({ source, size }: { source: string; size: Size | 'failed' | null }) {
  return (
    <small>
      {size && size !== 'failed' && (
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
  );
}

function ImageSide({
  source,
  size,
  label,
  path,
  kind,
}: {
  source: string;
  size: Size | 'failed' | null;
  label: string;
  path: string;
  kind: 'removed' | 'added';
}) {
  return (
    <figure className={`image-side ${kind}`}>
      <figcaption>{label}</figcaption>
      <div className="image-checkerboard">
        {size === 'failed' ? (
          <p>Unable to decode this image.</p>
        ) : (
          <img src={source} alt={`${label}: ${displayPath(path)}`} />
        )}
      </div>
      <Facts source={source} size={size} />
    </figure>
  );
}

const MODE_LABELS: Record<ImageMode, string> = {
  'two-up': '2-up',
  swipe: 'Swipe',
  onion: 'Onion skin',
  difference: 'Difference',
};
const MODE_HINTS: Record<ImageMode, string> = {
  'two-up': 'Show both images side by side',
  swipe: 'Drag across the image to reveal one version over the other',
  onion: 'Fade from the old image to the new one',
  difference: 'Show only the pixels that changed; unchanged areas are black',
};

/**
 * Both images in one frame, top-left aligned at their own scale, so a pixel of
 * one sits over the same pixel of the other: for swipe, onion skin and difference.
 */
function ImageStack({
  mode,
  path,
  before,
  after,
  beforeSize,
  afterSize,
}: {
  mode: Exclude<ImageMode, 'two-up'>;
  path: string;
  before: string;
  after: string;
  beforeSize: Size;
  afterSize: Size;
}) {
  const [swipe, setSwipe] = useState(50);
  const [opacity, setOpacity] = useState(50);
  const dragging = useRef(false);
  const width = Math.max(beforeSize.width, afterSize.width);
  const height = Math.max(beforeSize.height, afterSize.height);
  const place = (size: Size) => ({
    width: `${(size.width / width) * 100}%`,
    height: `${(size.height / height) * 100}%`,
  });
  const swipeTo = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setSwipe(
      Math.round(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * 1000) / 10,
    );
  };
  return (
    <div
      className={`image-stack-view ${mode}`}
      style={{
        ['--image-ratio' as string]: width / height,
        ['--image-width' as string]: `${width}px`,
      }}
    >
      {mode === 'swipe' && (
        <div className="image-stack-captions" aria-hidden="true">
          <span className="removed">Before</span>
          <span className="added">After</span>
        </div>
      )}
      <div
        className="image-stack"
        {...(mode === 'swipe' && {
          onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
            if (event.button !== 0) return;
            dragging.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            swipeTo(event);
          },
          onPointerMove: (event: PointerEvent<HTMLDivElement>) =>
            dragging.current && swipeTo(event),
          onPointerUp: () => (dragging.current = false),
          onPointerCancel: () => (dragging.current = false),
        })}
      >
        <img src={before} alt={`Before: ${displayPath(path)}`} style={place(beforeSize)} />
        <img
          className="image-stack-after"
          src={after}
          alt={`After: ${displayPath(path)}`}
          style={{
            ...place(afterSize),
            ...(mode === 'swipe' && { clipPath: `inset(0 0 0 ${swipe}%)` }),
            ...(mode === 'onion' && { opacity: opacity / 100 }),
          }}
        />
        {mode === 'swipe' && (
          <span className="image-swipe-handle" style={{ left: `${swipe}%` }} aria-hidden="true" />
        )}
      </div>
      {mode === 'swipe' && (
        <input
          type="range"
          className="image-slider"
          min={0}
          max={100}
          step={0.1}
          value={swipe}
          aria-label="Swipe position: before on the left, after on the right"
          onChange={(event) => setSwipe(Number(event.target.value))}
        />
      )}
      {mode === 'onion' && (
        <label className="image-onion">
          <span className="removed">Before</span>
          <input
            type="range"
            className="image-slider"
            min={0}
            max={100}
            value={opacity}
            aria-label="Opacity of the new image"
            onChange={(event) => setOpacity(Number(event.target.value))}
          />
          <span className="added">After</span>
        </label>
      )}
    </div>
  );
}

export function ImageComparison({ path, before, after }: Props) {
  const beforeSize = useImageSize(before);
  const afterSize = useImageSize(after);
  const [mode, setMode] = useState<ImageMode>(rememberedImageMode);
  if (!before && !after)
    return <div className="empty-state">Image is unavailable at this revision.</div>;
  if (!before || !after) {
    const source = (before ?? after)!;
    return (
      <div className="image-comparison" aria-label="Image preview">
        <ImageSide
          source={source}
          size={before ? beforeSize : afterSize}
          label={before ? 'Removed' : 'New'}
          path={path}
          kind={before ? 'removed' : 'added'}
        />
      </div>
    );
  }
  const difference = sizeDifference(dataUrlBytes(before), dataUrlBytes(after));
  const decoded =
    beforeSize && beforeSize !== 'failed' && afterSize && afterSize !== 'failed'
      ? { beforeSize, afterSize }
      : null;
  // Stacked views need both sizes; until then, or if either cannot be decoded, show both.
  const failed = beforeSize === 'failed' || afterSize === 'failed';
  const shown = mode === 'two-up' || failed ? 'two-up' : mode;
  return (
    <div className="image-comparison two-images" aria-label="Image preview">
      <div className="layout-switch image-modes" role="group" aria-label="Compare images">
        {IMAGE_MODES.map((value) => (
          <button
            key={value}
            aria-pressed={shown === value}
            disabled={failed && value !== 'two-up'}
            data-tooltip={MODE_HINTS[value]}
            onClick={() => {
              setMode(value);
              rememberImageMode(value);
            }}
          >
            {MODE_LABELS[value]}
          </button>
        ))}
      </div>
      {shown === 'two-up' ? (
        <div className="image-pair">
          <ImageSide
            key={before}
            source={before}
            size={beforeSize}
            label="Before"
            path={path}
            kind="removed"
          />
          <ImageSide
            key={after}
            source={after}
            size={afterSize}
            label="After"
            path={path}
            kind="added"
          />
        </div>
      ) : decoded ? (
        <>
          <ImageStack mode={shown} path={path} before={before} after={after} {...decoded} />
          <div className="image-facts">
            <div className="image-side removed">
              <span className="image-facts-label">Before</span>
              <Facts source={before} size={beforeSize} />
            </div>
            <div className="image-side added">
              <span className="image-facts-label">After</span>
              <Facts source={after} size={afterSize} />
            </div>
          </div>
        </>
      ) : (
        <div className="empty-state loading-message">Loading images…</div>
      )}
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
    </div>
  );
}
