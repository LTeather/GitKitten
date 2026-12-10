import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { chosenChanges, type CommitSelection } from '../hooks/useCommitSelection';
import { useChanged } from '../hooks/useChanged';
import { reducedMotion } from '../motion';
import { useDeparture, type Departure } from '../hooks/useDeparture';
import { useSlide } from '../hooks/useSlide';
import { useStableCallback } from '../hooks/useStableCallback';
import { fileRange } from '../fileSelection';
import {
  storedLayout,
  storeLayout,
  treeRows,
  type ChangesLayout,
  type FolderRow,
} from '../fileTree';
import { parseCoAuthors, withCoAuthors } from '../coauthors';
import {
  conventions,
  hasType,
  setSignOff,
  signsOff,
  suggestedScope,
  withType,
} from '../conventions';
import { useTemplates } from '../hooks/useTemplates';
import { api } from '../api';
import { showCopied } from '../copied';
import { inSandbox } from '../sandbox/flag';
import { ContextMenu, useContextMenu, type MenuItem } from './ContextMenu';
import { SleepingKitten } from './SleepingKitten';
import { Fold } from './Fold';
import { FileIcon } from './FileIcon';
import { CoAuthorField } from './CoAuthorField';
import { SuggestField } from './SuggestField';
import {
  Archive,
  ArrowDown,
  Check,
  ChevronRight,
  CircleCheck,
  FileSignature,
  FileText,
  Folder,
  FolderOpen,
  FolderTree,
  Info,
  List,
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
  /** Pull the upstream's new commits, when the branch is behind it. */
  onPull?: () => void;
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

const NO_FOLDERS: ReadonlySet<string> = new Set();

/** Move focus to the next or previous file or folder of the list. */
function focusRow(from: Element, by: 1 | -1) {
  const rows = [
    ...(from
      .closest('.changes-files')
      ?.querySelectorAll<HTMLButtonElement>('.change-file, .folder-twist') ?? []),
  ];
  rows[rows.indexOf(from as HTMLButtonElement) + by]?.focus();
}
const focusFolder = (from: Element, path: string) =>
  from
    .closest('.changes-files')
    ?.querySelector<HTMLButtonElement>(`.folder-twist[data-folder="${CSS.escape(path)}"]`)
    ?.focus();

/** Up to this many rows leave one after another; the rest go with the last of them. */
const STAGGER = 8;
const step = (keyframes: Keyframe[], duration: number, index: number, gap = 28) => ({
  keyframes,
  duration,
  delay: Math.min(index, STAGGER) * gap,
});

/**
 * How rows leave the changes: towards the history for a commit, down into the stashes
 * below, or swept aside when discarded or changed elsewhere. Rows a stash gives back
 * rise from it.
 */
function departure(
  before: { head: string; stashes: number },
  head: string,
  stashes: number,
): Departure {
  if (stashes > before.stashes)
    return {
      leave: (index) => step([{}, { opacity: 0, translate: '0 28px', scale: '0.94' }], 320, index),
    };
  if (stashes < before.stashes)
    return {
      arrive: (index) => step([{ opacity: 0, translate: '0 20px' }, {}], 320, index),
    };
  if (head !== before.head)
    return {
      leave: (index) =>
        step(
          [
            {},
            { opacity: 0.6, offset: 0.4 },
            { opacity: 0, translate: '56px -18px', scale: '0.92' },
          ],
          360,
          index,
        ),
    };
  return {
    leave: (index) => step([{}, { opacity: 0, translate: '-32px 0' }], 240, index, 18),
  };
}

const headOf = (snapshot: Snapshot) =>
  snapshot.references.find((ref) => ref.current)?.oid ?? snapshot.branch;

/** How long `count` rows take to leave, until the last of them has gone. */
function departureLength(plan: Departure, count: number) {
  const last = count > 0 ? plan.leave?.(Math.min(count - 1, STAGGER)) : null;
  return last ? last.delay + last.duration : 0;
}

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
  onPull,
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
  const [layout, setLayout] = useState<ChangesLayout>(storedLayout);
  const inFolders = layout === 'tree';
  const chooseLayout = (next: ChangesLayout) => {
    setLayout(next);
    storeLayout(next);
  };
  // Closed folders belong to one repository; another one opens with every folder open.
  const [closed, setClosed] = useState({ root: snapshot.root, paths: NO_FOLDERS });
  const closedFolders = closed.root === snapshot.root ? closed.paths : NO_FOLDERS;
  /** Open or close a folder; `open` left out switches it. */
  function setFolder(path: string, open?: boolean) {
    const paths = new Set(closedFolders);
    if (open ?? paths.has(path)) paths.delete(path);
    else paths.add(path);
    setClosed({ root: snapshot.root, paths });
  }
  // Filtering opens every folder, so no match is hidden in a closed one.
  const rows = useMemo(
    () => (inFolders ? treeRows(visible, filter ? NO_FOLDERS : closedFolders) : null),
    [inFolders, visible, filter, closedFolders],
  );
  /** The files in the order they are on screen, which ranges and arrow keys follow. */
  const shown = useMemo(
    () => (rows ? rows.flatMap((row) => (row.kind === 'file' ? [row.file] : [])) : visible),
    [rows, visible],
  );
  // Where the rows stood when they last changed, to see how they leave.
  const was = useRef({
    head: headOf(snapshot),
    stashes: snapshot.stashes.length,
    rows: snapshot.files.length,
  });
  // The kitten settles down when the last change goes and wakes up when the first one
  // comes, but not when another repository opens.
  const clean = `clean ${snapshot.root}`;
  const dirty = `dirty ${snapshot.root}`;
  const tree = snapshot.files.length ? dirty : clean;
  // It waits for the last rows to finish leaving, so it never lands among them.
  const settleDelay = useRef(0);
  if (tree === clean && was.current.rows > 0)
    settleDelay.current = reducedMotion()
      ? 0
      : departureLength(
          departure(was.current, headOf(snapshot), snapshot.stashes.length),
          was.current.rows,
        );
  const settling = useChanged(
    tree,
    (before) => before === dirty && tree === clean,
    900 + settleDelay.current,
  );
  const waking = useChanged(tree, (before) => before === clean && tree === dirty, 700);
  // Everything just went out in sync, so the kitten flicks an ear without waking.
  const inSync = useChanged(
    JSON.stringify([snapshot.root, snapshot.ahead, snapshot.behind]),
    (before, now) => {
      const [root, ahead] = JSON.parse(before) as [string, number, number];
      const [same, nowAhead, nowBehind] = JSON.parse(now) as [string, number, number];
      return root === same && ahead > 0 && nowAhead === 0 && nowBehind === 0;
    },
    700,
  );
  const totals = useMemo(() => totalLines(snapshot.files), [snapshot.files]);
  // Rows that go slide out the way they went: into a commit, into the stash or away.
  const rowKeys = useMemo(
    () =>
      rows
        ? rows.map((row) => (row.kind === 'file' ? row.file.path : `folder ${row.path}`))
        : visible.map((file) => file.path),
    [rows, visible],
  );
  // Filtering, another layout or opening and closing folders changes rows instantly.
  const rowScope = JSON.stringify([snapshot.root, layout, filter, [...closedFolders]]);
  const head = headOf(snapshot);
  const rowOrder = useMemo(() => rowKeys.join('\n'), [rowKeys]);
  const list = useSlide<HTMLDivElement>(rowOrder, rowScope);
  useDeparture(list, rowKeys, rowScope, () =>
    departure(was.current, head, snapshot.stashes.length),
  );
  useLayoutEffect(() => {
    was.current = { head, stashes: snapshot.stashes.length, rows: rowKeys.length };
  }, [rowKeys, head, snapshot.stashes.length]);
  const stashBump = useChanged(snapshot.stashes.length, (before, now) => now > before, 500);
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
  // Remembered for the repository, as projects that want sign-offs want them always.
  const [signOff, setSigningOff] = useState(() => signsOff(snapshot.root));
  const commitTemplate = useTemplates(snapshot.root).commit;
  const convention = useMemo(() => conventions(commits), [commits]);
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
      ...(signOff ? { signOff } : {}),
    }).then((success) => {
      if (success) {
        onDraft(emptyDraft);
        setSkipHooks(false);
        if (amending) onCancelAmend?.();
      }
    });
  }
  // A scope the history already uses that every chosen file sits in.
  const scope = convention
    ? suggestedScope(
        convention.scopes,
        snapshot.files.filter((file) => selected.has(file.path)).map((file) => file.path),
      )
    : null;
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
      shown.map((file) => file.path),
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
  const toggleFolder = useStableCallback(setFolder);
  const { setMany } = selection;
  const { open: openMenu } = menus;
  // Thousands of files can change at once, and typing a message changes none of them.
  const fileRows = useMemo(() => {
    const selectableShown = shown.filter((file) => !isConflicted(file));
    /** Actions that leave files out of their changes, shared by file and folder menus. */
    const blockedBy = (chosen: FileChange[]) =>
      (busy || !!snapshot.operation || chosen.some(isConflicted)) &&
      'Wait for the current operation or resolve conflicts first.';
    const fileRow = (file: FileChange, name: string, depth: number, parent: string | null) => {
      const conflict = isConflicted(file);
      return (
        <div
          className={`change-item ${selectedPath === file.path ? 'active' : ''} ${highlighted.has(file.path) ? 'row-selected' : ''}`}
          key={file.path}
          data-slide={file.path}
          style={rows ? ({ '--depth': depth } as React.CSSProperties) : undefined}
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
            const disabled = blockedBy(chosen);
            const copy = (text: string) =>
              void navigator.clipboard
                .writeText(text)
                .then(() => showCopied())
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
            const inFolder = file.path.includes('/');
            const filename = file.path.split('/').pop() ?? '';
            const extension =
              filename.lastIndexOf('.') > 0 ? filename.slice(filename.lastIndexOf('.') + 1) : '';
            const ignore = (action: string) => void mutateFiles({ action, paths });
            const items: MenuItem[] = [
              {
                label: multiple ? `Discard changes in ${paths.length} files…` : 'Discard changes…',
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
                  (!inFolder && 'This file is in the repository root.'),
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
                    selectableShown.map((change) => change.path),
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
                setHighlighted(new Set(shown.map((change) => change.path)));
                return;
              }
              // In folders, ← goes to the file's folder, as in a file tree.
              if (rows && parent !== null && event.key === 'ArrowLeft') {
                event.preventDefault();
                focusFolder(event.currentTarget, parent);
                return;
              }
              const current = shown.findIndex((change) => change.path === file.path);
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? shown.length - 1
                    : event.key === 'ArrowUp'
                      ? Math.max(0, current - 1)
                      : event.key === 'ArrowDown'
                        ? Math.min(shown.length - 1, current + 1)
                        : -1;
              if (next >= 0) {
                event.preventDefault();
                if (!rowAnchor.current) rowAnchor.current = file.path;
                clickRow(shown[next], event.shiftKey, event.ctrlKey || event.metaKey);
                event.currentTarget
                  .closest('.changes-files')
                  ?.querySelectorAll<HTMLButtonElement>('.change-file')
                  [next]?.focus();
              }
            }}
          >
            <FileIcon path={file.path} />
            <span className="change-file-name">{displayPath(name)}</span>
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
    };
    const folderRow = (folder: FolderRow<FileChange>) => {
      const where = displayPath(folder.path);
      const choosable = folder.files.filter((file) => !isConflicted(file));
      const all = choosable.length > 0 && choosable.every((file) => selected.has(file.path));
      const some = choosable.some((file) => selected.has(file.path));
      const mixed = (some && !all) || choosable.some((file) => isPartial(file.path));
      const paths = folder.files.map((file) => file.path);
      const count = `${paths.length} ${paths.length === 1 ? 'file' : 'files'}`;
      const disabled = blockedBy(folder.files);
      return (
        <div
          className="change-item change-folder"
          key={`folder ${folder.path}`}
          data-slide={`folder ${folder.path}`}
          style={{ '--depth': folder.depth } as React.CSSProperties}
          // Like a file's row, the whole row opens and closes the folder.
          onClick={(event) => {
            if (onRowControl(event.target)) return;
            toggleFolder(folder.path);
            event.currentTarget
              .querySelector<HTMLElement>('.folder-twist')
              ?.focus({ preventScroll: true });
          }}
          onContextMenu={(event) =>
            openMenu(event, `Actions for ${where}`, [
              {
                label: `Include ${count} in commit`,
                disabled,
                onSelect: () => setMany(paths, true),
              },
              {
                label: `Exclude ${count} from commit`,
                disabled,
                onSelect: () => setMany(paths, false),
              },
              'separator',
              {
                label: `Discard changes in ${count}…`,
                danger: true,
                disabled:
                  disabled ||
                  (folder.files.some((change) => !!change.originalPath) &&
                    'Discard renamed files explicitly.'),
                onSelect: () =>
                  confirmFiles(
                    'Discard file changes?',
                    `Discard all staged and unstaged changes to ${count} in ${where}? Your current versions, untracked files included, are moved to the ${trashName()} so you can recover them.`,
                    { action: 'discard_file', paths },
                  ),
              },
              {
                label: `Stash ${count}…`,
                disabled:
                  (busy && 'Wait for the current action to finish.') ||
                  (!!snapshot.operation && `Finish or abort the ${snapshot.operation} first.`),
                onSelect: () => stashFiles?.(paths),
              },
              'separator',
              {
                label: 'Copy folder path',
                onSelect: () =>
                  void navigator.clipboard
                    .writeText(where)
                    .then(() => showCopied())
                    .catch(() => reportError('Could not copy the folder path.')),
              },
            ])
          }
        >
          <button
            className="folder-twist"
            data-folder={folder.path}
            aria-expanded={folder.open}
            aria-label={`${where}, ${count}`}
            onClick={() => toggleFolder(folder.path)}
            // As in a file tree: → opens a folder, then goes into it; ← closes it,
            // then goes out to the folder around it.
            onKeyDown={(event) => {
              if (event.altKey) return;
              const { key, currentTarget } = event;
              if (key === 'ArrowDown' || key === 'ArrowUp')
                focusRow(currentTarget, key === 'ArrowDown' ? 1 : -1);
              else if (key === 'ArrowRight')
                if (folder.open) focusRow(currentTarget, 1);
                else toggleFolder(folder.path, true);
              else if (key === 'ArrowLeft')
                if (folder.open) toggleFolder(folder.path, false);
                else if (folder.parent !== null) focusFolder(currentTarget, folder.parent);
                else return;
              else return;
              event.preventDefault();
            }}
          >
            <ChevronRight size={13} aria-hidden="true" />
          </button>
          <input
            type="checkbox"
            aria-label={`Include every file in ${where} in commit`}
            ref={(element) => {
              if (element) element.indeterminate = mixed;
            }}
            checked={all}
            disabled={busy || !choosable.length}
            onChange={() =>
              setMany(
                choosable.map((file) => file.path),
                !all,
              )
            }
          />
          {/* Like a file's, the folder's full path shows on its icon as well as its name. */}
          <span className="change-folder-label" data-tooltip={where}>
            {folder.open ? (
              <FolderOpen className="folder-icon" size={15} aria-hidden="true" />
            ) : (
              <Folder className="folder-icon" size={15} aria-hidden="true" />
            )}
            <span className="change-folder-name">{displayPath(folder.name)}</span>
          </span>
          <LineCounts {...totalLines(folder.files)} />
          <span className="change-status" aria-hidden="true" />
        </div>
      );
    };
    return rows
      ? rows.map((row) =>
          row.kind === 'file' ? fileRow(row.file, row.name, row.depth, row.parent) : folderRow(row),
        )
      : visible.map((file) => fileRow(file, file.path, 0, null));
  }, [
    rows,
    shown,
    visible,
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
    toggleFolder,
  ]);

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
        <div className="layout-switch" role="group" aria-label="Show changed files">
          <button
            aria-label="As a list"
            data-tooltip="Show as a list"
            aria-pressed={!inFolders}
            onClick={() => chooseLayout('list')}
          >
            <List size={14} />
          </button>
          <button
            aria-label="In folders"
            data-tooltip="Show in folders"
            aria-pressed={inFolders}
            onClick={() => chooseLayout('tree')}
          >
            <FolderTree size={14} />
          </button>
        </div>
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
      <div
        ref={list}
        className={`changes-files checklist${inFolders ? ' changes-tree' : ''}${waking ? ' waking' : ''}`}
      >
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
            <div
              className={`changes-clean${settling ? ' settling' : ''}`}
              style={
                settling
                  ? ({ '--settle-delay': `${settleDelay.current}ms` } as React.CSSProperties)
                  : undefined
              }
            >
              <SleepingKitten mood={settling ? 'settling' : inSync ? 'twitching' : undefined} />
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
          <span className={`badge${stashBump ? ' bumped' : ''}`}>{snapshot.stashes.length}</span>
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
        {convention && !hasType(summary) && !busy && !snapshot.operation && (
          <div className="commit-types" role="group" aria-label="Commit type">
            {convention.types.slice(0, 6).map((type) => (
              <button
                key={type}
                type="button"
                data-tooltip={
                  scope
                    ? `Start the summary with ${type}(${scope}):`
                    : `Start the summary with ${type}:`
                }
                onClick={() => {
                  onDraft({ summary: withType(summary, type, scope) });
                  document
                    .querySelector<HTMLInputElement>('[aria-label="Commit summary"]')
                    ?.focus();
                }}
              >
                {type}
              </button>
            ))}
          </div>
        )}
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
            <button
              type="button"
              className={`co-author-toggle ${signOff ? 'active' : ''}`}
              aria-pressed={signOff}
              aria-label="Sign off commits"
              data-tooltip="Add Signed-off-by to commits in this repository"
              disabled={busy || !!snapshot.operation}
              onClick={() => {
                setSignOff(snapshot.root, !signOff);
                setSigningOff(!signOff);
              }}
            >
              <FileSignature size={15} />
            </button>
            {commitTemplate && (
              <button
                type="button"
                className="co-author-toggle"
                aria-label="Use the commit template"
                data-tooltip="Use the commit template (commit.template)"
                disabled={busy || !!snapshot.operation}
                onClick={() => {
                  if (!summary.trim() && !description.trim()) {
                    const [first, ...rest] = commitTemplate.split('\n');
                    onDraft({ summary: first, description: rest.join('\n').trim() });
                  } else
                    onDraft({
                      description: description.trim()
                        ? `${description.trimEnd()}\n\n${commitTemplate}`
                        : commitTemplate,
                    });
                }}
              >
                <FileText size={15} />
              </button>
            )}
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
        <Fold open={signOff}>
          <p className="skip-hooks sign-off-note" role="status">
            Commits here end with Signed-off-by and your Git name and email.
          </p>
        </Fold>
        <Fold open={snapshot.behind > 0 && !!snapshot.upstream && !snapshot.operation}>
          {snapshot.behind > 0 && snapshot.upstream && (
            <div className="commit-behind" role="status">
              <span>
                {snapshot.upstream} has {snapshot.behind} new{' '}
                {snapshot.behind === 1 ? 'commit' : 'commits'}. Pull first to avoid a merge later.
              </span>
              {onPull && (
                <button type="button" disabled={busy} onClick={onPull}>
                  <ArrowDown size={13} /> Pull
                </button>
              )}
            </div>
          )}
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
