import { afterEach, expect, it, vi } from 'vitest';
import { crashDetails, takePlainStart } from './components/CrashScreen';

afterEach(() => vi.unstubAllGlobals());

it('describes a crash once, with or without a stack', () => {
  vi.stubGlobal('__APP_VERSION__', '9.9.9');
  const error = new Error('No cats');
  error.stack = 'Error: No cats\n    at Board';
  const chromium = crashDetails(error, '\n    at Panel');
  expect(chromium).toMatch(/^GitKitten 9\.9\.9\n/);
  expect(chromium.match(/No cats/g)).toHaveLength(1);
  expect(chromium).toContain('Shown in:\nat Panel');
  error.stack = 'Board@app.js:1';
  expect(crashDetails(error)).toContain('Error: No cats\nBoard@app.js:1');
  expect(crashDetails('thrown text')).toContain('Error: thrown text');
});
it('starts without the repository only once', () => {
  const stored = new Map([['gitkitten.plainStart', 'true']]);
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    removeItem: (key: string) => stored.delete(key),
  });
  expect([takePlainStart(), takePlainStart()]).toEqual([true, false]);
});
