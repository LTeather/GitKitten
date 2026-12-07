import { afterEach, expect, it, vi } from 'vitest';
import { isSandboxAvatar } from './flag';

afterEach(() => vi.unstubAllGlobals());

it('accepts only bundled avatar paths while the sandbox is active', () => {
  const path = '/sandbox/avatars/demo-kitten.webp';
  expect(isSandboxAvatar(path)).toBe(false);
  vi.stubGlobal('__GITKITTEN_SANDBOX__', true);
  expect(isSandboxAvatar(path)).toBe(true);
  for (const url of [
    'https://example.com/avatar.webp',
    '//example.com/avatar.webp',
    '/sandbox/avatars/../other.webp',
    '/sandbox/avatars/unknown.webp',
    `${path}?redirect=1`,
  ])
    expect(isSandboxAvatar(url)).toBe(false);
});
