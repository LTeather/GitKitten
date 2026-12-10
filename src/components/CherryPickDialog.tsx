import { useEffect, useRef, useState } from 'react';
import { shortRef, type Commit, type Mutation, type Reference, type Snapshot } from '../types';
import { BranchFilter, BranchList } from './BranchPicker';
import { Modal } from './Modal';

interface Props {
  snapshot: Snapshot;
  /** Oldest first, so they apply in history order. */
  commits: Commit[];
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

/**
 * Pick a local branch and copy commits onto it, as in GitHub Desktop: GitKitten
 * switches to that branch and applies them there, oldest first.
 */
export function CherryPickDialog({ snapshot, commits, busy, onMutate, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Reference | null>(null);
  const filter = useRef<HTMLInputElement>(null);
  // The dialog focuses its close button on opening; start in the filter instead.
  useEffect(() => filter.current?.focus(), []);

  const count = `${commits.length} ${commits.length === 1 ? 'commit' : 'commits'}`;
  const name = selected ? shortRef(selected.name) : '';
  // Switching branches would carry tracked changes along, into the picked commits' way.
  const changed = snapshot.files.some((file) => file.index !== '?');
  const tips = new Set(snapshot.references.filter((ref) => ref.current).map((ref) => ref.oid));
  // The current branch's tip is already on it; another branch can take it.
  const reason = !selected
    ? `Choose a branch to copy ${count} to.`
    : selected.current && commits.some((commit) => tips.has(commit.oid))
      ? `The tip of ${name} is already on it.`
      : !selected.current && changed
        ? `Commit or stash your changes before switching to ${name}.`
        : null;

  function pick() {
    if (!selected || reason) return;
    // Progress, conflicts and failures show in the workspace and toasts, not here.
    onClose();
    const oids = commits.map((commit) => commit.oid);
    void onMutate({
      ...(oids.length === 1
        ? { action: 'cherry_pick', value: oids[0] }
        : { action: 'cherry_pick_many', oids }),
      ...(selected.current ? {} : { target: name }),
    });
  }

  return (
    <Modal
      title={`Cherry-pick ${count} to a branch`}
      className="merge-dialog cherry-pick-dialog"
      onClose={onClose}
    >
      <div className="merge-dialog-body">
        <BranchFilter inputRef={filter} query={query} onQuery={setQuery} />
        <BranchList
          snapshot={snapshot}
          query={query}
          label="Branch to cherry-pick to"
          include={(ref) => ref.name.startsWith('refs/heads/')}
          isSelected={(ref) => ref.name === selected?.name}
          isDisabled={() => busy}
          onPick={setSelected}
        />
      </div>
      <div className="modal-actions merge-actions">
        <p className="merge-summary" role="status">
          {reason ??
            (selected?.current ? (
              <>
                This will apply <strong>{count}</strong> to <strong>{name}</strong>, the current
                branch.
              </>
            ) : (
              <>
                This will switch to <strong>{name}</strong> and apply <strong>{count}</strong>{' '}
                there. If one conflicts, resolve it and continue, or abort.
              </>
            ))}
        </p>
        <button className="primary" disabled={!!reason || busy} onClick={pick}>
          {selected ? `Cherry-pick ${count} to ${name}` : `Cherry-pick ${count}`}
        </button>
      </div>
    </Modal>
  );
}
