// A simulated GitHub for the browser sandbox: repositories, pull requests,
// reviews and merges, answering with the REST shapes the app reads.
import type { Check, CreatedRepository, PullAction, PullRequestComment } from '../github';
import { githubPatch, lineCounts } from './diff';
import { fail, mergeTrees, type ObjectStore, type Person, type RemoteServer } from './repo';

export interface SandboxPull {
  number: number;
  title: string;
  body: string;
  head: string;
  base: string;
  draft: boolean;
  user: string;
  state: 'open' | 'closed';
  merged: boolean;
  updated: number;
  reviews: { user: string; event: string; body: string }[];
  /** Line comments, in GitHub's REST shape. */
  comments?: PullRequestComment[];
}
export interface ServerRepo extends RemoteServer {
  key: string;
  private: boolean;
  description: string;
  defaultBranch: string;
  pulls: SandboxPull[];
  nextNumber: number;
  /** CI results by commit, as check runs and statuses would report them. */
  checks?: Map<string, Check[]>;
}

const rejected = (message: string, status: number, code = 'github_request') =>
  fail(`${message} (HTTP ${status}). Check account access or try again later.`, code);

export class GitHubServer {
  repos = new Map<string, ServerRepo>();

  constructor(
    public store: ObjectStore,
    public viewer: { login: string } & Person,
  ) {}

  repo(owner?: string | null, name?: string | null) {
    return this.repos.get(`${owner}/${name}`) ?? rejected('Not Found', 404);
  }
  byUrl(url: string) {
    const match = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(\.git)?\/?$/.exec(url);
    return match ? (this.repos.get(`${match[1]}/${match[2]}`) ?? null) : null;
  }

  private pull(repo: ServerRepo, number?: number | null) {
    return repo.pulls.find((pull) => pull.number === number) ?? rejected('Not Found', 404);
  }
  private tips(repo: ServerRepo, pull: SandboxPull) {
    const head = repo.refs.get(pull.head) ?? rejected('Head branch was deleted', 422);
    const base = repo.refs.get(pull.base) ?? rejected('Base branch was deleted', 422);
    return { head, base };
  }
  /** The base tree with the pull request merged in, or conflicts. */
  private preview(repo: ServerRepo, pull: SandboxPull) {
    const { head, base } = this.tips(repo, pull);
    const ancestor = this.store.mergeBase(base, head);
    return {
      head,
      base,
      ancestor,
      ...mergeTrees(
        ancestor ? this.store.get(ancestor).tree : {},
        this.store.get(base).tree,
        this.store.get(head).tree,
        { ours: pull.base, theirs: pull.head },
      ),
    };
  }
  private summary(repo: ServerRepo, pull: SandboxPull) {
    return {
      number: pull.number,
      title: pull.title,
      html_url: `https://github.com/${repo.key}/pull/${pull.number}`,
      body: pull.body,
      draft: pull.draft,
      head: { ref: pull.head, sha: repo.refs.get(pull.head) },
      user: { login: pull.user },
      updated_at: new Date(pull.updated).toISOString(),
    };
  }
  private files(repo: ServerRepo, pull: SandboxPull) {
    const { head, base } = this.tips(repo, pull);
    const ancestor = this.store.mergeBase(base, head);
    const before = ancestor ? this.store.get(ancestor).tree : {};
    const after = this.store.get(head).tree;
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .sort()
      .filter((path) => before[path] !== after[path])
      .map((path) => {
        const [a, b] = [before[path] ?? null, after[path] ?? null];
        return {
          filename: path,
          status: a === null ? 'added' : b === null ? 'removed' : 'modified',
          ...lineCounts(a, b),
          patch: githubPatch(a, b),
        };
      });
  }

