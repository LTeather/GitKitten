import { describe, expect, it } from 'vitest';
import { blockedByChanges, describeError, tidyGitOutput } from './gitErrors';

describe('describeError', () => {
  it('explains a push rejected for missing remote commits', () => {
    const raw =
      'To https://github.com/kitten/idle-airways.git\n ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs.';
    expect(describeError(raw)).toEqual({
      title: 'Push rejected',
      message:
        'The remote branch has commits you do not have yet. Pull them in first, then push again.',
    });
  });

  it('names the files that block a checkout', () => {
    const raw =
      'error: Your local changes to the following files would be overwritten by checkout:\n\tsrc/a.ts\n\tsrc/b.ts\n\tREADME.md\nPlease commit your changes or stash them before you switch branches.\nAborting';
    expect(describeError(raw)).toEqual({
      title: 'Uncommitted changes are in the way',
      message: 'Commit or stash src/a.ts, src/b.ts and 1 more before switching branches.',
    });
  });

  it('recognises diverged pulls, auth, network and lock failures', () => {
    expect(describeError('fatal: Not possible to fast-forward, aborting.').title).toBe(
      'Branches have diverged',
    );
    expect(describeError("fatal: Authentication failed for 'https://x/'").title).toBe(
      'Could not sign in to the remote',
    );
    expect(
      describeError("fatal: unable to access 'https://x/': Could not resolve host: x").title,
    ).toBe('Cannot reach the remote');
    expect(describeError("fatal: Unable to create '/r/.git/index.lock': File exists.").title).toBe(
      'Another Git process is running',
    );
  });

  it('keeps other messages, without Git prefixes and hints', () => {
    expect(describeError('fatal: something odd\nhint: try this')).toEqual({
      title: 'Error',
      message: 'Something odd',
    });
    expect(describeError('Choose a changed file.')).toEqual({
      title: 'Error',
      message: 'Choose a changed file.',
    });
  });
});

it('tidyGitOutput falls back to the raw text when nothing is left', () => {
  expect(tidyGitOutput('hint: only a hint')).toBe('hint: only a hint');
});

it('recognises pulls stopped by uncommitted changes to tracked files', () => {
  for (const text of [
    'error: Your local changes to the following files would be overwritten by merge:\n\tcat.txt',
    'error: cannot pull with rebase: You have unstaged changes.',
    'error: cannot rebase: You have unstaged changes.',
    'error: cannot pull with rebase: Your index contains uncommitted changes.',
  ])
    expect(blockedByChanges(text)).toBe(true);
  // Stashing would not help with these, or they are something else.
  expect(blockedByChanges('CONFLICT (content): Merge conflict in cat.txt')).toBe(false);
  expect(blockedByChanges('fatal: Not possible to fast-forward, aborting.')).toBe(false);
});
