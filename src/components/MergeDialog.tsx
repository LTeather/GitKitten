import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, ChevronDown } from 'lucide-react';
import { api } from '../api';
import {
  errorMessage,
  shortRef,
  type MergePreflight,
  type Mutation,
  type Reference,
  type Snapshot,
} from '../types';
import { BranchFilter, BranchList } from './BranchPicker';
import { Modal } from './Modal';
import { Spinner } from './Spinner';

interface Props {
  snapshot: Snapshot;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  /** `merging` when the dialog closes because the merge starts. */
  onClose: (merging?: boolean) => void;
}

/** Commits the chosen branch would bring in, or why that is unknown. */
type Count =
  | { status: 'loading' }
  | { status: 'ready'; commits: number }
  | { status: 'error'; message: string };

type Method = 'merge' | 'merge_squash' | 'rebase';
const METHODS: { method: Method; label: string; description: string }[] = [
  {
    method: 'merge',
    label: 'Create a merge commit',
    description:
      'The commits from the selected branch will be added to the current branch via a merge commit.',
  },
  {
    method: 'merge_squash',
    label: 'Squash and merge',
    description:
      'The commits in the selected branch will be combined into one commit in the current branch.',
  },
  {
    method: 'rebase',
    label: 'Rebase',
    description:
      'The commits from the current branch will be replayed on top of the selected branch. This rewrites its history; GitKitten does not force-push.',
  },
];

