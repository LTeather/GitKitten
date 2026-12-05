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
