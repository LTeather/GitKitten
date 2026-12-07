import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { commitsOnlyHere, keepingRefs, remoteCopy, type RemoteCopy } from '../branchDeletion';
import { shortRef, type Commit, type Reference, type Snapshot } from '../types';
import { Modal } from './Modal';

interface Props {
  branch: Reference;
  /** The repository as it was when the dialog opened. */
  snapshot: Snapshot;
  busy: boolean;
  onDelete: (remote?: RemoteCopy) => void;
  onClose: () => void;
}

/** Delete a local branch and, when ticked, the same branch on its remote. */
export function DeleteBranchDialog({ branch, snapshot, busy, onDelete, onClose }: Props) {
  const name = shortRef(branch.name);
  const copy = remoteCopy(name, snapshot);
  const [alsoRemote, setAlsoRemote] = useState(false);
  // The branch's commits that each other branch lacks; null when that is unknown.
  const [missing, setMissing] = useState<{ ref: string; commits: Commit[] }[] | null>();
  useEffect(() => {
    let current = true;
    void Promise.all(
      keepingRefs(name, snapshot).map(async (ref) => ({
        ref,
        commits: (await api.compare(snapshot.root, ref, branch.name)).ahead,
      })),
    )
      .then((found) => current && setMissing(found))
      .catch(() => current && setMissing(null));
    return () => {
      current = false;
    };
  }, [name, branch.name, snapshot]);

  const kept = missing?.filter((item) => !alsoRemote || item.ref !== copy?.ref.name);
  const unknown = missing === null || kept?.length === 0;
  const losing = kept ? commitsOnlyHere(kept.map((item) => item.commits)) : 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || missing === undefined) return;
    onDelete(alsoRemote ? copy : undefined);
  }

  return (
    <Modal
      title="Delete branch"
      className="delete-branch-dialog"
      initialFocus=".modal-actions button"
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <div className="delete-branch-body">
          <p>
            Delete branch <code>{name}</code>?
          </p>
          {(unknown || losing > 0) && (
            <p className="delete-branch-warning" role="alert">
              {unknown
                ? 'GitKitten could not check whether its commits are on another branch.'
                : `${losing === 1 ? '1 commit was' : `${losing} commits were`} not found on your current branch, the default branch or a remaining remote copy, and may be lost.`}
            </p>
          )}
          {copy && (
            <>
              <p>
                <strong>
                  The branch also exists on {copy.remote}. Do you want to delete it there as well?
                </strong>
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={alsoRemote}
                  onChange={(event) => setAlsoRemote(event.target.checked)}
                />
                Yes, delete this branch on {copy.remote}
              </label>
              {alsoRemote && (
                <p>
                  This removes it for everyone using {copy.remote} and closes any open pull request
                  from it.
                </p>
              )}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="danger" disabled={busy || missing === undefined}>
            Delete
          </button>
        </div>
      </form>
    </Modal>
  );
}
