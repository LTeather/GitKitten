import { useEffect, useMemo, useRef, useState } from 'react';
import type { CommitSelection } from '../hooks/useCommitSelection';
import { fileRange } from '../fileSelection';
import { exclusionRequest } from '../diff';
import { api } from '../api';
import { inSandbox } from '../sandbox/flag';
import { ContextMenu, useContextMenu, type MenuItem } from './ContextMenu';
import { FileIcon } from './FileIcon';
import { Archive, Check, Search, Wrench } from 'lucide-react';
import { FileStatusIcon } from './FileStatusIcon';
import { LineCounts } from './LineCounts';
import {
  errorMessage,
  isConflicted,
  isResumable,
  type Commit,
  type FileChange,
  type FileSelection,
  type Mutation,
  type Snapshot,
} from '../types';

interface Props {
  snapshot: Snapshot;
  selection: CommitSelection;
  busy: boolean;
  selectedPath?: string;
  avatarUrl?: string | null;
  onStashes: () => void;
  onError: (message: string) => void;
  onFile: (selection: FileSelection) => void;
  onMutate: (request: Mutation) => Promise<boolean>;
  onConfirm: (title: string, message: string, request: Mutation) => void;
  /** A message to put back in the composer, such as an undone commit's. */
  restoredMessage?: string | null;
  onRestored?: () => void;
  /** The latest commit, when it can still be undone (unpushed, single parent). */
  lastCommit?: Commit | null;
  onUndo?: () => void;
}

