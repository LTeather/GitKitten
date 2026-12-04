import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileMinus2, FilePenLine, FilePlus2, Search, Undo2, Wrench } from 'lucide-react';
import {
  isConflicted,
  isResumable,
  type FileChange,
  type FileSelection,
  type Mutation,
  type Snapshot,
} from '../types';

interface Props {
  snapshot: Snapshot;
  busy: boolean;
  selectedPath?: string;
  avatarUrl?: string | null;
  onFile: (selection: FileSelection) => void;
  onMutate: (request: Mutation) => Promise<boolean>;
  onConfirm: (title: string, message: string, request: Mutation) => void;
}

export function ChangesPanel({
  snapshot,
  busy,
  selectedPath,
  avatarUrl,
  onFile,
  onMutate,
  onConfirm,
}: Props) {
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(
    () => new Set(snapshot.files.filter((file) => !isConflicted(file)).map((file) => file.path)),
  );
  const knownPaths = useRef(new Set(snapshot.files.map((file) => file.path)));
  const selectAll = useRef<HTMLInputElement>(null);
  const visible = useMemo(
    () => snapshot.files.filter((file) => file.path.toLowerCase().includes(filter.toLowerCase())),
    [snapshot.files, filter],
  );
  const selectable = visible.filter((file) => !isConflicted(file));
  const selectedCount = snapshot.files.filter(
    (file) => selected.has(file.path) && !isConflicted(file),
  ).length;
  const allVisible = selectable.length > 0 && selectable.every((file) => selected.has(file.path));
  const someVisible = selectable.some((file) => selected.has(file.path));
  const conflicts = snapshot.files.some(isConflicted);
  const resumable = isResumable(snapshot.operation);
  const ready = !busy && !snapshot.operation && !conflicts && selectedCount > 0 && !!summary.trim();

  useEffect(() => {
    const previous = knownPaths.current;
    setSelected(
      (current) =>
        new Set(
          snapshot.files
            .filter(
              (file) => !isConflicted(file) && (current.has(file.path) || !previous.has(file.path)),
            )
            .map((file) => file.path),
        ),
    );
    knownPaths.current = new Set(snapshot.files.map((file) => file.path));
  }, [snapshot.files]);
  useEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = someVisible && !allVisible;
  }, [someVisible, allVisible]);

  function toggle(path: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }
  function preview(file: FileChange) {
    onFile({ file, source: file.index === '?' ? 'untracked' : 'working' });
  }

  return (
    <div className="changes-panel">
      <div className="inspector-title">
        <h3>Changes</h3>
        <span className="badge">{snapshot.files.length}</span>
      </div>
      <div className="changes-filter">
        <Search size={14} />
        <input
          aria-label="Filter changed files"
          placeholder="Filter files"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      </div>
      <label className="changes-select-all">
        <input
          ref={selectAll}
          type="checkbox"
          aria-label="Select all visible files"
          checked={allVisible}
          disabled={busy || !selectable.length}
          onChange={() =>
            setSelected((current) => {
              const next = new Set(current);
              selectable.forEach((file) => {
                if (allVisible) next.delete(file.path);
                else next.add(file.path);
              });
              return next;
            })
          }
        />
        <strong>
          {snapshot.files.length} changed {snapshot.files.length === 1 ? 'file' : 'files'}
        </strong>
        {filter && <span>{visible.length} shown</span>}
      </label>
      {snapshot.operation && (
        <div className="operation-notice" role="status">
          <strong>{snapshot.operation} in progress</strong>
          <p>
            {resumable
              ? conflicts
                ? 'Resolve conflicts and mark each file resolved, then continue.'
                : `Continue to finish the ${snapshot.operation}.`
              : 'Complete or abort this operation in your terminal.'}
          </p>
          {resumable && (
            <div className="button-row">
              <button
                disabled={busy || conflicts}
                onClick={() => void onMutate({ action: 'operation_continue' })}
              >
                Continue {snapshot.operation}
              </button>
              {snapshot.operation !== 'merge' && (
                <button
                  disabled={busy}
                  title="Leave out the commit that stopped and carry on"
                  onClick={() =>
                    onConfirm(
                      'Skip this commit?',
                      `Leave out the commit that stopped the ${snapshot.operation} and continue with the rest? Its changes will not be applied.`,
                      { action: 'operation_skip' },
                    )
                  }
                >
                  Skip commit
                </button>
              )}
              <button
                disabled={busy}
                onClick={() =>
                  onConfirm(
                    `Abort ${snapshot.operation}?`,
                    `Return to the state before the ${snapshot.operation} started using git ${snapshot.operation} --abort?`,
                    { action: 'operation_abort' },
                  )
                }
              >
                Abort
              </button>
            </div>
          )}
        </div>
      )}
      <div className="changes-files checklist">
        {!visible.length && (
          <p className="subtle-empty">
            {snapshot.files.length ? 'No matching files.' : 'No local changes.'}
          </p>
        )}
        {visible.map((file) => {
          const conflict = isConflicted(file);
          const added = file.index === '?' || file.index === 'A';
          const removed = file.index === 'D' || file.worktree === 'D';
          return (
            <div
              className={`change-item ${selectedPath === file.path ? 'active' : ''}`}
              key={file.path}
            >
              <input
                type="checkbox"
                aria-label={`Include ${file.path} in commit`}
                checked={!conflict && selected.has(file.path)}
                disabled={busy || conflict}
                onChange={() => toggle(file.path)}
              />
              <button
                className="change-file"
                title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
                onClick={() => preview(file)}
              >
                <span>{file.path}</span>
              </button>
              {conflict && (
                <>
                  <button
                    title="Open external merge tool"
                    disabled={busy}
                    onClick={() => void onMutate({ action: 'mergetool', paths: [file.path] })}
                  >
                    <Wrench size={13} />
                  </button>
                  <button
                    title="Mark resolved"
                    disabled={busy}
                    onClick={() => void onMutate({ action: 'stage', paths: [file.path] })}
                  >
                    <Check size={13} />
                  </button>
                </>
              )}
              {!conflict && file.index !== '?' && file.worktree !== ' ' && (
                <button
                  className="discard-file"
                  title="Discard unstaged changes"
                  disabled={busy}
                  onClick={() =>
                    onConfirm(
                      'Discard changes?',
                      `Discard unstaged edits to ${file.path}? This cannot be undone by GitKitten.`,
                      { action: 'discard', paths: [file.path] },
                    )
                  }
                >
                  <Undo2 size={13} />
                </button>
              )}
              <span
                className="change-status"
                title={conflict ? 'Conflicted' : added ? 'Added' : removed ? 'Deleted' : 'Modified'}
              >
                {conflict ? (
                  <span className="file-status conflict">!</span>
                ) : added ? (
                  <FilePlus2 className="file-added" size={14} />
                ) : removed ? (
                  <FileMinus2 className="file-removed" size={14} />
                ) : (
                  <FilePenLine className="file-modified" size={14} />
                )}
              </span>
            </div>
          );
        })}
      </div>
      <form
        className="commit-composer"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          const value = summary.trim() + (description.trim() ? `\n\n${description.trimEnd()}` : '');
          const paths = snapshot.files
            .filter((file) => selected.has(file.path))
            .map((file) => file.path);
          void onMutate({ action: 'commit_selected', value, paths }).then((success) => {
            if (success) {
              setSummary('');
              setDescription('');
            }
          });
        }}
      >
        <div className="commit-summary-row">
          {avatarUrl && failedAvatar !== avatarUrl && (
            <img
              className="commit-avatar"
              src={avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setFailedAvatar(avatarUrl)}
            />
          )}
          <input
            aria-label="Commit summary"
            placeholder="Summary (required)"
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) event.preventDefault();
            }}
            disabled={busy || !!snapshot.operation}
            required
          />
        </div>
        <textarea
          aria-label="Commit description"
          placeholder="Description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={4}
          disabled={busy || !!snapshot.operation}
        />
        <div className="composer-hint">
          <span>{selectedCount} selected · full files</span>
          <span>⌘ / Ctrl + Enter</span>
        </div>
        <button className="primary wide" disabled={!ready}>
          <Check size={15} />
          <span>
            Commit {selectedCount} {selectedCount === 1 ? 'file' : 'files'} to {snapshot.branch}
          </span>
        </button>
      </form>
    </div>
  );
}
