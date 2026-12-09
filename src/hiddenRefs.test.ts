import { describe, expect, it } from 'vitest';
import { isHidden, parseHidden, validHidden } from './hiddenRefs';

describe('hidden references', () => {
  it('accepts full names and whole remotes only', () => {
    expect(validHidden('refs/heads/feature/a')).toBe(true);
    expect(validHidden('refs/remotes/origin/*')).toBe(true);
    expect(validHidden('refs/tags/v1.0')).toBe(true);
    for (const name of ['feature/a', 'refs/heads/*', 'refs/remotes/a/b/*', 'refs/heads/a..b'])
      expect(validHidden(name)).toBe(false);
  });
  it('reads stored names, dropping anything malformed', () => {
    expect(
      parseHidden(
        JSON.stringify({
          '/repo': ['refs/heads/a', 'refs/heads/a', 'bad', 3],
          '/other': 'refs/heads/b',
        }),
      ),
    ).toEqual({ '/repo': ['refs/heads/a'] });
    expect(parseHidden('not json')).toEqual({});
  });
  it('covers a remote branch through its whole remote', () => {
    const names = ['refs/heads/a', 'refs/remotes/origin/*'];
    expect(isHidden(names, 'refs/heads/a')).toBe(true);
    expect(isHidden(names, 'refs/remotes/origin/main')).toBe(true);
    expect(isHidden(names, 'refs/remotes/upstream/main')).toBe(false);
    expect(isHidden(names, 'refs/heads/ab')).toBe(false);
  });
});
