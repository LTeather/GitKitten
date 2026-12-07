import { displayPath } from './paths';
import type { Mutation } from './types';

/** Where discarded files go on this system. */
export const trashName = () =>
  typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)
    ? 'Recycle Bin'
    : 'Trash';
const trashNote = () => `The previous versions are in the ${trashName()}.`;
const plural = (count: number, word: string, many = `${word}s`) =>
  `${count} ${count === 1 ? word : many}`;
const files = (request: Mutation) => plural(request.paths?.length ?? 0, 'file');
const short = (value = '') =>
  /^[0-9a-f]{40}$/i.test(value)
    ? value.slice(0, 7)
    : value.replace(/^refs\/(heads|remotes|tags)\//, '');

/**
 * A short confirmation for a finished mutation, or null for routine actions
 * (staging, opening a merge tool) whose result is already visible in the UI.
 */
export function mutationSuccess(request: Mutation): string | null {
  const value = short(request.value);
  switch (request.action) {
    case 'commit':
    case 'commit_selected':
      return request.amend ? 'Commit amended.' : 'Commit created.';
    case 'discard_lines':
      return `Discarded the chosen lines of ${request.value}.`;
    case 'file_restore':
      return `Restored ${displayPath(value)} from ${short(request.base)}. Review it in Changes.`;
    case 'discard':
      return `Discarded changes in ${files(request)}.`;
    case 'branch_create':
      return `Created branch ${value}.`;
    case 'checkout':
    case 'checkout_remote':
      return value ? `Switched to ${value}.` : 'Switched branch.';
    case 'branch_rename':
      return `Renamed ${value} to ${request.target}.`;
    case 'commit_fixup':
      return `Added your changes to ${value}.`;
    case 'branches_delete':
      return `Deleted ${plural(request.branches?.length ?? 0, 'branch', 'branches')}.`;
    case 'branch_delete':
      return `Deleted branch ${value}.`;
    case 'remote_branch_delete':
      return `Deleted ${value.replace(/^refs\/remotes\//, '')} from the remote.`;
    case 'tag_create':
      return request.target?.trim() ? `Created annotated tag ${value}.` : `Created tag ${value}.`;
    case 'discard_file':
      return `Discarded changes in ${files(request)}. ${trashNote()}`;
    case 'undo':
      return 'Undone.';
    case 'cherry_pick_many':
      return `Cherry-picked ${plural(request.oids?.length ?? 0, 'commit')}.`;
    case 'patch_apply':
      return 'Applied the patch to your working files.';
    case 'bisect_start':
      return 'Bisect started. Test the checked-out commit, then mark it good or bad.';
    case 'bisect_reset':
      return 'Bisect finished.';
    case 'remote_add':
      return `Added remote ${value}.`;
    case 'remote_rename':
      return `Renamed remote ${value} to ${request.target}.`;
    case 'remote_remove':
      return `Removed remote ${value}.`;
    case 'tag_push':
      return `Pushed tag ${value} to ${request.target}.`;
    case 'tag_remote_delete':
      return `Deleted tag ${value} from ${request.target}.`;
    case 'tag_delete':
      return `Deleted tag ${value}.`;
    case 'fetch':
      return 'Fetched from remote.';
    case 'pull':
    case 'pull_ff_only':
      return request.changes
        ? 'Pulled latest changes and put yours back.'
        : 'Pulled latest changes.';
    case 'push':
      return request.tags?.length
        ? `Pushed to remote with ${request.tags.length === 1 ? 'tag' : 'tags'} ${request.tags.join(', ')}.`
        : 'Pushed to remote.';
    case 'publish':
      return 'Branch published.';
    case 'merge':
      return value ? `Merged ${value}.` : 'Merge complete.';
    case 'merge_squash':
      return `Squashed ${value} into one commit.`;
    case 'reset_to':
      return `Reset to ${value}. Later changes are back in your working changes.`;
    case 'rebase_interactive':
      return 'Rewrote the commits.';
    case 'push_force_lease':
      return 'Force pushed to remote.';
    case 'commit_reword':
      return `Updated the message of ${value}.`;
    case 'worktree_add':
      return `Added a worktree for ${request.target}.`;
    case 'worktree_remove':
      return 'Removed the worktree.';
    case 'submodule_update':
      return 'Submodules updated.';
    case 'lfs_pull':
      return 'Downloaded LFS files.';
    case 'commit_undo':
      return 'Undid the commit. Its changes are back in your working changes.';
    case 'revert':
      return value ? `Reverted ${value}.` : 'Revert complete.';
    case 'checkout_detached':
      return `Checked out ${value} without a branch.`;
    case 'cherry_pick':
      return value ? `Cherry-picked ${value}.` : 'Cherry-pick complete.';
    case 'rebase':
      return value ? `Rebased onto ${value}.` : 'Rebase complete.';
    case 'operation_continue':
    case 'merge_continue':
      return 'Operation continued.';
    case 'operation_abort':
    case 'merge_abort':
      return 'Operation aborted.';
    case 'operation_skip':
      return 'Commit skipped.';
    case 'stash_save':
      return 'Changes stashed.';
    case 'stash_apply':
      return 'Stash applied.';
    case 'stash_pop':
      return 'Stash popped.';
    case 'stash_drop':
      return 'Stash dropped.';
    case 'conflict_resolve':
    case 'conflict_take':
      return `Resolved ${files(request)}.`;
    default:
      return null;
  }
}
