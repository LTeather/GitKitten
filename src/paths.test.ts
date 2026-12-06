import { describe, expect, it } from 'vitest';
import { displayPath } from './paths';
import { errorMessage } from './types';

describe('paths that are not UTF-8', () => {
  it('shows reserved characters as the bytes they stand for', () => {
    expect(displayPath('src/caf\u{10FEE9}\u{10FE80}.txt')).toBe('src/caf\\xE9\\x80.txt');
    expect(displayPath('src/café 🐈.txt')).toBe('src/café 🐈.txt');
    expect(errorMessage({ message: 'caf\u{10FEE9} changed' })).toBe('caf\\xE9 changed');
  });
});
