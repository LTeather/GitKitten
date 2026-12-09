// How a repository writes its commit messages, read from its history, and the
// sign-off choice remembered for it on this device.
import type { Commit } from './types';

/** `type(scope)!: subject`, as Conventional Commits writes it. */
const CONVENTIONAL = /^([a-z]+)(?:\(([^()\s]+)\))?!?: \S/;
/** How many recent commits are looked at. */
const SAMPLE = 60;
/** Types offered even before the history has used them, in their usual order. */
const COMMON = ['feat', 'fix', 'docs', 'refactor', 'test', 'chore', 'perf', 'build', 'ci', 'style'];

export interface Conventions {
  /** Types in use, most used first. */
  types: string[];
  /** Scopes in use, most used first. */
  scopes: string[];
}

const byUse = (counts: Map<string, number>) =>
  [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);

/**
 * The repository's commit types and scopes, when most of its recent commits (not
 * merges) follow Conventional Commits; null when they do not.
 */
export function conventions(commits: Commit[]): Conventions | null {
  const recent = commits.filter((commit) => commit.parents.length <= 1).slice(0, SAMPLE);
  const types = new Map<string, number>();
  const scopes = new Map<string, number>();
  let matching = 0;
  for (const commit of recent) {
    const found = CONVENTIONAL.exec(commit.subject);
    if (!found) continue;
    matching++;
    types.set(found[1], (types.get(found[1]) ?? 0) + 1);
    if (found[2]) scopes.set(found[2], (scopes.get(found[2]) ?? 0) + 1);
  }
  if (matching < 5 || matching < recent.length * 0.6) return null;
  const used = byUse(types);
  return {
    types: [...used, ...COMMON.filter((type) => !used.includes(type))],
    scopes: byUse(scopes),
  };
}

/** Whether a summary already starts with a type. */
export const hasType = (summary: string) => /^[a-z]+(?:\([^()]*\))?!?:/.test(summary);

/**
 * A scope the repository already uses that names a folder or file every chosen
 * path goes through, such as `sandbox` for `src/sandbox/repo.ts`.
 */
export function suggestedScope(scopes: string[], paths: string[]): string | null {
  if (!paths.length) return null;
  const parts = paths.map(
    (path) =>
      new Set(
        path
          .toLowerCase()
          .split('/')
          .map((part) => part.replace(/\.[^.]*$/, '')),
      ),
  );
  return scopes.find((scope) => parts.every((set) => set.has(scope.toLowerCase()))) ?? null;
}

/** The summary with `type(scope): ` in front, replacing a type already there. */
export function withType(summary: string, type: string, scope: string | null) {
  const rest = summary.replace(/^[a-z]+(?:\([^()]*\))?!?:\s*/, '');
  return `${type}${scope ? `(${scope})` : ''}: ${rest}`;
}

const SIGN_OFF_KEY = 'gitkitten.sign-off';
const SIGN_OFF_LIMIT = 50;
function signOffRoots(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SIGN_OFF_KEY) || '[]');
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string').slice(-SIGN_OFF_LIMIT)
      : [];
  } catch {
    return [];
  }
}
/** Whether commits in this repository get a Signed-off-by trailer. */
export const signsOff = (root: string) => signOffRoots().includes(root);
export function setSignOff(root: string, on: boolean) {
  const others = signOffRoots().filter((item) => item !== root);
  try {
    localStorage.setItem(
      SIGN_OFF_KEY,
      JSON.stringify((on ? [...others, root] : others).slice(-SIGN_OFF_LIMIT)),
    );
  } catch {
    // Without storage, the choice lasts while the repository is open.
  }
}
