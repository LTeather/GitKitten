import { describe, expect, it } from 'vitest';
import { fileStatus } from './components/FileStatusIcon';
import { totalLines } from './components/LineCounts';

const file = (index: string, worktree = ' ', originalPath: string | null = null) => ({
  path: 'a.ts',
  originalPath,
  index,
  worktree,
});

describe('fileStatus', () => {
  it('reads the status from either column', () => {
    expect(fileStatus(file('M')).label).toBe('Modified');
    expect(fileStatus(file(' ', 'D')).kind).toBe('removed');
    expect(fileStatus(file('?', '?')).label).toBe('New');
    expect(fileStatus(file('A'))).toEqual({ kind: 'added', label: 'New' });
    expect(fileStatus(file('R', ' ', 'b.ts')).label).toBe('Renamed');
    expect(fileStatus(file('U', 'U')).kind).toBe('conflict');
  });
});

describe('totalLines', () => {
  it('sums counted files and skips binary ones', () => {
    expect(
      totalLines([{ additions: 3, deletions: 1 }, {}, { additions: 2, deletions: 0 }]),
    ).toEqual({
      additions: 5,
      deletions: 1,
    });
    expect(totalLines([{}])).toEqual({});
  });
});
