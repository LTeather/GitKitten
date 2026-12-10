import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, GitBranchPlus } from 'lucide-react';
import { defaultBranch } from '../branches';
import { shortRef, type Commit, type Mutation, type Reference, type Snapshot } from '../types';
import { BranchFilter, BranchList } from './BranchPicker';
import { ChoicePicker } from './ChoicePicker';
import { Modal } from './Modal';

interface Props {
  snapshot: Snapshot;
  /** Oldest first, so they apply in history order. */
  commits: Commit[];
  /** The full name of a branch to start with chosen, as when a commit is dropped on it. */
  branch?: string;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

/** Characters Git refuses in a branch name; spaces become hyphens as the name is typed. */
const INVALID_NAME = /[~^:?*[\\\x00-\x20\x7f]|\.\.|@\{|^[-.]|[./]$|\.lock$|\/\//;

/**
 * Pick a local branch and copy commits onto it, as in GitHub Desktop: GitKitten
 * switches to that branch, or creates a new one, and applies them there, oldest first.
 */
export function CherryPickDialog({ snapshot, commits, branch, busy, onMutate, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Reference | null>(
    () => snapshot.references.find((ref) => ref.name === branch) ?? null,
  );
  // A new branch, named here and started from the default or the current branch.
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const fallback = defaultBranch(snapshot);
  const [basedOn, setBasedOn] = useState(fallback ?? snapshot.branch);
  const filter = useRef<HTMLInputElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  // The dialog focuses its close button on opening; start in the filter or name instead.
  useEffect(() => (creating ? nameField.current : filter.current)?.focus(), [creating]);

  const count = `${commits.length} ${commits.length === 1 ? 'commit' : 'commits'}`;
  const localTip = (name: string) =>
    snapshot.references.find((ref) => ref.name === `refs/heads/${name}`)?.oid;
  // Switching branches would carry tracked changes along, into the picked commits' way.
  const changed = snapshot.files.some((file) => file.index !== '?');
  const tips = new Set(snapshot.references.filter((ref) => ref.current).map((ref) => ref.oid));

  const branchName = newName.trim().replace(/\s+/g, '-');
  const base = localTip(basedOn);
  const name = creating ? branchName : selected ? shortRef(selected.name) : '';
  const reason = creating
    ? !branchName
      ? 'Name the new branch.'
      : INVALID_NAME.test(branchName)
        ? `${branchName} is not a valid branch name.`
        : localTip(branchName)
          ? `A branch named ${branchName} already exists.`
          : !base
            ? `${basedOn} no longer exists.`
            : changed
              ? `Commit or stash your changes before switching to ${branchName}.`
              : null
    : !selected
      ? `Choose a branch to copy ${count} to.`
      : selected.current && commits.some((commit) => tips.has(commit.oid))
        ? `The tip of ${name} is already on it.`
        : !selected.current && changed
          ? `Commit or stash your changes before switching to ${name}.`
          : null;

  function pick() {
    if (reason || (!creating && !selected)) return;
    // Progress, conflicts and failures show in the workspace and toasts, not here.
    onClose();
    const oids = commits.map((commit) => commit.oid);
    const where = creating
      ? { target: branchName, base }
      : selected!.current
        ? {}
        : { target: name };
    void onMutate({
      ...(oids.length === 1
        ? { action: 'cherry_pick', value: oids[0] }
        : { action: 'cherry_pick_many', oids }),
      ...where,
    });
  }

  // Both are offered only when they differ, as GitHub Desktop does.
  const bases = [...new Set([fallback, snapshot.branch].filter((item): item is string => !!item))];
  return (
    <Modal
      title={`Cherry-pick ${count} to a branch`}
      className="merge-dialog cherry-pick-dialog"
      onClose={onClose}
    >
      {creating ? (
        <form
          className="merge-dialog-body reword-fields cherry-pick-new"
          onSubmit={(event) => {
            event.preventDefault();
            pick();
          }}
        >
          <button type="button" className="cherry-pick-back" onClick={() => setCreating(false)}>
            <ArrowLeft size={14} aria-hidden="true" /> Choose an existing branch
          </button>
          <label htmlFor="cherry-pick-name">Name</label>
          <input
            id="cherry-pick-name"
            ref={nameField}
            autoComplete="off"
            spellCheck={false}
            placeholder="feature/my-branch"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
          {branchName && branchName !== newName.trim() && (
            <p className="cherry-pick-hint">
              Will be created as <strong>{branchName}</strong>.
            </p>
          )}
          {bases.length > 1 && (
            <>
              <label htmlFor="cherry-pick-base">Based on</label>
              <ChoicePicker
                id="cherry-pick-base"
                label="Based on"
                value={basedOn}
                choices={bases.map((item) => ({
                  value: item,
                  label:
                    item === fallback ? `${item} (default branch)` : `${item} (current branch)`,
                }))}
                onChange={setBasedOn}
              />
            </>
          )}
        </form>
      ) : (
        <div className="merge-dialog-body">
          <div className="cherry-pick-filter">
            <BranchFilter inputRef={filter} query={query} onQuery={setQuery} />
            <button
              type="button"
              onClick={() => {
                // A filter that matches nothing is usually the name wanted.
                if (!newName && query.trim()) setNewName(query.trim());
                setCreating(true);
              }}
            >
              <GitBranchPlus size={14} aria-hidden="true" /> New branch
            </button>
          </div>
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
      )}
      <div className="modal-actions merge-actions">
        <p className="merge-summary" role="status">
          {reason ??
            (creating ? (
              <>
                This will create <strong>{name}</strong> from <strong>{basedOn}</strong> and apply{' '}
                <strong>{count}</strong> there.
              </>
            ) : selected?.current ? (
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
          {name ? `Cherry-pick ${count} to ${name}` : `Cherry-pick ${count}`}
        </button>
      </div>
    </Modal>
  );
}
