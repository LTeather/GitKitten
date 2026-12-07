import { describe, expect, it } from 'vitest';
import {
  accentPresets,
  accentTokens,
  DEFAULT_ACCENT,
  luminance,
  normalizeAppearance,
} from './appearance';

describe('appearance preferences', () => {
  it('defaults old settings and normalizes custom colours', () => {
    expect(normalizeAppearance({})).toEqual({
      theme: 'system',
      accentColor: DEFAULT_ACCENT,
      wrapLines: false,
    });
    expect(normalizeAppearance({ theme: 'dark', accentColor: '#ABCDEF' })).toEqual({
      theme: 'dark',
      accentColor: '#abcdef',
      wrapLines: false,
    });
    expect(normalizeAppearance({ codeSize: 13, wrapLines: true })).toMatchObject({
      codeSize: 13,
      wrapLines: true,
    });
    expect(normalizeAppearance({ codeSize: 400 }).codeSize).toBeUndefined();
    expect(normalizeAppearance({ reducedMotion: false }).reducedMotion).toBe(false);
    expect(normalizeAppearance({ accentColor: 'red' }).accentColor).toBe(DEFAULT_ACCENT);
  });
  it('keeps chosen fills with readable text accents and button labels in either theme', () => {
    for (const color of [
      ...accentPresets.map(([, value]) => value),
      '#000000',
      '#123456',
      '#777777',
    ]) {
      for (const light of [false, true]) {
        const tokens = accentTokens(color, light);
        expect(tokens.fill).toBe(color);
        const ratio = (a: string, b: string) =>
          (Math.max(luminance(a), luminance(b)) + 0.05) /
          (Math.min(luminance(a), luminance(b)) + 0.05);
        expect(ratio(color, tokens.contrast)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(tokens.text, light ? '#ffffff' : '#171c26')).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
