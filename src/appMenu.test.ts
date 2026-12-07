import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { menuActions } from './appMenu';

it('lists the same actions as the native menu', () => {
  const source = readFileSync('src-tauri/src/app_menu.rs', 'utf8');
  const native = [...source.matchAll(/^ {4}\("(\w+)",|= &\[\("(\w+)",/gm)].map((m) => m[1] ?? m[2]);
  expect(native.sort()).toEqual([...menuActions].sort());
});
