import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('persists bounded operation metadata without Git or hook output', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  const { recordActivity, clearActivity } = await import('./activity');
  await recordActivity(
    '/repo',
    'commit_selected',
    async () => 'hook output with sensitive information',
  );
  const failure = { message: 'remote credentials must not persist' };
  await expect(
    recordActivity('/repo', 'push', async () => {
      throw failure;
    }),
  ).rejects.toBe(failure);
  const saved = values.get('gitkitten.activity')!;
  expect(saved).not.toContain('sensitive');
  expect(saved).not.toContain('credentials');
  expect(JSON.parse(saved).map((entry: { state: string }) => entry.state)).toEqual([
    'failure',
    'success',
  ]);
  clearActivity();
  expect(JSON.parse(values.get('gitkitten.activity')!)).toEqual([]);
});

it('keeps browser sandbox activity in memory', async () => {
  const setItem = vi.fn();
  vi.stubGlobal('__GITKITTEN_SANDBOX__', true);
  vi.stubGlobal('localStorage', { getItem: vi.fn(), setItem });
  const { recordActivity } = await import('./activity');
  await recordActivity('/sandbox/demo', 'fetch', async () => 'Fetched');
  expect(setItem).not.toHaveBeenCalled();
});

it('omits saved background fetches while retaining user fetches', async () => {
  const saved = ['background fetch', 'background_fetch', 'fetch'].map((action, index) => ({
    id: String(index),
    at: '2026-12-06T12:00:00Z',
    path: '/repo',
    action,
    state: 'success',
    message: '',
  }));
  let value = JSON.stringify(saved);
  vi.stubGlobal('localStorage', {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next;
    },
  });
  const { recordActivity } = await import('./activity');
  await recordActivity('/repo', 'push', async () => 'Pushed');
  expect(JSON.parse(value).map((entry: { action: string }) => entry.action)).toEqual([
    'push',
    'fetch',
  ]);
});
