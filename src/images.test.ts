import { describe, expect, it } from 'vitest';
import {
  dataUrlBytes,
  formatBytes,
  rememberedImageMode,
  rememberImageMode,
  sizeDifference,
} from './images';

describe('image sizes', () => {
  it('measures the file inside a data URL', () => {
    for (const text of ['', 'c', 'ca', 'cat', 'cats'])
      expect(dataUrlBytes(`data:image/png;base64,${btoa(text)}`)).toBe(text.length);
  });
  it('formats sizes with sensible precision', () => {
    expect(formatBytes(812)).toBe('812 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(123_456)).toBe('121 KB');
    expect(formatBytes(1024 * 1024 - 1)).toBe('1 MB');
    expect(formatBytes(5.25 * 1024 * 1024)).toBe('5.25 MB');
  });
  it('describes growth, shrinkage and no change', () => {
    expect(sizeDifference(1024, 2560)).toBe('+1.5 KB (+150%)');
    expect(sizeDifference(2048, 1024)).toBe('−1 KB (−50%)');
    expect(sizeDifference(100_000, 100_001)).toBe('+1 B (<1%)');
    expect(sizeDifference(10, 10)).toBeNull();
  });
});

describe('image comparison mode', () => {
  it('remembers a known mode and falls back to 2-up', () => {
    const store = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    } as Storage;
    expect(rememberedImageMode()).toBe('two-up');
    rememberImageMode('onion');
    expect(rememberedImageMode()).toBe('onion');
    store.set('gitkitten.imageMode', '<script>');
    expect(rememberedImageMode()).toBe('two-up');
  });
});
