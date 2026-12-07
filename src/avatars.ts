import type { Commit } from './types';

/** GitHub's private commit emails carry the account ID, so need no lookup. */
const NOREPLY = /^(\d+)\+[^@]+@users\.noreply\.github\.com$/i;

export function noreplyAvatar(email: string): string | null {
  const id = NOREPLY.exec(email)?.[1];
  return id ? `https://avatars.githubusercontent.com/u/${id}?s=64&v=4` : null;
}

/** Requests per repository and session; each covers up to 100 commits. */
const MAX_REQUESTS = 60;
/** Commits GitHub may not have before giving up on their author. */
const MAX_MISSING = 3;
/** Wait after a failure such as being offline or rate limited. */
const RETRY_MS = 60_000;

type Author = Pick<Commit, 'oid' | 'email'>;

/**
 * Finds avatars for one repository's commit authors. The default branch's latest
 * commits are read first; authors still missing from the rows on screen are then
 * looked up from one of their own commits, one request at a time.
 */
export class AvatarLookup {
  /** Avatar by lower-case email; null when GitHub has no account for it. */
  private known = new Map<string, string | null>();
  private missing = new Map<string, Set<string>>();
  private wanted: Author[] = [];
  private listeners = new Set<() => void>();
  private started = false;
  private running = false;
  private requests = 0;
  private retryAt = 0;

  /** `read` returns avatars by email for the commits reachable from `from`. */
  constructor(
    private read: (from?: string) => Promise<Record<string, string>>,
    private find?: (email: string) => Promise<string | null>,
  ) {}

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  avatar(email: string): string | null {
    return this.known.get(email.toLowerCase()) ?? noreplyAvatar(email);
  }

  /** Look up the authors of these commits, replacing those asked for before. */
  async want(commits: Author[]) {
    this.wanted = commits;
    if (this.running) return;
    this.running = true;
    try {
      while (this.requests < MAX_REQUESTS && Date.now() >= this.retryAt) {
        const next = this.wanted.find((commit) => this.unresolved(commit));
        if (!next) break;
        await this.request(this.started ? next : undefined);
      }
    } finally {
      this.running = false;
    }
  }

  private unresolved({ oid, email }: Author) {
    const key = email.toLowerCase();
    const missing = this.missing.get(key);
    return (
      !!key &&
      !this.known.has(key) &&
      !noreplyAvatar(key) &&
      !missing?.has(oid) &&
      (missing?.size ?? 0) < MAX_MISSING
    );
  }

  private async request(commit?: Author) {
    this.requests++;
    const key = commit?.email.toLowerCase();
    try {
      let found: Record<string, string>;
      try {
        found = await this.read(commit?.oid);
      } catch (error) {
        if (!commit || !key || (error as { code?: string } | null)?.code !== 'github_request')
          throw error;
        // A local/old commit may not exist on GitHub; try its author's profile,
        // then another commit by that author if the profile has no public email.
        if (this.find) {
          const url = await this.find(key);
          if (url) {
            this.known.set(key, url);
            this.listeners.forEach((listener) => listener());
            return;
          }
        }
        this.missing.set(key, (this.missing.get(key) ?? new Set()).add(commit.oid));
        return;
      }
      this.started = true;
      for (const [email, url] of Object.entries(found)) this.known.set(email.toLowerCase(), url);
      if (key && !this.known.has(key) && this.find) {
        const url = await this.find(key);
        if (url) this.known.set(key, url);
      }
      // GitHub has the commit but no account for its author.
      if (key && !this.known.has(key)) this.known.set(key, null);
      this.listeners.forEach((listener) => listener());
    } catch {
      // Offline, rate limited or without access: not this author's fault.
      this.requests--;
      this.retryAt = Date.now() + RETRY_MS;
    }
  }
}
