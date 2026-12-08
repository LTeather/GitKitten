// GitHub releases: the REST shape GitKitten reads, and the writes it can send.
import type { GitHubUser } from './github';

export interface ReleaseAsset {
  id: number;
  name: string;
  size: number;
  download_count: number;
  browser_download_url: string;
}
export interface Release {
  id: number;
  tag_name: string;
  /** The branch or commit a draft's tag will be made from. */
  target_commitish: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  html_url: string;
  created_at: string;
  published_at: string | null;
  author: GitHubUser | null;
  assets: ReleaseAsset[];
}

export interface ReleaseText {
  tag: string;
  /** The branch to tag; left out when GitHub already has the tag. */
  target?: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  /** Only given when it is published. */
  latest?: boolean;
}
export type ReleaseAction =
  | { action: 'create'; release: ReleaseText }
  | { action: 'edit'; id: number; release: ReleaseText }
  | { action: 'delete_draft'; id: number }
  | { action: 'notes'; tag: string; target?: string };

export const releaseTitle = (release: Pick<Release, 'name' | 'tag_name'>) =>
  release.name?.trim() || release.tag_name;

/** The same rules as the backend's, so a name is refused before it is sent. */
export const validTag = (tag: string) =>
  // eslint-disable-next-line no-control-regex
  /^[^\s~^:?*[\\\x00-\x1f\x7f]{1,255}$/.test(tag) && !/^[-/]|\/$|\.\.|\.$|\.lock$|@\{/.test(tag);

/** Newest versions first: v1.10 before v1.9. */
export const sortTags = (tags: string[]) =>
  [...tags].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));

/** Where a release's tag stands; `unknown` while GitHub is asked. */
export type TagState = 'empty' | 'invalid' | 'unknown' | 'github' | 'local' | 'new';
export function tagState(tag: string, onGitHub: boolean | null, localTags: string[]): TagState {
  if (!tag) return 'empty';
  if (!validTag(tag)) return 'invalid';
  if (onGitHub === null) return 'unknown';
  if (onGitHub) return 'github';
  // GitHub would make its own tag of that name, perhaps on another commit.
  return localTags.includes(tag) ? 'local' : 'new';
}
