/** A Git or GitHub failure, put the way a person would explain it. */
export interface FriendlyError {
  title: string;
  message: string;
}

/** Files Git lists, one per indented line, after a "following files" line. */
function listedFiles(text: string) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /following (untracked working tree )?files/.test(line));
  if (start < 0) return [];
  const files: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!/^\s+\S/.test(line)) break;
    files.push(line.trim());
  }
  return files;
}

function fileSummary(files: string[]) {
  if (!files.length) return 'your uncommitted changes';
  if (files.length === 1) return files[0];
  if (files.length === 2) return `${files[0]} and ${files[1]}`;
  return `${files[0]}, ${files[1]} and ${files.length - 2} more`;
}

/** Git's output without push banners, hints and "error:"/"fatal:" prefixes. */
export function tidyGitOutput(text: string) {
  const lines = text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() && !/^(To |From |hint:|\s*! \[|\s+\S+\.\.\S+ )/.test(line))
    .map((line) => line.replace(/^\s*(error|fatal|warning):\s*/i, ''));
  const tidy = lines.join('\n').trim();
  return tidy ? tidy[0].toUpperCase() + tidy.slice(1) : text.trim();
}

const RULES: { test: RegExp; describe: (text: string) => FriendlyError }[] = [
  {
    test: /\[rejected\].*\((fetch first|non-fast-forward)\)|Updates were rejected because the (remote|tip)/,
    describe: () => ({
      title: 'Push rejected',
      message:
        'The remote branch has commits you do not have yet. Pull them in first, then push again.',
    }),
  },
  {
    test: /\[rejected\].*\(already exists\)|would clobber existing tag/,
    describe: () => ({
      title: 'Tag already exists',
      message: 'The remote already has a tag with this name. Choose a different name.',
    }),
  },
  {
    test: /\[remote rejected\].*(protected branch|pre-receive hook declined)/,
    describe: () => ({
      title: 'Push blocked by the remote',
      message:
        'The remote refused this push, often because the branch is protected. Push to a new branch and open a pull request instead.',
    }),
  },
  {
    test: /Not possible to fast-forward|have diverged/,
    describe: () => ({
      title: 'Branches have diverged',
      message:
        'Your branch and its upstream both have new commits, so a fast-forward-only pull is not possible. Use Pull to merge them.',
    }),
  },
  {
    test: /local changes to the following files would be overwritten by (checkout|merge|switch|pull)|local changes would be overwritten by (\w+)/,
    describe: (text) => {
      const action = /overwritten by (\w+)/.exec(text)?.[1] ?? 'this';
      const verb =
        action === 'checkout' || action === 'switch'
          ? 'switching branches'
          : action === 'merge' || action === 'pull'
            ? 'merging'
            : `the ${action}`;
      return {
        title: 'Uncommitted changes are in the way',
        message: `Commit or stash ${fileSummary(listedFiles(text))} before ${verb}.`,
      };
    },
  },
  {
    test: /untracked working tree files would be (overwritten|removed)/,
    describe: (text) => ({
      title: 'Untracked files are in the way',
      message: `Move, delete or stash ${fileSummary(listedFiles(text))} first; the incoming changes would replace ${listedFiles(text).length === 1 ? 'it' : 'them'}.`,
    }),
  },
  {
    test: /Authentication failed|could not read (Username|Password)|terminal prompts disabled|Invalid username or (password|token)/i,
    describe: () => ({
      title: 'Could not sign in to the remote',
      message:
        'Git was refused access. Check the credentials for this remote and that your account can reach the repository.',
    }),
  },
  {
    test: /Permission to .* denied|The requested URL returned error: 403|Permission denied \(publickey\)/,
    describe: () => ({
      title: 'No permission',
      message: 'Your account cannot write to this repository. Ask for access, or push to a fork.',
    }),
  },
  {
    test: /Repository not found|does not appear to be a git repository|returned error: 404/,
    describe: () => ({
      title: 'Repository not found',
      message:
        'The remote URL does not point to a repository you can access. Check it in Manage remotes.',
    }),
  },
  {
    test: /Could not resolve host|Failed to connect|Connection (timed out|refused)|unable to access .*(timed out|resolve)|Network is unreachable/i,
    describe: () => ({
      title: 'Cannot reach the remote',
      message: 'Check your internet connection, then try again.',
    }),
  },
  {
    test: /index\.lock'?: File exists|Unable to create .*\.lock/,
    describe: () => ({
      title: 'Another Git process is running',
      message:
        'Git left a lock file while another command was working. Wait a moment and try again; if no Git command is running, delete the .lock file in the .git folder.',
    }),
  },
  {
    test: /Please tell me who you are|unable to auto-detect email address|empty ident name/,
    describe: () => ({
      title: 'Git does not know who you are',
      message: 'Set your name and email in Settings under Git identity, then try again.',
    }),
  },
  {
    test: /has no upstream branch|no tracking information for the current branch/,
    describe: () => ({
      title: 'Branch is not published',
      message: 'This branch has no remote branch yet. Publish it first.',
    }),
  },
  {
    test: /^(error: )?(Automatic merge failed|CONFLICT \()/m,
    describe: () => ({
      title: 'Merge conflicts',
      message: 'Some files changed on both sides. Resolve them in the Changes list, then continue.',
    }),
  },
  {
    test: /nothing to commit|no changes added to commit/,
    describe: () => ({ title: 'Nothing to commit', message: 'There are no changes to commit.' }),
  },
];

/** Whether Git refused because uncommitted changes to tracked files are in the way. */
export const blockedByChanges = (text: string) =>
  /local changes (to the following files )?would be overwritten by|cannot (pull with rebase|rebase): (You have unstaged changes|Your index contains)/.test(
    text,
  );

/** A title and plain explanation for an error message, raw Git output included. */
export function describeError(text: string): FriendlyError {
  const rule = RULES.find((rule) => rule.test.test(text));
  return rule ? rule.describe(text) : { title: 'Error', message: tidyGitOutput(text) };
}
