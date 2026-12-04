import { beforeEach, describe, expect, it } from 'vitest';
import { loadView, saveView } from './session';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  } as Storage;
});

describe('repository views', () => {
  it('round-trips a view per repository', () => {
    const view = {
      reference: 'refs/heads/x',
      panel: 'github',
      commit: 'abc',
      pullRequest: 4,
    } as const;
    saveView('/a', view);
    saveView('/b', { reference: '', panel: 'changes', commit: null, pullRequest: null });
    expect(loadView('/a')).toEqual(view);
    expect(loadView('/missing')).toBeNull();
  });

  it('ignores corrupt storage and keeps only recent repositories', () => {
    store.set('gitkitten.views', 'not json');
    expect(loadView('/a')).toBeNull();
    for (let index = 0; index < 25; index++)
      saveView(`/r${index}`, { reference: '', panel: 'changes', commit: null, pullRequest: null });
    expect(loadView('/r24')).not.toBeNull();
    expect(loadView('/r0')).toBeNull();
  });

  it('sanitises unexpected values', () => {
    store.set('gitkitten.views', JSON.stringify({ '/a': { panel: 'x', pullRequest: 'y' } }));
    expect(loadView('/a')).toEqual({
      reference: '',
      panel: 'changes',
      commit: null,
      pullRequest: null,
    });
  });
});
