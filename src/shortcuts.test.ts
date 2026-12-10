import { describe, expect, it } from 'vitest';
import { matchesShortcut, shortcutKeys } from './shortcuts';

const key = (overrides: Partial<KeyboardEvent> = {}) =>
  ({
    key: 'p',
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
    ...overrides,
  }) as KeyboardEvent;

describe('keyboard shortcut matching', () => {
  it('supports Control and Command with exact shift modifiers', () => {
    expect(matchesShortcut(key(), 'push')).toBe(true);
    expect(matchesShortcut(key({ ctrlKey: false, metaKey: true }), 'push')).toBe(true);
    expect(matchesShortcut(key({ key: 'P', shiftKey: true }), 'pull')).toBe(true);
    expect(matchesShortcut(key({ shiftKey: true }), 'push')).toBe(false);
    expect(matchesShortcut(key(), 'pull')).toBe(false);
    expect(matchesShortcut(key({ ctrlKey: false }), 'push')).toBe(false);
  });
  it('ignores repeats, composition, handled events and Alt combinations', () => {
    for (const overrides of [
      { repeat: true },
      { isComposing: true },
      { defaultPrevented: true },
      { altKey: true },
    ]) {
      expect(matchesShortcut(key(overrides), 'push')).toBe(false);
    }
  });
  it('matches digits by position and Alt shortcuts without Control', () => {
    expect(matchesShortcut(key({ key: '1' }), 'changes')).toBe(true);
    expect(matchesShortcut(key({ key: '&', code: 'Digit1' }), 'changes')).toBe(true);
    const alt = { key: 'ArrowDown', ctrlKey: false, altKey: true };
    expect(matchesShortcut(key(alt), 'nextChange')).toBe(true);
    expect(matchesShortcut(key({ ...alt, shiftKey: true }), 'nextChange')).toBe(false);
    expect(matchesShortcut(key({ ...alt, shiftKey: true }), 'nextFile')).toBe(true);
    expect(matchesShortcut(key({ ...alt, ctrlKey: true }), 'nextChange')).toBe(false);
  });
});

describe('shortcut key labels', () => {
  it('keeps a plus key whole and splits keys joined by plus', () => {
    expect(shortcutKeys('zoomIn').slice(1)).toEqual(['+']);
    expect(shortcutKeys('pull').slice(1)).toEqual(['Shift', 'P']);
  });
});
