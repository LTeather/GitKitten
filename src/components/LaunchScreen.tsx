import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Spinner } from './Spinner';

/** How long the launch screen takes to fade into the loaded app; matches --motion-slow. */
export const LAUNCH_FADE_MS = 280;

interface Props {
  /** True while the app is still finding what to show. */
  active: boolean;
  label: string;
}

/**
 * Covers the app while it starts, then fades to reveal it. It renders outside the
 * app shell, which stays inert underneath until loading finishes.
 */
export function LaunchScreen({ active, label }: Props) {
  const [mounted, setMounted] = useState(active);
  useEffect(() => {
    if (active) return setMounted(true);
    const timer = window.setTimeout(() => setMounted(false), LAUNCH_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [active]);
  if (!mounted) return null;
  return createPortal(
    <div
      className={`launch-screen${active ? '' : ' launch-screen-done'}`}
      role={active ? 'status' : undefined}
      aria-hidden={!active || undefined}
    >
      <img
        className="launch-wordmark launch-wordmark-dark"
        src="/brand/gitkitten-wordmark-dark.png"
        alt="GitKitten"
      />
      <img
        className="launch-wordmark launch-wordmark-light"
        src="/brand/gitkitten-wordmark-light.png"
        alt="GitKitten"
      />
      <p>
        <Spinner size={16} />
        {label}
      </p>
    </div>,
    document.body,
  );
}
