import { expect, it } from 'vitest';
import { emptyTrail, record, step, type Place } from './visits';

const place = (commit: string | null, path?: string, additions = 0): Place => ({
  reference: '',
  historyFile: '',
  loaded: 250,
  commit,
  comparing: null,
  file: path
    ? {
        file: { path, originalPath: null, index: 'M', worktree: ' ', additions, deletions: 0 },
        source: 'commit',
        oid: commit ?? undefined,
      }
    : null,
  blame: null,
});
const any = () => true;

it('goes back and forward, and drops what was ahead after a new place', () => {
  let trail = [place(null), place('a'), place('a', 'cat.ts')].reduce(record, emptyTrail);
  expect(trail.at).toBe(2);
  expect(step(trail, 1, any)).toBe(-1);
  trail = { ...trail, at: step(trail, -1, any) };
  expect(trail.places[trail.at].file).toBeNull();
  expect(step(trail, 1, any)).toBe(2);
  trail = record(trail, place('b'));
  expect(trail.places.map((item) => item.commit)).toEqual([null, 'a', 'b']);
  expect(step(emptyTrail, -1, any)).toBe(-1);
});

it('counts a refreshed file as the same place and keeps a bounded trail', () => {
  const trail = record(emptyTrail, place('a', 'cat.ts', 1));
  expect(record(trail, place('a', 'cat.ts', 9))).toBe(trail);
  let long = emptyTrail;
  for (let i = 0; i < 80; i++) long = record(long, place(String(i)));
  expect([long.places.length, long.at, long.places[0].commit]).toEqual([50, 49, '30']);
});

it('skips places that are gone or look like the current one', () => {
  const trail = ['a', 'b', 'gone', 'b'].map((oid) => place(oid)).reduce(record, emptyTrail);
  expect(step(trail, -1, (item) => item.commit !== 'gone')).toBe(0);
});