  get(
    resource: string,
    page: number,
    owner?: string | null,
    name?: string | null,
    number?: number | null,
  ) {
    if (resource === 'user') return { login: this.viewer.login, avatar_url: null };
    if (resource === 'repos')
      return page > 1
        ? []
        : [...this.repos.values()].map((repo, id) => ({
            id,
            full_name: repo.key,
            private: repo.private,
            clone_url: `https://github.com/${repo.key}.git`,
            ssh_url: `git@github.com:${repo.key}.git`,
            description: repo.description,
          }));
    const repo = this.repo(owner, name);
    switch (resource) {
      case 'repo':
        return {
          default_branch: repo.defaultBranch,
          allow_merge_commit: true,
          allow_squash_merge: true,
          allow_rebase_merge: true,
        };
      case 'pulls':
        return page > 1
          ? []
          : repo.pulls
              .filter((pull) => pull.state === 'open')
              .sort((a, b) => b.updated - a.updated)
              .map((pull) => this.summary(repo, pull));
      case 'pull': {
        const pull = this.pull(repo, number);
        const files = this.files(repo, pull);
        const open = pull.state === 'open';
        const conflicts = open && this.preview(repo, pull).conflicts.size > 0;
        return {
          ...this.summary(repo, pull),
          state: pull.state,
          merged: pull.merged,
          mergeable: open ? !conflicts : null,
          mergeable_state: !open ? 'unknown' : pull.draft ? 'draft' : conflicts ? 'dirty' : 'clean',
          additions: files.reduce((sum, file) => sum + file.additions, 0),
          deletions: files.reduce((sum, file) => sum + file.deletions, 0),
          changed_files: files.length,
          base: { ref: pull.base },
        };
      }
      case 'pull_files':
        return page > 1 ? [] : this.files(repo, this.pull(repo, number));
      case 'pull_comments':
        // Copies, like a network response: the app must not share the server's list.
        return page > 1
          ? []
          : (this.pull(repo, number).comments ?? []).map((item) => ({ ...item }));
      default:
        return fail('Unsupported GitHub resource', 'invalid_request');
    }
  }

  checks(owner: string, name: string, sha: string): Check[] {
    if (!/^[0-9a-f]{40}$/.test(sha)) fail('Expected a full commit object ID', 'invalid_oid');
    return (this.repo(owner, name).checks?.get(sha) ?? []).map((check) => ({ ...check }));
  }