/** "just now", "5 minutes ago", "3 hours ago", then a date. */
function committedAgo(date: string, now = Date.now()) {
  const minutes = Math.floor((now - new Date(date).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `on ${new Date(date).toLocaleDateString()}`;
}

export function ChangesPanel({
  snapshot,
  selection,
  busy,
  selectedPath,
  avatarUrl,
  onStashes,
  onError,
  onFile,
  onMutate,
  onConfirm,
  restoredMessage,
  onRestored,
  lastCommit,
  onUndo,
}: Props) {
  const menus = useContextMenu();
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  // Fill an empty composer only; never overwrite a message being written.
  useEffect(() => {
    if (restoredMessage == null) return;
    if (!summary.trim() && !description.trim()) {
      const [first, ...rest] = restoredMessage.split('\n');
      setSummary(first);
      setDescription(rest.join('\n').trim());
    }
    onRestored?.();
    // Runs only when a new message arrives, not as the draft changes.
  }, [restoredMessage]);
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [highlighted, setHighlighted] = useState<Set<string>>(
    () => new Set(selectedPath ? [selectedPath] : []),
  );
  const rowAnchor = useRef<string | null>(null);
  const checkboxAnchor = useRef<string | null>(null);
  const { selected, isPartial } = selection;
  const selectAll = useRef<HTMLInputElement>(null);
  /** Double-click opens a changed file in its default program. */
  const openFile = (file: FileChange) => {
    if (inSandbox()) return onError('Opening files is available in the desktop app.');
    if (file.worktree === 'D') return onError(`${file.path} has been deleted.`);
    void api
      .fileAction(snapshot.root, file.path, 'open')
      .catch((error) => onError(errorMessage(error)));
  };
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
    if (selectAll.current) selectAll.current.indeterminate = someVisible && !allVisible;
  }, [someVisible, allVisible]);

  useEffect(() => {
    setHighlighted((current) => {
      const next = new Set(
        visible.filter((file) => current.has(file.path)).map((file) => file.path),
      );
      return next.size === current.size ? current : next;
    });
  }, [visible]);

  function selectRow(file: FileChange, shift: boolean, additive: boolean) {
    const range = fileRange(
      visible.map((file) => file.path),
      rowAnchor.current,
      file.path,
    );
    setHighlighted((current) => {
      if (shift) return new Set(additive ? [...current, ...range] : range);
      if (additive) {
        const next = new Set(current);
        if (next.has(file.path)) next.delete(file.path);
        else next.add(file.path);
        return next;
      }
      return new Set([file.path]);
    });
    if (!shift) rowAnchor.current = file.path;
    preview(file);
  }

  function preview(file: FileChange) {
    onFile({
      file,
      source: isConflicted(file) ? 'conflict' : file.index === '?' ? 'untracked' : 'working',
    });
  }

  return (
    <div className="changes-panel">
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
            selection.setMany(
              selectable.map((file) => file.path),
              !allVisible,
            )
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
                  data-tooltip="Leave out the commit that stopped and carry on"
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
          return (
            <div
              className={`change-item ${selectedPath === file.path ? 'active' : ''} ${highlighted.has(file.path) ? 'row-selected' : ''}`}
              key={file.path}
              onContextMenu={(event) => {
                const chosen = highlighted.has(file.path)
                  ? snapshot.files.filter((change) => highlighted.has(change.path))
                  : [file];
                const paths = chosen.map((change) => change.path);
                const multiple = paths.length > 1;
                if (!highlighted.has(file.path)) {
                  setHighlighted(new Set(paths));
                  rowAnchor.current = file.path;
                }
                const blocked = busy || !!snapshot.operation || chosen.some(isConflicted);
                const disabled =
                  blocked && 'Wait for the current operation or resolve conflicts first.';
                const copy = (text: string) =>
                  void navigator.clipboard
                    .writeText(text)
                    .catch(() => onError('Could not copy the file path.'));
                const external = (action: 'reveal' | 'editor' | 'open') =>
                  void api
                    .fileAction(snapshot.root, file.path, action)
                    .catch((error) => onError(errorMessage(error)));
                const externalDisabled = multiple
                  ? 'Choose one file to open.'
                  : inSandbox()
                    ? 'Available in the desktop app.'
                    : file.worktree === 'D' && 'This file has been deleted.';
                const parent = file.path.includes('/')
                  ? file.path.slice(0, file.path.lastIndexOf('/'))
                  : '';
                const filename = file.path.split('/').pop() ?? '';
                const extension =
                  filename.lastIndexOf('.') > 0
                    ? filename.slice(filename.lastIndexOf('.') + 1)
                    : '';
                const ignore = (action: string) => void onMutate({ action, paths });
                const items: MenuItem[] = [
                  {
                    label: multiple
                      ? `Discard changes in ${paths.length} files…`
                      : 'Discard changes…',
                    danger: true,
                    disabled:
                      disabled ||
                      (chosen.some((change) => !!change.originalPath) &&
                        'Discard renamed files explicitly.'),
                    onSelect: () =>
                      onConfirm(
                        'Discard file changes?',
                        `Discard all staged and unstaged changes to ${multiple ? `${paths.length} selected files` : file.path}? Untracked files will be deleted. This cannot be undone.`,
                        { action: 'discard_file', paths },
                      ),
                  },
                  {
                    label: multiple
                      ? `Include ${paths.length} files in commit`
                      : 'Include file in commit',
                    disabled,
                    onSelect: () => selection.setMany(paths, true),
                  },
                  {
                    label: multiple
                      ? `Exclude ${paths.length} files from commit`
                      : 'Exclude file from commit',
                    disabled,
                    onSelect: () => selection.setMany(paths, false),
                  },
                  'separator',
                  {
                    label: multiple
                      ? 'Ignore selected files (add to .gitignore)'
                      : 'Ignore file (add to .gitignore)',
                    disabled,
                    onSelect: () => ignore('ignore_file'),
                  },
                  {
                    label: 'Ignore folder (add to .gitignore)',
                    disabled:
                      disabled ||
                      (multiple && 'Choose one folder to ignore.') ||
                      (!parent && 'This file is in the repository root.'),
                    onSelect: () => ignore('ignore_folder'),
                  },
                  {
                    label: extension
                      ? `Ignore all .${extension} files (add to .gitignore)`
                      : 'Ignore file extension',
                    disabled:
                      disabled ||
                      (multiple && 'Choose one extension to ignore.') ||
                      (!extension && 'This file has no extension.'),
                    onSelect: () => ignore('ignore_extension'),
                  },
                  'separator',
                  {
                    label: multiple ? 'Copy selected file paths' : 'Copy file path',
                    onSelect: () =>
                      copy(
                        paths
                          .map((path) => `${snapshot.root.replace(/[\\/]$/, '')}/${path}`)
                          .join('\n'),
                      ),
                  },
                  {
                    label: multiple
                      ? 'Copy selected relative file paths'
                      : 'Copy relative file path',
                    onSelect: () => copy(paths.join('\n')),
                  },
                  'separator',
                  {
                    label: 'Show in file manager',
                    disabled: externalDisabled,
                    onSelect: () => external('reveal'),
                  },
                  {
                    label: 'Open in Visual Studio Code',
                    disabled: externalDisabled,
                    onSelect: () => external('editor'),
                  },
                  {
                    label: 'Open with default program',
                    disabled: externalDisabled,
                    onSelect: () => external('open'),
                  },
                ];
                menus.open(event, `Actions for ${file.path}`, items);
              }}
            >
              <input
                type="checkbox"
                aria-label={`Include ${file.path} in commit`}
                ref={(element) => {
                  if (element) element.indeterminate = isPartial(file.path);
                }}
                data-tooltip={isPartial(file.path) ? 'Some changes selected' : undefined}
                checked={!conflict && selected.has(file.path)}
                disabled={busy || conflict}
                onClick={(event) => {
                  const paths = event.shiftKey
                    ? fileRange(
                        selectable.map((change) => change.path),
                        checkboxAnchor.current,
                        file.path,
                      )
                    : [file.path];
                  selection.setMany(paths, !selected.has(file.path));
                  if (!event.shiftKey) checkboxAnchor.current = file.path;
                }}
                onChange={() => {}}
              />
              <button
                className="change-file"
                data-tooltip={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
                aria-pressed={highlighted.has(file.path)}
                onClick={(event) => selectRow(file, event.shiftKey, event.ctrlKey || event.metaKey)}
                onDoubleClick={() => openFile(file)}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
                    event.preventDefault();
                    event.stopPropagation();
                    setHighlighted(new Set(visible.map((change) => change.path)));
                    return;
                  }
                  const current = visible.findIndex((change) => change.path === file.path);
                  const next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? visible.length - 1
                        : event.key === 'ArrowUp'
                          ? Math.max(0, current - 1)
                          : event.key === 'ArrowDown'
                            ? Math.min(visible.length - 1, current + 1)
                            : -1;
                  if (next >= 0) {
                    event.preventDefault();
                    if (!rowAnchor.current) rowAnchor.current = file.path;
                    selectRow(visible[next], event.shiftKey, event.ctrlKey || event.metaKey);
                    event.currentTarget
                      .closest('.changes-files')
                      ?.querySelectorAll<HTMLButtonElement>('.change-file')
                      [next]?.focus();
                  }
                }}
              >
                <FileIcon path={file.path} />
                <span className="change-file-name">{file.path}</span>
              </button>
              <LineCounts additions={file.additions} deletions={file.deletions} />
              {conflict && (
                <>
                  <button
                    data-tooltip="Open external merge tool"
                    aria-label="Open external merge tool"
                    disabled={busy}
                    onClick={() => void onMutate({ action: 'mergetool', paths: [file.path] })}
                  >
                    <Wrench size={13} />
                  </button>
                  <button
                    data-tooltip="Mark resolved"
                    aria-label="Mark resolved"
                    disabled={busy}
                    onClick={() => void onMutate({ action: 'stage', paths: [file.path] })}
                  >
                    <Check size={13} />
                  </button>
                </>
              )}
              <FileStatusIcon file={file} />
            </div>
          );
        })}
      </div>
      <ContextMenu menu={menus.menu} onClose={menus.close} />
      {!!snapshot.stashes.length && (
        <button className="stashed-changes" onClick={onStashes}>
          <Archive size={16} />
          <strong>Stashed changes</strong>
          <span className="badge">{snapshot.stashes.length}</span>
        </button>
      )}
      {lastCommit && onUndo && (
        <div className="last-commit" role="group" aria-label="Last commit">
          <div>
            <small>Committed {committedAgo(lastCommit.date)}</small>
            <strong data-tooltip={lastCommit.subject}>{lastCommit.subject}</strong>
          </div>
          <button
            disabled={busy || !!snapshot.operation}
            data-tooltip="Undo this commit and keep its changes"
            onClick={onUndo}
          >
            Undo
          </button>
        </div>
      )}
      <form
        className="commit-composer"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          const value = summary.trim() + (description.trim() ? `\n\n${description.trimEnd()}` : '');
          const paths = snapshot.files
            .filter((file) => selected.has(file.path))
            .map((file) => file.path);
          const hunks = paths
            .filter(isPartial)
            .map((path) => exclusionRequest(path, selection.excluded[path]));
          void onMutate({
            action: 'commit_selected',
            value,
            paths,
            ...(hunks.length ? { hunks } : {}),
          }).then((success) => {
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
        <button className="primary wide" disabled={!ready} data-tooltip="⌘ / Ctrl + Enter">
          <Check size={15} />
          <span>
            Commit {selectedCount} {selectedCount === 1 ? 'file' : 'files'} to {snapshot.branch}
          </span>
        </button>
      </form>
    </div>
  );
}
