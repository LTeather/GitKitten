// Browser sandbox: answers the desktop app's commands from an in-memory Git and
// GitHub simulation. Loaded only when GitKitten runs outside Tauri, so it can
// never reach a real repository, the filesystem or the network.
import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { SWITCHES } from '../branches';
import type { CommentAction } from '../comments';
import type { PullAction, PullFilter } from '../github';
import type { ReleaseAction } from '../releases';
import type { IssueAction, IssueFilter, RunAction } from '../issues';
import type { HistoryFilter } from '../historyFilter';
import type { Identity, Mutation, Settings, Signing, StarterFiles } from '../types';
import { createSandbox, SAMPLE_PATH, TOOLS_PATH, viewer } from './seed';
import { fail, SandboxRepo } from './repo';
import { starterFiles } from './templates';
import { sampleAvatar, sampleLogin } from './avatars';

type Args = Record<string, unknown>;

/** How long the sandbox takes to switch between projects or branches, in milliseconds. */
const SWITCH_TIME = 750;
const switchPause = () => new Promise((resolve) => setTimeout(resolve, SWITCH_TIME));

export function installSandbox() {
  const { store, github, repos } = createSandbox();
  let signedIn = false;
  let pendingLogin = false;
  let settings: Settings = {
    theme: 'system',
    accentColor: '#ad98ff',
    gitExecutable: 'git',
    githubClientId: '',
    recentRepositories: [SAMPLE_PATH, TOOLS_PATH],
  };
  let signing: Signing = { enabled: false, format: 'openpgp', key: '' };
  let identity: Identity = { name: viewer.name, email: viewer.email };
  const folders = new Map<string, number>();
  const unique = (base: string): string => {
    const name = base.replace(/[^\w.-]+/g, '-') || 'repository';
    const count = (folders.get(name) ?? 0) + 1;
    folders.set(name, count);
    const path = `/sandbox/${count === 1 ? name : `${name}-${count}`}`;
    return repos.has(path) ? unique(`${name}-${count}`) : path;
  };
  const repoAt = (path: unknown) => {
    const key = String(path ?? '');
    if (repos.has(key)) return repos.get(key)!;
    const parent = [...repos.values()].find((repo) =>
      repo.submodules.some((item) => `${repo.root}/${item.path}` === key),
    );
    if (parent) {
      const entry = parent.submodules.find((item) => `${parent.root}/${item.path}` === key)!;
      const child = new SandboxRepo(key, store, viewer);
      child.head = { detached: entry.oid };
      child.index = { ...store.get(entry.oid).tree };
      child.worktree = { ...child.index };
      repos.set(key, child);
      return child;
    }
    const match = [...repos.keys()].find((root) => key === root || key.startsWith(`${root}/`));
    if (match) return repos.get(match)!;
    // A linked worktree opens as its own checkout of the same repository.
    const owner = [...repos.values()].find((repo) =>
      repo.worktrees.some((item) => item.path === key),
    );
    if (!owner) return fail(`fatal: not a git repository: ${key}`);
    const linked = owner.openWorktree(key);
    repos.set(key, linked);
    return linked;
  };
  const requireSignIn = () => {
    if (!signedIn) fail('Connect GitHub in Settings.', 'github_signed_out');
  };

  function create(destination: string, remote: string | null, files: StarterFiles | null = null) {
    if (repos.has(destination) && remote) fail('Clone destination must be empty.', 'invalid_path');
    // Starting a repository again changes nothing, as with git init.
    if (repos.has(destination)) return { path: destination, submoduleError: null };
    const repo = new SandboxRepo(destination, store, viewer);
    repo.resolveRemote = (url) => github.byUrl(url);
    if (!remote) repo.worktree = starterFiles(destination.split('/').pop()!, files, viewer.name);
    if (remote) {
      const server = github.byUrl(remote) ?? fail(`fatal: repository '${remote}' not found`);
      repo.remote = server;
      repo.fetch();
      const oid = server.refs.get(server.defaultBranch)!;
      repo.refs.set(`refs/heads/${server.defaultBranch}`, oid);
      repo.upstreams.set(server.defaultBranch, `origin/${server.defaultBranch}`);
      repo.head = { branch: server.defaultBranch };
      repo.index = { ...store.get(oid).tree };
      repo.worktree = { ...repo.index };
    }
    repos.set(destination, repo);
    return { path: destination, submoduleError: null };
  }

  /** Clones in progress, by folder, and whether they were cancelled. */
  const clones = new Map<string, { cancelled: boolean }>();
  let shownPath = '';
  /** Switching to another project takes a moment, as reading a real one does. */
  async function openRepository(path: string) {
    const repo = repoAt(path);
    const switching = !!shownPath && shownPath !== path;
    shownPath = path;
    if (switching) await switchPause();
    return repo.snapshot();
  }
  async function clone(destination: string, remote: string) {
    const transfer = { cancelled: false };
    clones.set(destination, transfer);
    try {
      for (const phase of ['Receiving objects', 'Resolving deltas'])
        for (let percent = 0; percent <= 100; percent += 10) {
          const detail = phase.startsWith('Rec') ? `${percent * 12} KiB | 2.4 MiB/s` : null;
          void emit('transfer-progress', {
            path: destination,
            progress: { phase, percent, detail },
          });
          await new Promise((resolve) => setTimeout(resolve, 40));
          if (transfer.cancelled) fail('Cancelled.', 'cancelled');
        }
    } finally {
      clones.delete(destination);
    }
    return create(destination, remote);
  }

  Object.assign(window, { isTauri: true, __GITKITTEN_SANDBOX__: true });
  mockIPC(
    (command, rawArgs) => {
      const args = (rawArgs ?? {}) as Args;
      switch (command) {
        case 'environment':
          return { settings, gitVersion: 'git version 2.47.0 (browser sandbox)', gitError: null };
        case 'save_settings':
          settings = { ...(args.settings as Settings) };
          settings.recentRepositories = settings.recentRepositories.slice(0, 20);
          return;
        case 'updater_configured':
          return false;
        case 'repository':
          requireSignIn();
          return openRepository(String(args.path));
        case 'remote_status': {
          requireSignIn();
          const repo = repoAt(args.path);
          const fetched = !!args.fetch && !!repo.remote;
          if (fetched) repo.fetch();
          const { upstream, ahead, behind, files } = repo.snapshot();
          return { upstream, ahead, behind, dirty: files.length > 0, fetched };
        }
        case 'history':
          return repoAt(args.path).history(
            Number(args.limit),
            args.reference as string | null,
            args.file as string | null,
            (args.hidden as string[] | null) ?? [],
          );
        case 'templates':
          return repoAt(args.path).templates();
        case 'merge_count':
          return repoAt(args.path).mergeCount(String(args.reference));
        case 'stale_branches':
          return repoAt(args.path).staleBranches();
        case 'lost_commits':
          return repoAt(args.path).lostCommits();
        case 'merge_preflight':
          requireSignIn();
          return repoAt(args.path).mergePreflight(String(args.target));
        case 'github_branch_pull':
          requireSignIn();
          return github.branchPull(String(args.owner), String(args.repo), String(args.branch));
        case 'github_branch_policy':
          requireSignIn();
          return { protected: false, rules: [], rulesAvailable: true, rulesTruncated: false };
        case 'blame':
          return repoAt(args.path).blame(String(args.file), args.oid as string | undefined);
        case 'stash_details':
          return repoAt(args.path).stashDetails(String(args.name));
        case 'commit_details':
          return repoAt(args.path).details(String(args.oid));
        case 'commit_signature':
          return repoAt(args.path).signature(String(args.oid));
        case 'file_diff':
          return repoAt(args.path).diff(
            String(args.file),
            String(args.source),
            args.oid as string | null,
            Number(args.context ?? 3),
            !!args.ignoreWhitespace,
          );
        case 'conflict_file':
          return repoAt(args.path).conflictFile(String(args.file));
        case 'mutate': {
          requireSignIn();
          const request = args.request as Mutation;
          const repo = repoAt(args.path);
          if (request.action === 'submodule_remove') {
            const childPath = `${repo.root}/${request.value}`;
            if (repos.get(childPath)?.snapshot().files.length)
              fail('The submodule has local changes. Commit or stash them first.');
            const result = repo.mutate(request);
            repos.delete(childPath);
            return result;
          }
          if (SWITCHES.includes(request.action))
            return switchPause().then(() => repo.mutate(request));
          return repo.mutate(request);
        }
        case 'watch_repository':
          if (args.path) repoAt(args.path);
          return;
        case 'compare':
          return repoAt(args.path).compare(
            String(args.base),
            args.head == null ? null : String(args.head),
            !!args.direct,
          );
        case 'linked':
          return repoAt(args.path).linked();
        case 'search_history':
          return repoAt(args.path).search(
            String(args.query ?? ''),
            !!args.content,
            (args.filter as HistoryFilter | undefined) ?? {},
          );
        case 'commit_patch':
          return repoAt(args.path).formatPatch(String(args.oid ?? ''));
        case 'unpushed_tags':
          return repoAt(args.path).unpushedTags();
        case 'signing':
          return signing;
        case 'save_signing': {
          const next = args.signing as Signing;
          if (!['openpgp', 'ssh', 'x509'].includes(next.format))
            fail('Choose GPG, SSH or X.509 signing.', 'invalid_request');
          if (next.enabled && next.format === 'ssh' && !next.key.trim())
            fail('SSH signing needs a key: the path of your public key.', 'invalid_request');
          signing = { ...next, key: next.key.trim() };
          return;
        }
        case 'identity':
          return identity;
        case 'save_identity': {
          const next = args.identity as Identity;
          if (!next.name.trim()) fail('Enter your name.', 'invalid_request');
          if (!/^[^\s<>]*@[^\s<>]*$/.test(next.email.trim()))
            fail('Enter an email address.', 'invalid_request');
          identity = { name: next.name.trim(), email: next.email.trim() };
          // New commits use it, as they would with real Git.
          Object.assign(viewer, identity);
          return;
        }
        case 'open_request':
          return null;
        case 'github_links':
          return { supported: false, enabled: false };
        case 'create_repository':
          requireSignIn();
          return args.remote
            ? clone(String(args.destination), String(args.remote))
            : create(String(args.destination), null, args.files as StarterFiles | null);
        case 'cancel_transfer': {
          const transfer = clones.get(String(args.path));
          if (transfer) transfer.cancelled = true;
          return !!transfer;
        }
        case 'github_begin':
          pendingLogin = true;
          return {
            user_code: 'KITN-2026',
            verification_uri: 'https://github.com/login/device',
            expires_in: 900,
            interval: 1,
          };
        case 'github_poll':
          if (!pendingLogin) fail('Start GitHub sign-in first.', 'github_login');
          pendingLogin = false;
          signedIn = true;
          return { status: 'connected' };
        case 'github_cancel':
          pendingLogin = false;
          return;
        case 'github_sign_out':
          signedIn = false;
          pendingLogin = false;
          return;
        case 'github_get':
          requireSignIn();
          return github.get(
            String(args.resource),
            Number(args.page ?? 1),
            args.owner as string | null,
            args.repo as string | null,
            args.number as number | null,
          );
        case 'github_checks':
          requireSignIn();
          return github.checks(String(args.owner), String(args.repo), String(args.sha));
        case 'github_viewed_files':
          requireSignIn();
          return github.viewedFiles(String(args.owner), String(args.repo), Number(args.number));
        case 'github_create_repository':
          requireSignIn();
          return github.createRepository(
            String(args.name),
            String(args.description ?? ''),
            !!args.private,
          );
        case 'github_pull':
          requireSignIn();
          return github.write(String(args.owner), String(args.repo), args.request as PullAction);
        case 'github_issue':
          requireSignIn();
          return github.writeIssue(
            String(args.owner),
            String(args.repo),
            args.request as IssueAction,
          );
        case 'github_comment':
          requireSignIn();
          return github.writeComment(
            String(args.owner),
            String(args.repo),
            args.request as CommentAction,
          );
        case 'github_talk':
          requireSignIn();
          return github.talk(String(args.owner), String(args.repo), Number(args.number));
        case 'github_release':
          requireSignIn();
          return github.writeRelease(
            String(args.owner),
            String(args.repo),
            args.request as ReleaseAction,
          );
        case 'github_has_tag':
          requireSignIn();
          return github.hasTag(String(args.owner), String(args.repo), String(args.tag));
        case 'github_search_issues':
          requireSignIn();
          return github.searchIssues(
            String(args.owner),
            String(args.repo),
            args.filter as IssueFilter,
            Number(args.page ?? 1),
          );
        case 'github_search_pulls':
          requireSignIn();
          return github.searchPulls(
            String(args.owner),
            String(args.repo),
            args.filter as PullFilter,
            Number(args.page ?? 1),
          );
        case 'github_alerts':
          requireSignIn();
          return github.alerts();
        case 'github_inbox':
          requireSignIn();
          return github.inbox();
        case 'github_security':
          requireSignIn();
          return github.security(String(args.owner), String(args.repo));
        case 'github_behind':
          requireSignIn();
          return github.behind(
            String(args.owner),
            String(args.repo),
            String(args.base),
            String(args.head),
          );
        case 'github_started_runs':
          requireSignIn();
          return github.startedRuns(String(args.owner), String(args.repo));
        case 'notify':
          return;
        case 'open_external':
          return fail('Links are disabled in the browser sandbox.', 'sandbox');
        case 'github_run':
          requireSignIn();
          return github.writeRun(String(args.owner), String(args.repo), args.request as RunAction);
        case 'github_workflow_file':
          requireSignIn();
          return github.workflowFile(
            String(args.owner),
            String(args.repo),
            String(args.file),
            String(args.branch),
          );
        case 'github_job_log':
          requireSignIn();
          return github.jobLog(String(args.owner), String(args.repo), Number(args.job));
        case 'github_remote': {
          const remote = repoAt(args.path).remote;
          if (!remote) return null;
          const [owner, repo] = ('key' in remote ? String(remote.key) : '').split('/');
          return owner ? { owner, repo, remote: 'origin' } : null;
        }
        case 'checkout_pr': {
          const repo = repoAt(args.path);
          const server = repo.remote ? github.byUrl(repo.remote.url) : null;
          const pull = server?.pulls.find((item) => item.number === Number(args.number));
          const head = pull && server!.refs.get(pull.head);
          if (!head) fail('Invalid PR or remote.', 'invalid_request');
          repo.checkoutPr(Number(args.number), head!);
          return;
        }
        case 'commit_github': {
          requireSignIn();
          github.repo(String(args.owner), String(args.repo));
          const { email } = store.get(String(args.oid));
          return { login: sampleLogin(email), avatarUrl: sampleAvatar(email), verified: false };
        }
        case 'author_avatars':
          requireSignIn();
          return github.authorAvatars(
            String(args.owner),
            String(args.repo),
            args.from as string | null,
          );
        case 'author_avatar':
          requireSignIn();
          return sampleAvatar(String(args.email));
        case 'open_terminal':
          requireSignIn();
          repoAt(args.path);
          return;
        case 'file_action':
          return fail(
            'Opening files is available in the desktop app. The sandbox does not access your files.',
            'sandbox',
          );
        case 'open_url':
          // Sign-in completes by itself here, so its browser page is skipped.
          if (args.url === 'https://github.com/login/device') return;
          return fail('Links to GitHub are disabled in the browser sandbox.', 'sandbox');
        case 'credential_answer':
        case 'quit': // A browser tab is closed by the browser.
          return;
        case 'plugin:dialog|open': {
          const title = String((args.options as Args | undefined)?.title ?? '');
          if (title.includes('clone')) return '/sandbox/clones';
          return title.includes('create') ? '/sandbox/projects' : SAMPLE_PATH;
        }
        case 'plugin:dialog|save': {
          const options = (args.options as Args | undefined) ?? {};
          return unique(String(options.defaultPath ?? 'clone'));
        }
        default:
          return fail(`The browser sandbox does not simulate "${command}".`, 'sandbox');
      }
    },
    { shouldMockEvents: true },
  );
}
