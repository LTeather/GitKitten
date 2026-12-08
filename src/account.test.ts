import { beforeEach, expect, it } from 'vitest';
import { loadAccount, needsSignIn, saveAccount } from './account';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  } as Storage;
});

it('remembers and forgets the account', () => {
  const account = {
    login: 'kitten',
    id: 42,
    name: 'Kit',
    avatarUrl: 'https://avatars.githubusercontent.com/u/42',
  };
  saveAccount(account);
  expect(loadAccount()).toEqual(account);
  saveAccount(null);
  expect(loadAccount()).toBeNull();
});

it('ignores damaged storage and unknown avatar addresses', () => {
  for (const value of ['not json', '[]', '{"login":7}', '{"login":""}']) {
    store.set('gitkitten.account', value);
    expect(loadAccount(), value).toBeNull();
  }
  store.set('gitkitten.account', '{"login":"kitten","avatarUrl":"https://evil.example/a.png"}');
  expect(loadAccount()).toMatchObject({ login: 'kitten', avatarUrl: null });
});

it('asks to sign in again only when the session is gone', () => {
  for (const code of ['github_signed_out', 'github_expired', 'credential_vault'])
    expect(needsSignIn({ code }), code).toBe(true);
  for (const code of ['network', 'github_request', 'github_response', 'github_rate_limit'])
    expect(needsSignIn({ code }), code).toBe(false);
  expect(needsSignIn(null)).toBe(false);
});