  createRepository(name: string, description: string, isPrivate: boolean): CreatedRepository {
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(name) || /^\.\.?$/.test(name))
      fail('Use letters, numbers, dots, hyphens and underscores for the name.', 'invalid_request');
    const key = `${this.viewer.login}/${name}`;
    if (this.repos.has(key))
      rejected('Repository creation failed.: name already exists on this account', 422);
    this.repos.set(key, {
      key,
      url: `https://github.com/${key}.git`,
      private: isPrivate,
      description,
      defaultBranch: 'main',
      refs: new Map(),
      pulls: [],
      nextNumber: 1,
    });
    return {
      fullName: key,
      cloneUrl: `https://github.com/${key}.git`,
      htmlUrl: `https://github.com/${key}`,
    };
  }

  write(owner: string, name: string, request: PullAction) {
    const repo = this.repo(owner, name);
    const now = Date.now();
    if (request.action === 'create') {
      const head =
        repo.refs.get(request.head) ??
        rejected(
          `Validation Failed: head ${request.head} was not found on GitHub. Push it first`,
          422,
        );
      const base =
        repo.refs.get(request.base) ?? rejected('Validation Failed: base branch not found', 422);
      if (this.store.isAncestor(head!, base!))
        rejected(`Validation Failed: No commits between ${request.base} and ${request.head}`, 422);
      if (repo.pulls.some((pull) => pull.state === 'open' && pull.head === request.head))
        rejected(
          `Validation Failed: A pull request already exists for ${owner}:${request.head}.`,
          422,
        );
      const pull: SandboxPull = {
        number: repo.nextNumber++,
        title: request.title,
        body: request.body,
        head: request.head,
        base: request.base,
        draft: request.draft,
        user: this.viewer.login,
        state: 'open',
        merged: false,
        updated: now,
        reviews: [],
      };
      repo.pulls.push(pull);
      return this.summary(repo, pull);
    }
    const pull = this.pull(repo, request.number);
    if (pull.state !== 'open') rejected('Pull Request is not open', 422);
    if (request.action === 'comment') {
      if (!request.body.trim()) rejected('Validation Failed: body is missing', 422);
      const comments = (pull.comments ??= []);
      const parent = request.replyTo
        ? (comments.find((comment) => comment.id === request.replyTo) ?? rejected('Not Found', 404))
        : null;
      if (!parent) {
        const { head } = this.tips(repo, pull);
        if (request.sha !== head)
          rejected('Validation Failed: commit_id is not part of the pull request', 422);
        const file = this.files(repo, pull).find((item) => item.filename === request.path);
        if (!file || !request.line || !['LEFT', 'RIGHT'].includes(request.side ?? ''))
          rejected('Validation Failed: line could not be resolved', 422);
      }
      const comment: PullRequestComment = {
        id: comments.reduce((max, item) => Math.max(max, item.id), 0) + 1,
        body: request.body,
        path: parent?.path ?? request.path!,
        line: parent?.line ?? request.line!,
        side: parent?.side ?? request.side!,
        ...(parent ? { in_reply_to_id: parent.id } : {}),
        user: { login: this.viewer.login },
        created_at: new Date(now).toISOString(),
      };
      comments.push(comment);
      pull.updated = now;
      return { ...comment };
    }
    if (request.action === 'review') {
      if (pull.user === this.viewer.login && request.event !== 'COMMENT')
        rejected(
          `Unprocessable Entity: Can not ${request.event === 'APPROVE' ? 'approve' : 'request changes on'} your own pull request`,
          422,
        );
      pull.reviews.push({ user: this.viewer.login, event: request.event, body: request.body });
      pull.updated = now;
      return { state: request.event === 'APPROVE' ? 'APPROVED' : request.event };
    }
    // Merge: refuse a moved head, drafts and conflicts the way GitHub does.
    const preview = this.preview(repo, pull);
    if (preview.head !== request.sha)
      rejected('Head branch was modified. Review and try the merge again', 409, 'github_rejected');
    if (pull.draft || preview.conflicts.size)
      rejected('Pull Request is not mergeable', 405, 'github_rejected');
    const author = this.viewer;
    let tip: string;
    if (request.method === 'merge') {
      tip = this.store.create(
        preview.tree,
        `Merge pull request #${pull.number} from ${owner}/${pull.head}\n\n${pull.title}`,
        [preview.base, preview.head],
        author,
      );
    } else if (request.method === 'squash') {
      tip = this.store.create(
        preview.tree,
        `${pull.title} (#${pull.number})`,
        [preview.base],
        author,
      );
    } else {
      tip = preview.base;
      const commits = this.store
        .only(preview.head, preview.base)
        .map((oid) => this.store.get(oid))
        .filter((commit) => commit.parents.length <= 1)
        .sort((a, b) => a.date - b.date);
      for (const commit of commits) {
        const parent = commit.parents[0] ? this.store.get(commit.parents[0]).tree : {};
        const picked = mergeTrees(parent, this.store.get(tip).tree, commit.tree, {
          ours: 'base',
          theirs: 'pick',
        });
        if (picked.conflicts.size)
          rejected('This branch cannot be rebased due to conflicts', 405, 'github_rejected');
        tip = this.store.create(picked.tree, commit.message, [tip], {
          name: commit.author,
          email: commit.email,
        });
      }
    }
    repo.refs.set(pull.base, tip);
    pull.state = 'closed';
    pull.merged = true;
    pull.updated = now;
    return { merged: true, sha: tip, message: 'Pull Request successfully merged' };
  }
}