/** Pick a branch and bring its commits into the current one. */
export function MergeDialog({ snapshot, busy, onMutate, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Reference | null>(null);
  const [count, setCount] = useState<Count | null>(null);
  const [method, setMethod] = useState<Method>('merge');
  const [choosing, setChoosing] = useState(false);
  const filter = useRef<HTMLInputElement>(null);
  const methodMenu = useRef<HTMLDivElement>(null);
  const methodToggle = useRef<HTMLButtonElement>(null);
  // The dialog focuses its close button on opening; start in the filter instead.
  useEffect(() => filter.current?.focus(), []);
  useEffect(() => {
    if (choosing) methodMenu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, [choosing]);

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

  // Preview conflicts between the committed tips; never touches refs, index or files.
  const previewKey = selected ? JSON.stringify([snapshot.root, selected.name, tip, head]) : '';
  const [preview, setPreview] = useState<{
    key: string;
    value?: MergePreflight;
    error?: string;
  } | null>(null);
  useEffect(() => {
    if (!selected || !tip || !head || snapshot.operation) return;
    let current = true;
    api
      .mergePreflight(snapshot.root, selected.name)
      .then((value) => {
        if (current && value.head === head && value.target === tip)
          setPreview({ key: previewKey, value });
      })
      .catch((error) => current && setPreview({ key: previewKey, error: errorMessage(error) }));
    return () => {
      current = false;
    };
  }, [previewKey, snapshot.operation]);
  const shownPreview = preview?.key === previewKey ? preview : null;

  function merge() {
    if (!selected) return;
    // Progress, conflicts and failures show in the workspace and toasts, not here.
    onClose(true);
    void onMutate({ action: method, value: selected.name });
  }

  const name = selected ? shortRef(selected.name) : '';
  const upToDate = count?.status === 'ready' && count.commits === 0;
  const commits =
    count?.status === 'ready'
      ? `${count.commits} ${count.commits === 1 ? 'commit' : 'commits'}`
      : '';
  const chosen = METHODS.find((item) => item.method === method)!;
  const disabled = !selected || busy || upToDate || count?.status === 'loading';
  return (
    <Modal
      title={`Merge into ${snapshot.branch}`}
      className="merge-dialog"
      onClose={() => onClose()}
    >
      <div className="merge-dialog-body">
        <BranchFilter inputRef={filter} query={query} onQuery={setQuery} />
        <BranchList
          snapshot={snapshot}
          query={query}
          label="Branch to merge"
          isSelected={(ref) => ref.name === selected?.name}
          // A branch cannot merge into itself.
          isDisabled={(ref) => ref.current || busy}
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
          ) : method === 'merge_squash' ? (
            <>
              This will squash <strong>{commits}</strong> from <strong>{name}</strong> into one
              commit on <strong>{snapshot.branch}</strong>.
            </>
          ) : method === 'rebase' ? (
            <>
              This will replay <strong>{snapshot.branch}</strong> on top of{' '}
              <strong>{commits}</strong> from <strong>{name}</strong>.
            </>
          ) : (
            <>
              This will merge <strong>{commits}</strong> from <strong>{name}</strong> into{' '}
              <strong>{snapshot.branch}</strong>.
            </>
          )}
        </p>
        {selected && count?.status === 'ready' && !upToDate && (
          <MergePreview preview={shownPreview} blocked={!!snapshot.operation} />
        )}
        <div
          className="merge-split"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setChoosing(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && choosing) {
              // Close the menu, not the dialog.
              event.preventDefault();
              event.stopPropagation();
              setChoosing(false);
              methodToggle.current?.focus();
            }
          }}
        >
          {choosing && (
            <div
              className="merge-methods"
              role="menu"
              aria-label="Merge method"
              ref={methodMenu}
              onKeyDown={(event) => {
                if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
                event.preventDefault();
                const items = Array.from(
                  event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
                );
                const at = items.indexOf(document.activeElement as HTMLElement);
                const step = event.key === 'ArrowUp' ? -1 : 1;
                items[(at + step + items.length) % items.length]?.focus();
              }}
            >
              {METHODS.map((item) => (
                <button
                  key={item.method}
                  role="menuitemradio"
                  aria-checked={item.method === method}
                  onClick={() => {
                    setMethod(item.method);
                    setChoosing(false);
                  }}
                >
                  <span className="merge-method-check">
                    {item.method === method && <Check size={14} />}
                  </span>
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
          <button className="primary" disabled={disabled} onClick={merge}>
            {selected && !upToDate
              ? method === 'rebase'
                ? `Rebase ${snapshot.branch} onto ${name}`
                : method === 'merge_squash'
                  ? `Squash and merge ${name} into ${snapshot.branch}`
                  : `Merge ${name} into ${snapshot.branch}`
              : chosen.label}
          </button>
          <button
            className="primary merge-method-toggle"
            aria-label="Choose merge method"
            ref={methodToggle}
            aria-haspopup="menu"
            aria-expanded={choosing}
            // Darkened with the button beside it until there is a branch to merge.
            disabled={disabled}
            onClick={() => setChoosing((open) => !open)}
          >
            <ChevronDown className="turning-chevron" size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Whether the chosen branch's committed tip merges cleanly into the current one. */
function MergePreview({
  preview,
  blocked,
}: {
  preview: { value?: MergePreflight; error?: string } | null;
  blocked: boolean;
}) {
  const conflicts = preview?.value && !preview.value.clean ? preview.value : null;
  const state = blocked
    ? 'blocked'
    : preview?.error
      ? 'error'
      : !preview?.value
        ? 'checking'
        : conflicts
          ? 'risk'
          : 'clean';
  return (
    <section
      className={`merge-preview${conflicts ? ' merge-risk' : preview?.value ? ' merge-clean' : ''}`}
      aria-label="Merge preview"
      aria-live="polite"
    >
      {/* A new line for each state, so an answer fades in rather than replacing the wait. */}
      <div className={`merge-preview-line${state === 'checking' ? '' : ' answered'}`} key={state}>
        {blocked ? (
          <span>Finish the current operation to preview conflicts.</span>
        ) : preview?.error ? (
          <span data-tooltip={preview.error}>Conflict preview unavailable.</span>
        ) : !preview?.value ? (
          <>
            <Spinner size={14} />
            <span>Checking for conflicts…</span>
          </>
        ) : conflicts ? (
          <>
            <AlertTriangle size={14} />
            <span>
              <strong>
                {conflicts.count} conflicting {conflicts.count === 1 ? 'file' : 'files'}
              </strong>{' '}
              will need resolving.
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 size={14} />
            <span>No conflicts. This can be merged automatically.</span>
          </>
        )}
      </div>
      {conflicts && (
        <details>
          <summary>Show files</summary>
          <ul>
            {conflicts.files.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
          {conflicts.count > conflicts.files.length && (
            <p>Showing the first {conflicts.files.length} files.</p>
          )}
        </details>
      )}
    </section>
  );
}
