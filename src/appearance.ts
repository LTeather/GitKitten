import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { codeSizes } from './codeDisplay';
import { desktop } from './api';
import { inSandbox } from './sandbox/flag';
import type { Appearance } from './types';

export const DEFAULT_ACCENT = '#ad98ff';
export const accentPresets = [
  ['Default', DEFAULT_ACCENT],
  ['Blue', '#3186f5'],
  ['Green', '#00b89c'],
  ['Yellow', '#ffd43b'],
  ['Pink', '#f467b3'],
  ['Orange', '#ff795e'],
  ['Purple', '#a855f7'],
  ['White', '#ffffff'],
] as const;
/** Interface sizes, as percentages; Ctrl/⌘ with + and − steps through them. */
export const ZOOMS = [80, 90, 100, 110, 125, 150, 175] as const;
/** The next size up (1) or down (-1) from `zoom`, staying within the list. */
export function stepZoom(zoom: number | undefined, by: 1 | -1) {
  const at = ZOOMS.indexOf((zoom ?? 100) as (typeof ZOOMS)[number]);
  const from = at < 0 ? ZOOMS.indexOf(100) : at;
  return ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, from + by))];
}
export function normalizeAppearance(value: Partial<Appearance>): Appearance {
  return {
    theme: value.theme === 'light' || value.theme === 'dark' ? value.theme : 'system',
    accentColor: /^#[\da-f]{6}$/i.test(value.accentColor ?? '')
      ? value.accentColor!.toLowerCase()
      : DEFAULT_ACCENT,
    reducedMotion: typeof value.reducedMotion === 'boolean' ? value.reducedMotion : undefined,
    codeSize: codeSizes.some(([size]) => size === value.codeSize) ? value.codeSize : undefined,
    wrapLines: value.wrapLines === true,
    splitDiff: value.splitDiff === true,
    zoom: ZOOMS.some((zoom) => zoom === value.zoom) && value.zoom !== 100 ? value.zoom : undefined,
    density: value.density === 'compact' ? 'compact' : undefined,
  };
}
export function luminance(hex: string) {
  const rgb = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
export function accentTokens(hex: string, light: boolean) {
  // Keep the chosen fill, but make text/focus accents meet 4.5:1 against the surface.
  const lum = luminance(hex);
  const contrast =
    (lum + 0.05) / (luminance('#10151d') + 0.05) >= 4.5
      ? '#10151d'
      : 1.05 / (lum + 0.05) >= 4.5
        ? '#ffffff'
        : '#000000';
  let readable = hex;
  const surface = luminance(light ? '#ffffff' : '#171c26');
  if (light) return { fill: hex, text: darkenInOklab(hex, surface), contrast };
  for (let i = 0; i < 30; i++) {
    const lum = luminance(readable);
    if ((Math.max(lum, surface) + 0.05) / (Math.min(lum, surface) + 0.05) >= 4.5) break;
    readable =
      '#' +
      [1, 3, 5]
        .map((offset) => {
          const c = parseInt(readable.slice(offset, offset + 2), 16);
          return Math.round(c + ((light ? 0 : 255) - c) * 0.12)
            .toString(16)
            .padStart(2, '0');
        })
        .join('');
  }
  return { fill: hex, text: readable, contrast };
}
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/**
 * Lower an accent's OKLab lightness until it reads on a light surface. Mixing
 * towards black greys pastel accents out, while this keeps their hue and colourfulness.
 */
function darkenInOklab(hex: string, surface: number) {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const toHex = (lightness: number, scale: number) => {
    const a = A * scale;
    const bb = B * scale;
    const l3 = (lightness + 0.3963377774 * a + 0.2158037573 * bb) ** 3;
    const m3 = (lightness - 0.1055613458 * a - 0.0638541728 * bb) ** 3;
    const s3 = (lightness - 0.0894841775 * a - 1.291485548 * bb) ** 3;
    const rgb = [
      4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
      -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
      -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
    ];
    if (rgb.some((c) => c < -1e-4 || c > 1 + 1e-4)) return null;
    return (
      '#' +
      rgb
        .map((c) =>
          Math.round(toGamma(Math.min(1, Math.max(0, c))) * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    );
  };
  for (let lightness = L; lightness > 0; lightness -= 0.01) {
    // Reduce chroma only as far as needed to stay inside sRGB.
    let candidate: string | null = null;
    for (let scale = 1; !candidate && scale >= 0; scale -= 0.05) {
      candidate = toHex(lightness, Math.max(0, scale));
    }
    if (!candidate) continue;
    const lum = luminance(candidate);
    if ((Math.max(lum, surface) + 0.05) / (Math.min(lum, surface) + 0.05) >= 4.5) return candidate;
  }
  return '#000000';
}

const reducedMotionQuery = () => window.matchMedia('(prefers-reduced-motion: reduce)');
function watchReducedMotion(changed: () => void) {
  const media = reducedMotionQuery();
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
}
/** Whether motion is reduced: the saved choice, or else the system's. */
export function useReducedMotion({ reducedMotion }: Appearance) {
  const system = useSyncExternalStore(watchReducedMotion, () => reducedMotionQuery().matches);
  return reducedMotion ?? system;
}

/** Change how the page looks with a crossfade, where the webview can. */
function crossfade(update: () => void) {
  if (
    !document.startViewTransition ||
    document.hidden ||
    document.documentElement.dataset.motion === 'reduced'
  )
    return update();
  // Rejected when it is skipped; the update still happens.
  document.startViewTransition(update).ready.catch(() => undefined);
}

export function useAppearance(appearance: Appearance) {
  const latest = useRef(() => {});
  const reduced = useReducedMotion(appearance);
  // Before the first paint, so nothing starts moving; _motion.scss reads it.
  useLayoutEffect(() => {
    document.documentElement.dataset.motion = reduced ? 'reduced' : 'full';
  }, [reduced]);
  // The desktop webview zooms like a browser, so layout and pointer positions agree;
  // the browser preview scales the page instead.
  const zoom = (appearance.zoom ?? 100) / 100;
  useLayoutEffect(() => {
    if (desktop && !inSandbox()) {
      // Zoom is only a preference: a webview that cannot be reached never stops the app.
      try {
        void getCurrentWebview()
          .setZoom(zoom)
          .catch(() => undefined);
      } catch {
        // getCurrentWebview throws at once when the window metadata is missing.
      }
    } else document.documentElement.style.zoom = zoom === 1 ? '' : String(zoom);
  }, [zoom]);
  useLayoutEffect(() => {
    document.documentElement.dataset.density = appearance.density ?? 'comfortable';
  }, [appearance.density]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const isLight = () =>
      appearance.theme === 'light' || (appearance.theme === 'system' && !media.matches);
    const update = () => {
      const light = isLight();
      const root = document.documentElement;
      const nextTheme = light ? 'light' : 'dark';
      const themeChanged = root.dataset.theme !== nextTheme;
      root.dataset.theme = nextTheme;
      if (themeChanged) window.dispatchEvent(new Event('gitkitten-theme-change'));
      root.style.colorScheme = light ? 'light' : 'dark';
      const tokens = accentTokens(appearance.accentColor, light);
      root.style.setProperty('--accent-fill', tokens.fill);
      root.style.setProperty('--accent', tokens.text);
      root.style.setProperty('--accent-contrast', tokens.contrast);
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', light ? '#f5f7fb' : '#11151d');
    };
    latest.current = update;
    const apply = () => {
      const { theme } = document.documentElement.dataset;
      // A crossfade starts a moment later, when the appearance may have changed again.
      if (theme && theme !== (isLight() ? 'light' : 'dark')) crossfade(() => latest.current());
      else update();
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [appearance.theme, appearance.accentColor]);
}
