import { useEffect, useState } from 'react';
import { api } from '../api';
import { errorMessage, type LostCommit } from '../types';
import { timeAgo } from '../time';
import { Modal } from './Modal';

interface Props {
  path: string;
  busy: boolean;
  /** Each closes this dialog and asks for what it needs, as the commit menu does. */
  onBranch: (commit: LostCommit) => void;
  onCherryPick: (commit: LostCommit) => void;
  onCopy: (oid: string) => void;
  onClose: () => void;
}

/** Where a commit was left, in words: `reset: moving to HEAD~1` → "after reset". */
function leftBy(commit: LostCommit) {
  const action = commit.left?.split(/[:(]/)[0].trim();
  const place = commit.reference === 'HEAD' ? '' : ` on ${commit.reference}`;
  return action ? `Left${place} by ${action}` : `Last${place}`;
}

/**
 * Commits that the reflog remembers but no branch, tag or remote reaches: work
 * left behind by a reset, a rebase or a deleted branch. Bringing one back makes
 * a branch at it or copies it onto the current branch; nothing is changed here.
 */
export function RecoverDialog({ path, busy, onBranch, onCherryPick, onCopy, onClose }: Props) {
  const [found, setFound] = useState<LostCommit[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  useEffect(() => {
    let current = true;
    void api
      .lostCommits(path)
      .then((commits) => current && setFound(commits))
      .catch((reason) => current && setError(errorMessage(reason)));
    return () => {
      current = false;
    };
  }, [path]);
  const query = filter.trim().toLowerCase();
  const shown = (found ?? []).filter(
    (commit) =>
      !query ||
      commit.subject.toLowerCase().includes(query) ||
      commit.author.toLowerCase().includes(query) ||
      commit.oid.startsWith(query),
  );
  return (
    <Modal title="Recover lost commits" className="recover-dialog" onClose={onClose}>
      <p className="dialog-description">
        Commits Git still remembers that no branch, tag or remote has any more, such as those left
        by a reset, a rebase or a deleted branch. Make a branch at one to keep it, or cherry-pick it
        onto the current branch. Git removes them after a while.
      </p>
      {error ? (
        <p className="cleanup-message" role="alert">
          {error}
        </p>
      ) : !found ? (
        <p className="subtle-empty loading-message">Looking for lost commits…</p>
      ) : !found.length ? (
        <p className="subtle-empty">No lost commits. Everything Git remembers is on a branch.</p>
      ) : (
        <>
          {found.length > 6 && (
            <input
              className="recover-filter"
              aria-label="Filter lost commits"
              placeholder="Filter by message, author or SHA"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          )}
          <ul className="recover-list">
            {shown.map((commit) => (
              <li key={commit.oid}>
                <div className="recover-commit">
                  <strong data-tooltip={commit.subject}>{commit.subject}</strong>
                  <small>
                    <code>{commit.oid.slice(0, 7)}</code> · {commit.author} ·{' '}
                    <span data-tooltip={commit.left ?? undefined}>{leftBy(commit)}</span>{' '}
                    <time dateTime={commit.seen}>{timeAgo(commit.seen)}</time>
                  </small>
                </div>
                <div className="recover-actions">
                  <button
                    disabled={busy}
                    aria-label={`Create branch at ${commit.oid.slice(0, 7)}`}
                    onClick={() => onBranch(commit)}
                  >
                    Create branch…
                  </button>
                  <button
                    disabled={busy}
                    aria-label={`Cherry-pick ${commit.oid.slice(0, 7)}`}
                    onClick={() => onCherryPick(commit)}
                  >
                    Cherry-pick…
                  </button>
                  <button
                    aria-label={`Copy SHA of ${commit.oid.slice(0, 7)}`}
                    data-tooltip="Copy SHA"
                    onClick={() => onCopy(commit.oid)}
                  >
                    Copy SHA
                  </button>
                </div>
              </li>
            ))}
            {!shown.length && <li className="subtle-empty">No lost commits match.</li>}
          </ul>
        </>
      )}
      <div className="modal-actions">
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
