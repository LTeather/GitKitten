import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { errorMessage, shortRef, type Mutation, type Reference, type Snapshot } from '../types';
import { BranchFilter, BranchList } from './BranchPicker';
import { Modal } from './Modal';

interface Props {
  snapshot: Snapshot;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

/** Commits the chosen branch would bring in, or why that is unknown. */
type Count =
  | { status: 'loading' }
  | { status: 'ready'; commits: number }
  | { status: 'error'; message: string };

/** Pick a branch and merge it into the current one with a merge commit. */
export function MergeDialog({ snapshot, busy, onMutate, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Reference | null>(null);
  const [count, setCount] = useState<Count | null>(null);
  const [merging, setMerging] = useState(false);
  const filter = useRef<HTMLInputElement>(null);
  // The dialog focuses its close button on opening; start in the filter instead.
  useEffect(() => filter.current?.focus(), []);

  // Recount when the choice or the branch tips move; a stale answer never lands.
  const tip = snapshot.references.find((ref) => ref.name === selected?.name)?.oid;
  const head = snapshot.references.find((ref) => ref.current)?.oid;
  useEffect(() => {
    if (!selected) return setCount(null);
    let current = true;
    setCount({ status: 'loading' });
    api
      .mergeCount(snapshot.root, selected.name)
      .then((commits) => current && setCount({ status: 'ready', commits }))
      .catch((error) => current && setCount({ status: 'error', message: errorMessage(error) }));
    return () => {
      current = false;
    };
  }, [snapshot.root, selected?.name, tip, head]);

  async function merge() {
    if (!selected) return;
    setMerging(true);
    // Conflicts and failures surface in the workspace and toasts, not here.
    await onMutate({ action: 'merge', value: selected.name });
    setMerging(false);
    onClose();
  }

  const name = selected ? shortRef(selected.name) : '';
  const upToDate = count?.status === 'ready' && count.commits === 0;
  return (
    <Modal title={`Merge into ${snapshot.branch}`} className="merge-dialog" onClose={onClose}>
      <div className="merge-dialog-body">
        <BranchFilter inputRef={filter} query={query} onQuery={setQuery} />
        <BranchList
          snapshot={snapshot}
          query={query}
          label="Branch to merge"
          isSelected={(ref) => ref.name === selected?.name}
          // A branch cannot merge into itself.
          isDisabled={(ref) => ref.current || busy || merging}
          onPick={setSelected}
        />
      </div>
      <div className="modal-actions merge-actions">
        <p className="merge-summary" role="status">
          {!selected || !count ? (
            'Choose a branch to merge.'
          ) : count.status === 'loading' ? (
            'Counting commits…'
          ) : count.status === 'error' ? (
            count.message
          ) : upToDate ? (
            <>
              This branch is up to date with <strong>{name}</strong>.
            </>
          ) : (
            <>
              This will merge{' '}
              <strong>
                {count.commits} {count.commits === 1 ? 'commit' : 'commits'}
              </strong>{' '}
              from <strong>{name}</strong> into <strong>{snapshot.branch}</strong>.
            </>
          )}
        </p>
        <button
          className="primary"
          disabled={!selected || busy || merging || upToDate || count?.status === 'loading'}
          onClick={() => void merge()}
        >
          {merging
            ? 'Merging…'
            : selected && !upToDate
              ? `Merge ${name} into ${snapshot.branch}`
              : 'Create a merge commit'}
        </button>
      </div>
    </Modal>
  );
}
