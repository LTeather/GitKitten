import { afterEach, expect, it, vi } from 'vitest';
import { AvatarLookup } from './avatars';

const cat = { oid: 'a', email: 'Cat@example.com' };
const dog = { oid: 'b', email: 'dog@example.com' };
afterEach(() => vi.useRealTimers());

it('looks up authors missing from the default branch from their own commit', async () => {
  const read = vi.fn(
    async (from?: string): Promise<Record<string, string>> =>
      from ? { 'dog@example.com': 'dog.png' } : { 'cat@example.com': 'cat.png' },
  );
  const lookup = new AvatarLookup(read);
  const changed = vi.fn();
  lookup.subscribe(changed);
  await lookup.want([cat, dog]);
  expect(read.mock.calls).toEqual([[undefined], ['b']]);
  expect(lookup.avatar(cat.email)).toBe('cat.png');
  expect(lookup.avatar(dog.email)).toBe('dog.png');
  expect(changed).toHaveBeenCalledTimes(2);
  await lookup.want([cat, dog]);
  expect(read).toHaveBeenCalledTimes(2);
});

it('asks once about authors without a GitHub account and never for private emails', async () => {
  const read = vi.fn(async () => ({}));
  const lookup = new AvatarLookup(read);
  const hidden = { oid: 'c', email: '42+cat@users.noreply.github.com' };
  await lookup.want([hidden]);
  expect(read).not.toHaveBeenCalled();
  expect(lookup.avatar(hidden.email)).toContain('/u/42?');
  await lookup.want([cat, { ...cat, oid: 'd' }]);
  expect(read).toHaveBeenCalledTimes(2);
  expect(lookup.avatar(cat.email)).toBeNull();
});

it('tries another commit when GitHub does not have one, up to a limit', async () => {
  const read = vi.fn(async (from?: string): Promise<Record<string, string>> => {
    if (from === 'a') throw { code: 'github_request', message: 'Not Found' };
    return from ? { 'cat@example.com': 'cat.png' } : {};
  });
  const lookup = new AvatarLookup(read);
  await lookup.want([cat, { ...cat, oid: 'd' }]);
  expect(lookup.avatar(cat.email)).toBe('cat.png');

  const none = vi.fn(async (from?: string): Promise<Record<string, string>> => {
    if (from) throw { code: 'github_request', message: 'Not Found' };
    return {};
  });
  await new AvatarLookup(none).want(['1', '2', '3', '4', '5'].map((oid) => ({ ...cat, oid })));
  expect(none).toHaveBeenCalledTimes(4);
});

it('waits after a network failure, then tries again', async () => {
  vi.useFakeTimers();
  const read = vi
    .fn<(from?: string) => Promise<Record<string, string>>>()
    .mockRejectedValueOnce({ code: 'network', message: 'offline' })
    .mockResolvedValue({ 'cat@example.com': 'cat.png' });
  const lookup = new AvatarLookup(read);
  await lookup.want([cat]);
  await lookup.want([cat]);
  expect(read).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60_000);
  await lookup.want([cat]);
  expect(lookup.avatar(cat.email)).toBe('cat.png');
});
