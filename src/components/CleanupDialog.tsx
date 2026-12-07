import { useEffect, useState } from 'react';
import { api } from '../api';
import { errorMessage, type Mutation, type StaleBranch, type StaleBranches } from '../types';
import { timeAgo } from '../time';
import { Modal } from './Modal';
import { Spinner } from './Spinner';

interface Props {
  path: string;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

const commits = (count: number) => `${count} ${count === 1 ? 'commit' : 'commits'}`;
function reason(branch: StaleBranch, base: string | null) {
  if (branch.merged) return `Merged into ${base}${branch.gone ? ' · deleted on the remote' : ''}`;
  return branch.unmerged
    ? `Deleted on the remote · ${commits(branch.unmerged)} found nowhere else`
    : 'Deleted on the remote · its commits are on another remote branch';
}

/** Delete several local branches that were merged or whose remote branch is gone. */
export function CleanupDialog({ path, busy, onMutate, onClose }: Props) {
  const [found, setFound] = useState<StaleBranches | null>(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [attempt, setAttempt] = useState(0);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    let current = true;
    setError('');
    void api
      .staleBranches(path)
      .then((result) => {
        if (!current) return;
        setFound(result);
        // Only branches whose commits are safe elsewhere start ticked.
        setChosen(
          new Set(
            result.branches.filter((branch) => !branch.unmerged).map((branch) => branch.name),
          ),
        );
      })
      .catch((reason) => current && setError(errorMessage(reason)));
    return () => {
      current = false;
    };
  }, [path, attempt]);

  const branches = found?.branches ?? [];
  const selected = branches.filter((branch) => chosen.has(branch.name));
  const losing = selected.filter((branch) => branch.unmerged);
  const disabled = busy || deleting;
  return (
    <Modal
      title="Clean up branches"
      className="cleanup-dialog"
      onClose={() => !deleting && onClose()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!selected.length || disabled) return;
          setDeleting(true);
          void onMutate({
            action: 'branches_delete',
            branches: selected.map(({ name, oid }) => ({ name, oid })),
          })
            .then((done) => {
              if (done) onClose();
              // Something moved since it was listed: look again.
              else setAttempt((count) => count + 1);
            })
            .finally(() => setDeleting(false));
        }}
      >
        <p className="dialog-description">
          Local branches that were merged, or whose branch on the remote was deleted. Remote
          branches are not touched.
        </p>
        {error ? (
          <p className="cleanup-message" role="alert">
            {error}
          </p>
        ) : !found ? (
          <p className="subtle-empty loading-message">Checking branches…</p>
        ) : !branches.length ? (
          <p className="subtle-empty">Nothing to clean up.</p>
        ) : (
          <>
            <label className="cleanup-all">
              <input
                type="checkbox"
                checked={selected.length === branches.length}
                ref={(element) => {
                  if (element)
                    element.indeterminate =
                      selected.length > 0 && selected.length < branches.length;
                }}
                disabled={disabled}
                onChange={() =>
                  setChosen(
                    new Set(
                      selected.length === branches.length
                        ? []
                        : branches.map((branch) => branch.name),
                    ),
                  )
                }
              />
              Select all
            </label>
            <ul className="cleanup-list">
              {branches.map((branch) => (
                <li key={branch.name}>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={`Delete ${branch.name}`}
                      checked={chosen.has(branch.name)}
                      disabled={disabled}
                      onChange={() => {
                        const next = new Set(chosen);
                        if (!next.delete(branch.name)) next.add(branch.name);
                        setChosen(next);
                      }}
                    />
                    <span>
                      <strong>{branch.name}</strong>
                      <small className={branch.unmerged ? 'cleanup-unmerged' : undefined}>
                        {reason(branch, found.base)}
                      </small>
                    </span>
                    <time dateTime={branch.date}>{timeAgo(branch.date)}</time>
                  </label>
                </li>
              ))}
            </ul>
            {losing.length > 0 && (
              <p className="cleanup-message" role="status">
                {losing.length === 1 ? losing[0].name : `${losing.length} chosen branches`} may hold
                work you have not merged. If the pull request was squashed, its changes are already
                in {found.base ?? 'the default branch'}.
              </p>
            )}
          </>
        )}
        <div className="modal-actions">
          <button type="button" disabled={deleting} onClick={onClose}>
            {found && !branches.length ? 'Close' : 'Cancel'}
          </button>
          {branches.length > 0 && (
            <button className="danger" disabled={disabled || !selected.length}>
              {deleting && <Spinner />}
              Delete {selected.length} {selected.length === 1 ? 'branch' : 'branches'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
