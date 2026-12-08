import { useEffect, useMemo, useRef, useState } from 'react';
import { chosenChanges, type CommitSelection } from '../hooks/useCommitSelection';
import { useChanged } from '../hooks/useChanged';
import { useStableCallback } from '../hooks/useStableCallback';
import { fileRange } from '../fileSelection';
import { parseCoAuthors, withCoAuthors } from '../coauthors';
import { api } from '../api';
import { inSandbox } from '../sandbox/flag';
import { ContextMenu, useContextMenu, type MenuItem } from './ContextMenu';
import { SleepingKitten } from './SleepingKitten';
import { Fold } from './Fold';
import { FileIcon } from './FileIcon';
import { CoAuthorField } from './CoAuthorField';
import { SuggestField } from './SuggestField';
import {
  Archive,
  Check,
  CircleCheck,
  Info,
  Search,
  ShieldOff,
  TriangleAlert,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { FileStatusIcon } from './FileStatusIcon';
import { LineCounts, totalLines } from './LineCounts';
import { trashName } from '../notifications';
import {
  capitalize,
  errorMessage,
  isConflicted,
  isResumable,
  type Commit,
  type FileChange,
  type FileSelection,
  type Mutation,
  type Snapshot,
} from '../types';
import { emptyDraft, type CommitDraft } from '../commitDraft';
import { displayPath } from '../paths';

interface Props {
  snapshot: Snapshot;
  selection: CommitSelection;
  busy: boolean;
  selectedPath?: string;
  avatarUrl?: string | null;
  /** The history on screen, whose authors are suggested as co-authors. */
  commits: Commit[];
  avatarFor: (author: { email: string }) => string | null;
  onStashes: () => void;
  onError: (message: string) => void;
  onFile: (selection: FileSelection) => void;
  onMutate: (request: Mutation) => Promise<boolean>;
  onConfirm: (title: string, message: string, request: Mutation) => void;
  onFileHistory?: (path: string) => void;
  /** Stash only these files. */
  onStashFiles?: (paths: string[]) => void;
  /** The chosen external editor's name, for "Open in …". */
  editorName?: string;
  onBlame?: (path: string) => void;
  /** The message being written, kept by the app while other panels are open. */
  draft: CommitDraft;
  onDraft: (change: Partial<CommitDraft>) => void;
  /** The latest commit, when it can still be undone (unpushed, single parent). */
  lastCommit?: Commit | null;
  onUndo?: () => void;
  /** The commit being amended: the box replaces it rather than adding one. */
  amending?: { oid: string; subject: string } | null;
  onAmend?: () => void;
  onCancelAmend?: () => void;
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

const GITHUB_FILE_LIMIT = 100 * 1024 * 1024;
const formatSize = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(0)} MB`;

/** Summary lengths to start counting at, and beyond which GitHub cuts them off. */
const SUMMARY_HINT = 50;
const SUMMARY_LIMIT = 72;

/** Whether a click in a file's row was on a control with its own action. */
const onRowControl = (target: EventTarget) =>
  target instanceof Element && !!target.closest('input, button:not(.change-file)');

export function ChangesPanel({
  snapshot,
  selection,
  busy,
  selectedPath,
  avatarUrl,
  commits,
  avatarFor,
  onStashes,
  onError,
  onFile,
  onMutate,
  onConfirm,
  draft,
  onDraft,
  lastCommit,
  onUndo,
  amending,
  onAmend,
  onCancelAmend,
  onFileHistory,
  onBlame,
  onStashFiles,
  editorName = 'Visual Studio Code',
}: Props) {
  const menus = useContextMenu();
  const { summary, description, coAuthors, showCoAuthors } = draft;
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
    if (file.worktree === 'D') return onError(`${displayPath(file.path)} has been deleted.`);
    void api
      .fileAction(snapshot.root, file.path, 'open')
      .catch((error) => onError(errorMessage(error)));
  };
  const visible = useMemo(
    () => snapshot.files.filter((file) => file.path.toLowerCase().includes(filter.toLowerCase())),
    [snapshot.files, filter],
  );
  // The kitten settles down when the last change goes and wakes up when the first one
  // comes, but not when another repository opens.
  const clean = `clean ${snapshot.root}`;
  const dirty = `dirty ${snapshot.root}`;
  const tree = snapshot.files.length ? dirty : clean;
  const settling = useChanged(tree, (before) => before === dirty && tree === clean, 900);
  const waking = useChanged(tree, (before) => before === clean && tree === dirty, 700);
  const totals = useMemo(() => totalLines(snapshot.files), [snapshot.files]);
  const selectable = useMemo(() => visible.filter((file) => !isConflicted(file)), [visible]);
  const selectedCount = snapshot.files.filter(
    (file) => selected.has(file.path) && !isConflicted(file),
  ).length;
  const allVisible = selectable.length > 0 && selectable.every((file) => selected.has(file.path));
  const someVisible = selectable.some((file) => selected.has(file.path));
  const conflicts = snapshot.files.some(isConflicted);
  const resumable = isResumable(snapshot.operation);
  // Co-authors become Co-authored-by trailers; invalid entries block the commit.
  const coAuthorList = parseCoAuthors(showCoAuthors ? coAuthors : '');
  // Amending can change just the message, so it needs no files.
  const [largeWarning, setLargeWarning] = useState<{ path: string; size: number }[] | null>(null);
  /** Commit the chosen files, first warning about files GitHub may refuse. */
  // For one commit only, so it is never remembered.
  const [skipHooks, setSkipHooks] = useState(false);
  function commitNow(confirmedLarge: boolean) {
    if (!ready) return;
    const chosen = chosenChanges(snapshot.files, selection);
    const large = (snapshot.largeFiles ?? []).filter((file) => chosen.paths.includes(file.path));
    if (large.length && !confirmedLarge) {
      setLargeWarning(large);
      return;
    }
    setLargeWarning(null);
    const value = withCoAuthors(
      summary.trim() +
        (description.trim()
          ? `

${description.trimEnd()}`
          : ''),
      coAuthorList.authors,
    );
    void onMutate({
      action: 'commit_selected',
      value,
      ...chosen,
      ...(amending ? { amend: true, base: amending.oid } : {}),
      ...(skipHooks ? { skipHooks } : {}),
    }).then((success) => {
      if (success) {
        onDraft(emptyDraft);
        setSkipHooks(false);
        if (amending) onCancelAmend?.();
      }
    });
  }
  const lengthNote =
    summary.length > SUMMARY_LIMIT
      ? `This summary is ${summary.length} characters long. GitHub cuts it off after ${SUMMARY_LIMIT}, so put the rest in the description.`
      : summary.length > SUMMARY_HINT
        ? `This summary is ${summary.length} characters long. Summaries of up to ${SUMMARY_HINT} are easier to read, and GitHub shows the first ${SUMMARY_LIMIT}.`
        : '';
  const ready =
    !coAuthorList.invalid.length &&
    !busy &&
    !snapshot.operation &&
    !conflicts &&
    (selectedCount > 0 || !!amending) &&
    !!summary.trim();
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

  // The rows call these, which do not change what they show.
  const mutateFiles = useStableCallback(onMutate);
  const confirmFiles = useStableCallback(onConfirm);
  const reportError = useStableCallback(onError);
  const stashFiles = useStableCallback(onStashFiles);
  const showHistory = useStableCallback(onFileHistory);
  const showBlame = useStableCallback(onBlame);
  const openRow = useStableCallback(openFile);
  const clickRow = useStableCallback(selectRow);
  const { setMany } = selection;
  const { open: openMenu } = menus;
  // Thousands of files can change at once, and typing a message changes none of them.
  const fileRows = useMemo(
    () =>
      visible.map((file) => {
        const conflict = isConflicted(file);
        return (
          <div
            className={`change-item ${selectedPath === file.path ? 'active' : ''} ${highlighted.has(file.path) ? 'row-selected' : ''}`}
            key={file.path}
            // The whole row opens the file, apart from its checkbox and conflict buttons.
            onClick={(event) => {
              if (onRowControl(event.target)) return;
              clickRow(file, event.shiftKey, event.ctrlKey || event.metaKey);
              // The arrow keys carry on from the file, wherever its row was clicked.
              event.currentTarget
                .querySelector<HTMLElement>('.change-file')
                ?.focus({ preventScroll: true });
            }}
            onDoubleClick={(event) => {
              if (!onRowControl(event.target)) openRow(file);
            }}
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
                  .catch(() => reportError('Could not copy the file path.'));
              const external = (action: 'reveal' | 'editor' | 'open') =>
                void api
                  .fileAction(snapshot.root, file.path, action)
                  .catch((error) => reportError(errorMessage(error)));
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
                filename.lastIndexOf('.') > 0 ? filename.slice(filename.lastIndexOf('.') + 1) : '';
              const ignore = (action: string) => void mutateFiles({ action, paths });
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
                    confirmFiles(
                      'Discard file changes?',
                      `Discard all staged and unstaged changes to ${multiple ? `${paths.length} selected files` : displayPath(file.path)}? Your current versions, untracked files included, are moved to the ${trashName()} so you can recover them.`,
                      { action: 'discard_file', paths },
                    ),
                },
                {
                  label: multiple
                    ? `Include ${paths.length} files in commit`
                    : 'Include file in commit',
                  disabled,
                  onSelect: () => setMany(paths, true),
                },
                {
                  label: multiple
                    ? `Exclude ${paths.length} files from commit`
                    : 'Exclude file from commit',
                  disabled,
                  onSelect: () => setMany(paths, false),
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
                        .map(
                          (path) =>
                            `${displayPath(snapshot.root).replace(/[\\/]$/, '')}/${displayPath(path)}`,
                        )
                        .join('\n'),
                    ),
                },
                {
                  label: multiple ? 'Copy selected relative file paths' : 'Copy relative file path',
                  onSelect: () => copy(paths.map(displayPath).join('\n')),
                },
                'separator',
                {
                  label: multiple ? `Stash ${paths.length} selected files…` : 'Stash file…',
                  disabled:
                    (busy && 'Wait for the current action to finish.') ||
                    (!!snapshot.operation && `Finish or abort the ${snapshot.operation} first.`),
                  onSelect: () => stashFiles?.(paths),
                },
                {
                  label: 'Show file history',
                  disabled:
                    (multiple && 'Choose one file.') ||
                    (file.index === '?' && 'New files have no history yet.'),
                  onSelect: () => showHistory?.(file.path),
                },
                {
                  label: 'Blame',
                  disabled:
                    (multiple && 'Choose one file.') ||
                    (file.index === '?' && 'New files have no history yet.') ||
                    (file.worktree === 'D' && 'This file has been deleted.'),
                  onSelect: () => showBlame?.(file.path),
                },
                'separator',
                {
                  label: 'Show in file manager',
                  disabled: externalDisabled,
                  onSelect: () => external('reveal'),
                },
                {
                  label: `Open in ${editorName}`,
                  disabled: externalDisabled,
                  onSelect: () => external('editor'),
                },
                {
                  label: 'Open with default program',
                  disabled: externalDisabled,
                  onSelect: () => external('open'),
                },
              ];
              openMenu(event, `Actions for ${displayPath(file.path)}`, items);
            }}
          >
            <input
              type="checkbox"
              aria-label={`Include ${displayPath(file.path)} in commit`}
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
                setMany(paths, !selected.has(file.path));
                if (!event.shiftKey) checkboxAnchor.current = file.path;
              }}
              onChange={() => {}}
            />
            <button
              className="change-file"
              data-file={file.path}
              data-tooltip={displayPath(
                file.originalPath ? `${file.originalPath} → ${file.path}` : file.path,
              )}
              aria-pressed={highlighted.has(file.path)}
              onKeyDown={(event) => {
                // Alt with the arrows steps through changes and files.
                if (event.altKey) return;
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
                  clickRow(visible[next], event.shiftKey, event.ctrlKey || event.metaKey);
                  event.currentTarget
                    .closest('.changes-files')
                    ?.querySelectorAll<HTMLButtonElement>('.change-file')
                    [next]?.focus();
                }
              }}
            >
              <FileIcon path={file.path} />
              <span className="change-file-name">{displayPath(file.path)}</span>
            </button>
            <LineCounts additions={file.additions} deletions={file.deletions} />
            {conflict && (
              <>
                <button
                  data-tooltip="Open external merge tool"
                  aria-label="Open external merge tool"
                  disabled={busy}
                  onClick={() => void mutateFiles({ action: 'mergetool', paths: [file.path] })}
                >
                  <Wrench size={13} />
                </button>
                <button
                  data-tooltip="Mark resolved"
                  aria-label="Mark resolved"
                  disabled={busy}
                  onClick={() => void mutateFiles({ action: 'stage', paths: [file.path] })}
                >
                  <Check size={13} />
                </button>
              </>
            )}
            <FileStatusIcon file={file} />
          </div>
        );
      }),
    [
      visible,
      selectable,
      snapshot,
      selected,
      isPartial,
      setMany,
      highlighted,
      selectedPath,
      busy,
      editorName,
      openMenu,
      mutateFiles,
      confirmFiles,
      reportError,
      stashFiles,
      showHistory,
      showBlame,
      openRow,
      clickRow,
    ],
  );

  return (
    <div className="changes-panel">
      <div className="changes-filter">
        <label className="search-field">
          <Search size={14} />
          <input
            aria-label="Filter changed files"
            placeholder="Filter files"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </label>
      </div>
      <label
        className="changes-select-all"
        onContextMenu={(event) => {
          if (!snapshot.files.length) return;
          const paths = snapshot.files.map((file) => file.path);
          const blocked =
            (busy || !!snapshot.operation) &&
            ('Wait for the current operation to finish.' as const);
          const items: MenuItem[] = [
            {
              label: 'Discard all changes…',
              danger: true,
              disabled:
                blocked ||
                (conflicts && 'Resolve conflicts first.') ||
                (snapshot.files.some((file) => !!file.originalPath) &&
                  'Discard renamed files explicitly.'),
              onSelect: () =>
                onConfirm(
                  'Discard all changes?',
                  `Discard all staged and unstaged changes to ${paths.length === 1 ? paths[0] : `${paths.length} files`}? Your current versions, untracked files included, are moved to the ${trashName()} so you can recover them.`,
                  { action: 'discard_file', paths },
                ),
            },
            {
              label: 'Stash all changes…',
              disabled:
                blocked ||
                (conflicts && 'Resolve conflicts first.') ||
                (!onStashFiles && 'Stashing is unavailable here.'),
              // No paths: the stash takes every change, untracked files included.
              onSelect: () => onStashFiles?.([]),
            },
          ];
          menus.open(event, 'Actions for all changed files', items);
        }}
      >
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
        <LineCounts {...totals} />
      </label>
      {snapshot.operation && (
        <div className="operation-notice" role="status">
          <strong>{capitalize(snapshot.operation)} in progress</strong>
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
                className="primary"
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
                className="danger-text"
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
      <div className={`changes-files checklist${waking ? ' waking' : ''}`}>
        {waking && (
          <div className="changes-clean" aria-hidden="true">
            <SleepingKitten mood="waking" />
            <p className="subtle-empty">&nbsp;</p>
          </div>
        )}
        {!visible.length &&
          (snapshot.files.length ? (
            <p className="subtle-empty">No matching files.</p>
          ) : (
            <div className="changes-clean">
              <SleepingKitten mood={settling ? 'settling' : undefined} />
              <p className="subtle-empty">No local changes.</p>
            </div>
          ))}
        {fileRows}
      </div>
      <ContextMenu menu={menus.menu} onClose={menus.close} />
      {!!snapshot.stashes.length && (
        <button className="stashed-changes" onClick={onStashes}>
          <Archive size={16} />
          <strong>Stashed changes</strong>
          <span className="badge">{snapshot.stashes.length}</span>
        </button>
      )}
      {/* Put the commit message first, with timing and actions below it. */}
      {amending ? (
        <div className="last-commit amending" role="group" aria-label="Amending">
          <strong data-tooltip={amending.subject}>{amending.subject}</strong>
          <div className="last-commit-top">
            <small>Amending the last commit</small>
            <button disabled={busy} onClick={onCancelAmend}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        lastCommit &&
        onUndo && (
          <div className="last-commit" role="group" aria-label="Last commit">
            <strong data-tooltip={lastCommit.subject}>{lastCommit.subject}</strong>
            <div className="last-commit-top">
              <small>
                <CircleCheck size={13} aria-hidden="true" />
                Committed {committedAgo(lastCommit.date)}
              </small>
              {onAmend && (
                <button
                  disabled={busy || !!snapshot.operation}
                  data-tooltip="Change this commit's message or add more changes to it"
                  onClick={onAmend}
                >
                  Amend
                </button>
              )}
              <button
                disabled={busy || !!snapshot.operation}
                data-tooltip="Undo this commit and keep its changes"
                onClick={onUndo}
              >
                Undo
              </button>
            </div>
          </div>
        )
      )}
      <form
        className="commit-composer"
        onSubmit={(event) => {
          event.preventDefault();
          commitNow(false);
        }}
      >
        <Fold open={!!largeWarning}>
          {largeWarning && (
            <div className="notice large-file-warning" role="alert">
              <strong>
                {largeWarning.some((file) => file.size > GITHUB_FILE_LIMIT)
                  ? 'GitHub will reject these files'
                  : 'These files are very large'}
              </strong>
              <ul>
                {largeWarning.map((file) => (
                  <li key={file.path}>
                    <code>{displayPath(file.path)}</code> {formatSize(file.size)}
                  </li>
                ))}
              </ul>
              <p>
                GitHub refuses pushes with files over 100 MB and warns above 50 MB. Consider Git LFS
                for big files, or leave them out of this commit.
              </p>
              <div className="button-row">
                <button type="button" onClick={() => setLargeWarning(null)}>
                  Cancel
                </button>
                <button type="button" className="primary" onClick={() => commitNow(true)}>
                  Commit anyway
                </button>
              </div>
            </div>
          )}
        </Fold>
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
          <div className="summary-field">
            <SuggestField
              as="input"
              aria-label="Commit summary"
              aria-describedby={lengthNote ? 'summary-length' : undefined}
              placeholder="Summary (required)"
              value={summary}
              onValue={(summary) => onDraft({ summary })}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey)
                  event.preventDefault();
              }}
              disabled={busy || !!snapshot.operation}
              required
            />
            {lengthNote && (
              <span
                id="summary-length"
                className={`summary-length${summary.length > SUMMARY_LIMIT ? ' long' : ''}`}
                role="img"
                aria-label={lengthNote}
                data-tooltip={lengthNote}
              >
                {summary.length > SUMMARY_LIMIT ? (
                  <TriangleAlert size={14} aria-hidden="true" />
                ) : (
                  <Info size={14} aria-hidden="true" />
                )}
              </span>
            )}
          </div>
        </div>
        {/* Like GitHub Desktop, extra commit options sit along the description's
            bottom edge. */}
        <div className="description-box">
          <SuggestField
            aria-label="Commit description"
            placeholder="Description"
            value={description}
            onValue={(description) => onDraft({ description })}
            rows={4}
            disabled={busy || !!snapshot.operation}
          />
          <div className="description-tools">
            <button
              type="button"
              className={`co-author-toggle ${showCoAuthors ? 'active' : ''}`}
              aria-pressed={showCoAuthors}
              aria-label="Add co-authors"
              data-tooltip="Add co-authors"
              onClick={() => onDraft({ showCoAuthors: !showCoAuthors })}
            >
              <UserPlus size={15} />
            </button>
            <button
              type="button"
              className={`co-author-toggle ${skipHooks ? 'active' : ''}`}
              aria-pressed={skipHooks}
              aria-label="Skip commit hooks"
              data-tooltip="Skip commit hooks, for this commit only"
              disabled={busy || !!snapshot.operation}
              onClick={() => setSkipHooks(!skipHooks)}
            >
              <ShieldOff size={15} />
            </button>
          </div>
        </div>
        <Fold open={showCoAuthors}>
          <label className="co-authors">
            <span>Co-authors</span>
            <CoAuthorField
              value={coAuthors}
              onValue={(coAuthors) => onDraft({ coAuthors })}
              commits={commits}
              avatarFor={avatarFor}
              ownAvatar={avatarUrl}
              copilot={Object.values(snapshot.remoteUrls).some((url) =>
                /[@/]github\.com[:/]/i.test(url),
              )}
              disabled={busy || !!snapshot.operation}
            />
            {coAuthorList.invalid.length > 0 && (
              <small className="co-authors-error" role="alert">
                Use Name &lt;email&gt; for {coAuthorList.invalid.join(', ')}
              </small>
            )}
          </label>
        </Fold>
        <Fold open={skipHooks}>
          <p className="skip-hooks" role="status">
            This commit skips the repository’s pre-commit and commit-msg hooks.
          </p>
        </Fold>
        <button className="primary wide" disabled={!ready} data-tooltip="⌘ / Ctrl + Enter">
          <Check size={15} />
          <span>
            {amending
              ? selectedCount
                ? `Amend last commit with ${selectedCount} ${selectedCount === 1 ? 'file' : 'files'}`
                : 'Amend last commit'
              : `Commit ${selectedCount} ${selectedCount === 1 ? 'file' : 'files'} to ${snapshot.branch}`}
          </span>
        </button>
      </form>
    </div>
  );
}
