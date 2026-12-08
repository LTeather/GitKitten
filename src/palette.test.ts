import { expect, it } from 'vitest';
import { menuActions } from './appMenu';
import { paletteActions, searchPalette, type PaletteItem } from './palette';

const item = (label: string, extra: Partial<PaletteItem> = {}): PaletteItem => ({
  id: label,
  kind: 'action',
  label,
  run: () => undefined,
  ...extra,
});
const search = (items: PaletteItem[], query: string) =>
  searchPalette(items, query).map((found) => found.label);

it('describes every menu action except opening the palette itself', () => {
  expect(menuActions.filter((action) => !paletteActions[action])).toEqual(['palette']);
});

it('matches every word, the best first, then initials and other words', () => {
  const items = [
    item('Undo last operation…'),
    item('Show repository', { words: 'branches' }),
    item('New branch…', { words: 'create' }),
    item('feature/new-menu', { kind: 'branch' }),
  ];
  expect(search(items, '')).toHaveLength(4);
  expect(search(items, 'new')).toEqual(['New branch…', 'feature/new-menu']);
  expect(search(items, 'branch NEW')).toEqual(['New branch…']);
  expect(search(items, 'nb')).toEqual(['New branch…']);
  expect(search(items, 'fnm')).toEqual(['feature/new-menu']);
  expect(search(items, 'create')).toEqual(['New branch…']);
  expect(search(items, 'xyz')).toEqual([]);
});

it('bounds its work and results', () => {
  const items = Array.from({ length: 500 }, (_, i) => item('a'.repeat(200) + i));
  expect(searchPalette(items, `${'a'.repeat(5000)}b`)).toHaveLength(60);
});
