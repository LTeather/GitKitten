// Pure rules behind the publish and rewrite dialogs, kept apart for testing.
import type { Mutation } from './types';

export type RewriteAction = NonNullable<Mutation['plan']>[number]['action'];

/** Why a rewrite plan cannot run, or null. Squash and fixup need a kept commit above. */
export function planProblem(rows: { action: RewriteAction }[]): string | null {
  const firstKept = rows.find((row) => row.action !== 'drop');
  if (!firstKept) return 'Keep at least one commit.';
  if (firstKept.action !== 'pick')
    return 'The first kept commit cannot be squashed into an earlier one.';
  return null;
}

/** A GitHub-safe repository name from a folder name. */
export function suggestedName(folder: string) {
  return (
    folder
      .trim()
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100) || 'repository'
  );
}
