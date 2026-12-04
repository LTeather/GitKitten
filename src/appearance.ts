import { useEffect } from 'react';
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
export function normalizeAppearance(value: Partial<Appearance>): Appearance {
  return {
    theme: value.theme === 'light' || value.theme === 'dark' ? value.theme : 'system',
    accentColor: /^#[\da-f]{6}$/i.test(value.accentColor ?? '')
      ? value.accentColor!.toLowerCase()
      : DEFAULT_ACCENT,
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
export function useAppearance(appearance: Appearance) {
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const light =
        appearance.theme === 'light' || (appearance.theme === 'system' && !media.matches);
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
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [appearance.theme, appearance.accentColor]);
}
