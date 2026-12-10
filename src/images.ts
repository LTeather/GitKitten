/** Size in bytes of the file held in a base64 data URL. */
export function dataUrlBytes(url: string): number {
  const data = url.slice(url.indexOf(',') + 1);
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return (data.length / 4) * 3 - padding;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kilobytes = bytes / 1024;
  // Values that would round up to 1024 KB read better as 1 MB.
  const [value, unit] = Math.round(kilobytes) < 1024 ? [kilobytes, 'KB'] : [kilobytes / 1024, 'MB'];
  return `${value < 10 ? Number(value.toFixed(2)) : value < 100 ? Number(value.toFixed(1)) : Math.round(value)} ${unit}`;
}

/** How a changed file's size moved, such as `+1.2 KB (+14%)`; null when equal. */
export function sizeDifference(before: number, after: number): string | null {
  if (before === after) return null;
  const sign = after > before ? '+' : '−';
  const size = `${sign}${formatBytes(Math.abs(after - before))}`;
  if (!before) return size;
  const percent = Math.round((Math.abs(after - before) / before) * 100);
  return `${size} (${percent ? `${sign}${percent}` : '<1'}%)`;
}

/** Ways to compare a changed image, as GitHub shows them. */
export const IMAGE_MODES = ['two-up', 'swipe', 'onion', 'difference'] as const;
export type ImageMode = (typeof IMAGE_MODES)[number];

const MODE_KEY = 'gitkitten.imageMode';
/** The comparison last chosen on this device; 2-up at first or when unreadable. */
export function rememberedImageMode(): ImageMode {
  try {
    const stored = localStorage.getItem(MODE_KEY);
    return IMAGE_MODES.find((mode) => mode === stored) ?? 'two-up';
  } catch {
    return 'two-up';
  }
}
export function rememberImageMode(mode: ImageMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Storage may be full or unavailable; the choice then lasts until the view closes.
  }
}
