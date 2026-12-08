/** Bundled fictional people; the sandbox never requests external avatars. */
const people = [
  { login: 'demo-kitten', email: 'demo-kitten@example.com' },
  { login: 'tabby-reviewer', email: 'tabby@example.com' },
  { login: 'calico-ops', email: 'calico-ops@example.com' },
];

export function sampleAvatar(identity: string): string | null {
  const key = identity.toLowerCase();
  const person = people.find(({ login, email }) => key === login || key === email);
  return person ? `/sandbox/avatars/${person.login}.webp` : null;
}

/** The account that uses this commit email. */
export const sampleLogin = (email: string) =>
  people.find((person) => person.email === email.toLowerCase())?.login ?? null;

export function sampleUser(login: string) {
  return { login, avatar_url: sampleAvatar(login) };
}
