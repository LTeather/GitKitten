import { expect, it } from 'vitest';
import { SettingsStore } from './settingsStore';
import type { Settings } from './types';
const initial: Settings = {
  theme: 'system',
  accentColor: '#ad98ff',
  gitExecutable: 'git',
  githubClientId: '',
  recentRepositories: [],
};
it('serializes writes and merges independent settings against the latest saved state', async () => {
  const writes: Settings[] = [];
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const store = new SettingsStore(
    initial,
    async (settings) => {
      await wait;
      writes.push(settings);
    },
    () => {},
  );
  const first = store.update({ theme: 'light' });
  const second = store.update({ accentColor: '#ffffff' });
  const third = store.update({ recentRepositories: ['/repo'] });
  release();
  await Promise.all([first, second, third]);
  expect(writes[2]).toEqual({
    ...initial,
    theme: 'light',
    accentColor: '#ffffff',
    recentRepositories: ['/repo'],
  });
});
it('recovers after failed saves and never commits failed values', async () => {
  const writes: Settings[] = [];
  const store = new SettingsStore(
    initial,
    async (settings) => {
      if (settings.theme === 'light') throw new Error('write failed');
      writes.push(settings);
    },
    () => {},
  );
  await expect(store.update({ theme: 'light' })).rejects.toThrow('write failed');
  await store.update({ accentColor: '#3186f5' });
  expect(writes[0]).toEqual({ ...initial, accentColor: '#3186f5' });
});
