import { commitDrop, startDrag, type CommitDrag } from '../dragging';
import {
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import { useStableCallback } from '../hooks/useStableCallback';
import { useGraphMotion } from '../hooks/useGraphMotion';
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Cloud,
  FileSearch,
  GitBranch,
  GitMerge,
  History,
  Tag,
  X,
} from 'lucide-react';
import {
  bandAt,
  laneBands,
  layoutGraph,
  lineColors,
  type GraphEdge,
  type LaneBand,
} from '../graph';
import { shortRef, type Commit, type Reference } from '../types';
import {
  graphLanes,
  highlightParts,
  indexReferences,
  matchingCommits,
  stepIndex,
} from '../historyIndex';
import { isFiltering, passesFilter, type HistoryFilter } from '../historyFilter';
import { DateText } from './DateText';
import { SleepingKitten } from './SleepingKitten';
import { Spinner } from './Spinner';
import { ChoicePicker } from './ChoicePicker';
import type { Reveal } from '../visits';

/** Row heights for the comfortable and compact densities. */
const ROW_HEIGHTS = { comfortable: 46, compact: 34 } as const;
const LANE = 35;
/** Radius of the rounded corner where a lane turns into or out of a commit. */
const CORNER = 14;
const NODE = 10;
const x = (lane: number) => 20 + lane * LANE;

interface LaneBackgroundProps {
  band: LaneBand;
  lane: number;
  row: number;
  /** Whether a line comes into this row from the one above. */
  arrives: boolean;
  /** Whether a line carries on into the next row of this lane. */
  continues: boolean;
}
/** Coloured behind the lane's line, fading in above where it starts and out below its end. */
function LaneBackground({
  band,
  lane,
  row,
  arrives,
  continues,
  height,
}: LaneBackgroundProps & { height: number }) {
  const { start, end, color } = bandAt(band, row);
  if (row < start || row > end) return null;
  const fill = lineColors[color];
  // The newest row has nothing above it to fade into.
  const fadesIn = row > 0 && row === start && !arrives;
  const fadesOut = row === end && !continues;
  const fades = fadesIn || fadesOut;
  const fade = `lane-fade-${row}-${lane}`;
  return (
    <>
      {fades && (
        <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={fill} stopOpacity={fadesIn ? 0 : 1} />
          <stop offset="0.5" stopColor={fill} />
          <stop offset="1" stopColor={fill} stopOpacity={fadesOut ? 0 : 1} />
        </linearGradient>
      )}
      <rect
        className="graph-lane-band"
        x={x(lane) - 9}
        y={0}
        width={18}
        height={height}
        fill={fades ? `url(#${fade})` : fill}
      />
    </>
  );
}

function edgePath({ kind, from, to }: GraphEdge, ROW_HEIGHT: number) {
  const MID = ROW_HEIGHT / 2;
  const a = x(from);
  const b = x(to);
  if (kind === 'through') return `M ${a} 0 V ${ROW_HEIGHT}`;
  const turn = Math.sign(b - a) * CORNER;
  if (kind === 'in')
    return from === to
      ? `M ${a} 0 V ${MID}`
      : `M ${a} 0 V ${MID - CORNER} Q ${a} ${MID} ${a + turn} ${MID} H ${b}`;
  return from === to
    ? `M ${a} ${MID} V ${ROW_HEIGHT}`
    : `M ${a} ${MID} H ${b - turn} Q ${b} ${MID} ${b} ${MID + CORNER} V ${ROW_HEIGHT}`;
}

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (
    words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)
  ).toUpperCase();
}

/**
 * One label per branch name: a local branch and its remote share a label. A remote
 * branch without its local one is named with its remote, such as origin/main.
 */
interface RefGroup {
  name: string;
  local?: Reference;
  remote?: Reference;
  tag?: Reference;
}
function groupRefs(refs: Reference[]): RefGroup[] {
  const groups = new Map<string, RefGroup>();
  for (const ref of refs) {
    if (ref.name.startsWith('refs/tags/')) {
      const name = shortRef(ref.name);
      groups.set(`tag:${name}`, { name, tag: ref });
      continue;
    }
    const remote = ref.name.startsWith('refs/remotes/');
    if (remote && ref.name.endsWith('/HEAD')) continue;
    const name = remote
      ? ref.name.split('/').slice(3).join('/')
      : ref.name.replace(/^refs\/heads\//, '');
    const group = groups.get(name) ?? { name };
    if (remote) group.remote ??= ref;
    else group.local = ref;
    groups.set(name, group);
  }
  // Alone, a remote branch shows its remote, so it never reads as the local branch.
  for (const group of groups.values())
    if (group.remote && !group.local) group.name = shortRef(group.remote.name);
  const rank = (group: RefGroup) =>
    group.local?.current ? 0 : group.local ? 1 : group.remote ? 2 : 3;
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}

let measureContext: CanvasRenderingContext2D | null | undefined;
const textWidths = new Map<string, number>();
/** Roughly how wide a label's name renders, at the labels' 11px size. */
function textWidth(text: string) {
  let width = textWidths.get(text);
  if (width === undefined) {
    if (measureContext === undefined) {
      measureContext = document.createElement('canvas').getContext('2d');
      if (measureContext)
        measureContext.font = `600 11px ${getComputedStyle(document.body).fontFamily}`;
    }
    width = measureContext ? measureContext.measureText(text).width : text.length * 6.5;
    textWidths.set(text, width);
  }
  return width;
}
/** Label padding and border, each icon with its gap, the gap between labels. */
const LABEL_CHROME = 14;
const LABEL_ICON = 14;
const LABEL_GAP = 4;
/**
 * The labels that fit beside each other in the branch/tag column, keeping room
 * for a "+N" badge when some do not. The first label always shows, truncated
 * if need be.
 */
function fitLabels(groups: RefGroup[], column: number) {
  // Cell padding and the shortest connector line after the labels.
  const room = column - 12 - 4 - LABEL_GAP;
  const width = (group: RefGroup) =>
    Math.min(
      160,
      LABEL_CHROME +
        LABEL_ICON * [group.tag, group.local, group.remote].filter(Boolean).length +
        Math.ceil(textWidth(group.name)),
    );
  const widths = groups.map(width);
  const total = widths.reduce((sum, w, i) => sum + w + (i ? LABEL_GAP : 0), 0);
  if (total <= room) return groups;
  // Not all fit: keep room for the badge, and let a shorter later label take
  // the place of a long one that does not fit.
  let left = room - LABEL_GAP - 14 - 6 * String(groups.length).length;
  return groups.filter((_, i) => {
    const needed = widths[i] + (i ? LABEL_GAP : 0);
    if (i && needed > left) return false;
    left -= needed;
    return true;
  });
}

/** Resizable columns; `graph: null` sizes the graph to its widest row. */
interface Columns {
  refs: number;
  graph: number | null;
  author: number;
  date: number;
}
const DEFAULT_COLUMNS: Columns = { refs: 172, graph: null, author: 120, date: 78 };
/** The date column's default before it showed ages such as "23 hours ago". */
const OLD_DATE_WIDTH = 62;
const LIMITS: Record<keyof Columns, [number, number]> = {
  refs: [40, 420],
  graph: [64, 600],
  author: [50, 320],
  date: [44, 180],
};
const COLUMNS_KEY = 'gitkitten.historyColumns';

function loadColumns(): Columns {
  try {
    const saved = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? '{}') as Partial<Columns>;
    return {
      ...DEFAULT_COLUMNS,
      ...saved,
      date:
        saved.date === undefined || saved.date === OLD_DATE_WIDTH
          ? DEFAULT_COLUMNS.date
          : saved.date,
      graph:
        typeof saved.graph === 'number' && Number.isFinite(saved.graph)
          ? Math.max(LIMITS.graph[0], Math.min(LIMITS.graph[1], saved.graph))
          : null,
    };
  } catch {
    return DEFAULT_COLUMNS;
  }
}

interface Props {
  /** A GitHub avatar URL for the commit's author, when one is known. */
  avatarFor?: (commit: Commit) => string | null;
  /** Published commits on screen that show their author, once scrolling settles. */
  onAuthorsVisible?: (commits: Commit[]) => void;
  commits: Commit[];
  /** Identifies what the history shows; another one starts from the top. */
  view?: string;
  references: Reference[];
  /** Commits not on any remote yet; drawn with a dashed ring and an up arrow. */
  unpushed?: string[];
  /** Commits that just appeared, highlighted for a moment. */
  arrived?: ReadonlySet<string>;
  /** Arrived commits that replaced others, as amending or rebasing does. */
  rewritten?: ReadonlySet<string>;
  /** The first bad commit that bisect just found, highlighted for a moment. */
  culprit?: string | null;
  selected: string | null;
  /** Scrolled to once for each object. */
  reveal?: Reveal | null;
  onSelect: (oid: string) => void;
  hasMore: boolean;
  onLoadMore: () => void;
  loading: boolean;
  query: string;
  /** Right-click on a commit row. */
  onCommitMenu: (commit: Commit, event: MouseEvent<HTMLElement>) => void;
  /** Right-click on a branch or tag label within a row. */
  onRefMenu: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
  /** A commit dragged onto a local branch's label, to cherry-pick it there. */
  onDropCommit?: (ref: Reference, drop: CommitDrag) => void;
  /**
   * Search all of history, beyond the loaded commits; with `content`, for
   * commits that added or removed the text.
   */
  onSearchAll?: (query: string, content: boolean, filter?: HistoryFilter) => Promise<Commit[]>;
  /** Only commits by an author or between dates; searched for across all history. */
  filter?: HistoryFilter;
  /** Commits picked with Ctrl/Shift-click for actions on several at once. */
  picked?: string[];
  onPick?: (oids: string[]) => void;
  /** Show a commit found by searching all of history. */
  onFound?: (commit: Commit) => void;
  /** Compact rows are shorter. */
  density?: 'comfortable' | 'compact';
  /** Go to the next or previous match of the search; a new object asks again. */
  step?: { by: 1 | -1 } | null;
}

/** Text with each match of the history search marked. */
function Highlighted({ text, query }: { text: string; query: string }) {
  if (!query) return text;
  return highlightParts(text, query).map((part, index) =>
    part.match ? (
      <mark key={index}>{part.text}</mark>
    ) : (
      <Fragment key={index}>{part.text}</Fragment>
    ),
  );
}

/** Typing a commit message or opening a menu renders the app, but not the history again. */
export function CommitGraph(props: Props) {
  const onSelect = useStableCallback(props.onSelect);
  const onLoadMore = useStableCallback(props.onLoadMore);
  const onCommitMenu = useStableCallback(props.onCommitMenu);
  const onRefMenu = useStableCallback(props.onRefMenu);
  const onDropCommit = useStableCallback(props.onDropCommit);
  const onSearchAll = useStableCallback(props.onSearchAll);
  const onFound = useStableCallback(props.onFound);
  return (
    <Graph
      {...props}
      onSelect={onSelect}
      onLoadMore={onLoadMore}
      onCommitMenu={onCommitMenu}
      onRefMenu={onRefMenu}
      onDropCommit={onDropCommit}
      onSearchAll={onSearchAll}
      onFound={onFound}
    />
  );
}

const NO_OIDS: string[] = [];
const NO_FILTER: HistoryFilter = {};
const Graph = memo(function Graph({
  avatarFor,
  onAuthorsVisible,
  commits,
  view,
  references,
  unpushed = NO_OIDS,
  arrived,
  rewritten,
  culprit,
  selected,
  reveal,
  onSelect,
  hasMore,
  onLoadMore,
  loading,
  query,
  onCommitMenu,
  onRefMenu,
  onDropCommit,
  onSearchAll,
  onFound,
  filter = NO_FILTER,
  picked = NO_OIDS,
  onPick,
  density = 'comfortable',
  step,
}: Props) {
  const ROW_HEIGHT = ROW_HEIGHTS[density];
  const MID = ROW_HEIGHT / 2;
  // Results of searching all history, for the query they answer.
  const filtering = isFiltering(filter);
  // What a search answers: the text and the filter together.
  const asked = JSON.stringify([query, filtering ? filter : null]);
  const [found, setFound] = useState<{
    asked: string;
    content: boolean;
    commits: Commit[] | null;
  } | null>(null);
  const results = found?.asked === asked ? found.commits : undefined;
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  /** Ctrl/Cmd-click toggles a commit; Shift-click picks the range from the selected one. */
  function pick(oid: string, event: MouseEvent<HTMLElement>) {
    if (!onPick || !(event.ctrlKey || event.metaKey || event.shiftKey)) {
      onPick?.([]);
      onSelect(oid);
      return;
    }
    if (event.shiftKey && selected) {
      const from = commits.findIndex((commit) => commit.oid === selected);
      const to = commits.findIndex((commit) => commit.oid === oid);
      if (from >= 0 && to >= 0) {
        const [a, b] = from < to ? [from, to] : [to, from];
        onPick(commits.slice(a, b + 1).map((commit) => commit.oid));
        return;
      }
    }
    const current = picked.length ? picked : selected ? [selected] : [];
    onPick(current.includes(oid) ? current.filter((item) => item !== oid) : [...current, oid]);
  }
  function searchAll(content: boolean) {
    if (!onSearchAll) return;
    const question = asked;
    setFound({ asked: question, content, commits: null });
    void onSearchAll(query, content, filtering ? filter : undefined)
      .then((commits) =>
        setFound((current) =>
          current?.asked === question ? { asked: question, content, commits } : current,
        ),
      )
      .catch(() => setFound(null));
  }
  // A filter looks through all of history by itself, once typing pauses.
  useEffect(() => {
    if (!filtering || !onSearchAll) return;
    const timer = setTimeout(() => searchAll(false), 300);
    return () => clearTimeout(timer);
    // searchAll reads the same query and filter that `asked` names.
  }, [asked, filtering, onSearchAll]);
  const rows = useMemo(() => layoutGraph(commits), [commits]);
  const bands = useMemo(() => laneBands(rows), [rows]);
  const refsByCommit = useMemo(() => indexReferences(references), [references]);
  const matches = useMemo(() => matchingCommits(commits, query), [commits, query]);
  const local = useMemo(() => new Set(unpushed), [unpushed]);
  const scroll = useRef<HTMLDivElement>(null);
  useGraphMotion(scroll, ROW_HEIGHT, commits, references, view);
  const [viewportWidth, setViewportWidth] = useState(0);
  useEffect(() => {
    const node = scroll.current;
    if (!node) return;
    const measure = () => setViewportWidth(node.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, []);
  // The first row in view: scrolling within a row changes nothing to render.
  const [topRow, setTopRow] = useState(0);
  const start = Math.max(0, topRow - 8);
  const count = Math.ceil((scroll.current?.clientHeight || 900) / ROW_HEIGHT) + 16;
  useEffect(() => {
    if (!onAuthorsVisible) return;
    const timer = setTimeout(() => {
      onAuthorsVisible(
        commits
          .slice(start, start + count)
          .filter((commit) => commit.parents.length < 2 && !local.has(commit.oid)),
      );
    }, 150);
    return () => clearTimeout(timer);
  }, [commits, start, count, local, onAuthorsVisible]);
  const shownView = useRef(view);
  useEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    scroll.current?.scrollTo({ top: 0 });
    // The scroll event comes later, perhaps after the new commits.
    setTopRow(0);
  }, [view]);
  const revealed = useRef<Reveal | null>(null);
  useEffect(() => {
    const node = scroll.current;
    if (!node || !reveal || revealed.current === reveal || commits === reveal.stale) return;
    revealed.current = reveal;
    const top = commits.findIndex((commit) => commit.oid === reveal.oid) * ROW_HEIGHT;
    const visible = top >= node.scrollTop && top + ROW_HEIGHT <= node.scrollTop + node.clientHeight;
    if (top >= 0 && !visible) node.scrollTo({ top: Math.max(0, top - 100) });
  }, [reveal, commits]);
  // Older commits load before the end comes into view. Each list asks only once, so a
  // failure leaves the button to try again.
  const nearEnd = start + count >= commits.length;
  const extended = useRef<Commit[] | null>(null);
  useEffect(() => {
    if (!nearEnd || !hasMore || extended.current === commits) return;
    extended.current = commits;
    onLoadMore();
  }, [nearEnd, hasMore, commits, onLoadMore]);
  const [columns, setColumns] = useState(loadColumns);
  // Avatars that failed to load fall back to initials for the rest of the session.
  const [brokenAvatars, setBrokenAvatars] = useState<Set<string>>(() => new Set());
  const laneCount = useMemo(() => graphLanes(rows), [rows]);
  const fullGraph = laneCount * LANE + 12;
  const branchHeads = useMemo(() => {
    const indexByOid = new Map(commits.map((commit, index) => [commit.oid, index]));
    // Only branches whose tip is in the history on show.
    return groupRefs(
      references.filter((ref) => !ref.name.startsWith('refs/tags/') && indexByOid.has(ref.oid)),
    )
      .map((group) => {
        const ref = (group.local ?? group.remote)!;
        const index = indexByOid.get(ref.oid)!;
        return {
          name: group.local ? group.name : shortRef(ref.name),
          ref,
          index,
          lane: rows[index].lane,
          color: lineColors[rows[index].color],
        };
      })
      .sort((a, b) => a.lane - b.lane || a.index - b.index || a.name.localeCompare(b.name));
  }, [commits, rows, references]);
  const headWidth = (name: string) => Math.max(48, Math.min(112, Math.ceil(textWidth(name)) + 18));
  const legendWidth =
    branchHeads.slice(0, 3).reduce((sum, head) => sum + headWidth(head.name), 12) +
    (branchHeads.length > 3 ? 46 : 0);
  // Preserve room for commit subjects when many lanes meet in a narrow panel.
  const automaticLimit = viewportWidth
    ? Math.max(72, viewportWidth - columns.refs - columns.author - columns.date - 240)
    : 340;
  const fittedGraph = Math.max(72, Math.min(340, automaticLimit, Math.max(fullGraph, legendWidth)));
  const graphWidth = columns.graph ?? fittedGraph;
  const shownHeads = [] as typeof branchHeads;
  let headRoom = graphWidth - 12;
  for (const head of branchHeads) {
    const width = headWidth(head.name);
    const reserve = shownHeads.length < branchHeads.length - 1 ? 46 : 0;
    if (width + reserve > headRoom) break;
    shownHeads.push(head);
    headRoom -= width;
  }
  const hiddenHeads = branchHeads.length - shownHeads.length;
  const branchChoices = useMemo(
    () =>
      branchHeads.map((head) => ({
        value: head.ref.name,
        label: head.name,
        icon: <i className="graph-branch-dot" style={{ '--lane': head.color } as CSSProperties} />,
      })),
    [branchHeads],
  );
  // A graph wider than its column scrolls sideways under its own scrollbar.
  const graphOverflow = Math.max(0, fullGraph - graphWidth);
  const graphBar = useRef<HTMLDivElement>(null);
  const [graphScroll, setGraphScroll] = useState(0);
  const graphShift = Math.min(graphScroll, graphOverflow);
  const visibleLanes = Array.from(
    { length: Math.min(laneCount, Math.ceil(graphWidth / LANE) + 2) },
    (_, i) => Math.max(0, Math.floor(graphShift / LANE) - 1) + i,
  ).filter((lane) => lane < laneCount);

  function jumpToBranch(name: string) {
    const head = branchHeads.find((head) => head.ref.name === name);
    if (!head) return;
    onPick?.([]);
    onSelect(head.ref.oid);
    scroll.current?.scrollTo({ top: Math.max(0, head.index * ROW_HEIGHT - ROW_HEIGHT) });
    if (graphBar.current) {
      const left = Math.max(0, Math.min(graphOverflow, x(head.lane) - graphWidth / 2));
      graphBar.current.scrollLeft = left;
      setGraphScroll(left);
    }
  }

  function saveColumns(next: Columns) {
    setColumns(next);
    try {
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(next));
    } catch {
      // Remembering widths is only a convenience.
    }
  }
  function resizeColumn(column: keyof Columns, width: number) {
    const [min, max] = LIMITS[column];
    saveColumns({ ...columns, [column]: Math.round(Math.max(min, Math.min(max, width))) });
  }
  /** Columns right of the message grow when dragged left, so they flip direction. */
  function dragColumn(column: keyof Columns, event: React.PointerEvent<HTMLElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = column === 'graph' ? graphWidth : columns[column];
    const direction = column === 'author' || column === 'date' ? -1 : 1;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('dragging');
    const [min, max] = LIMITS[column];
    const move = (e: PointerEvent) =>
      setColumns((current) => ({
        ...current,
        [column]: Math.round(
          Math.max(min, Math.min(max, startWidth + (e.clientX - startX) * direction)),
        ),
      }));
    const end = () => {
      handle.classList.remove('dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      setColumns((current) => {
        try {
          localStorage.setItem(COLUMNS_KEY, JSON.stringify(current));
        } catch {
          // Remembering widths is only a convenience.
        }
        return current;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  }
  const handle = (column: keyof Columns, label: string) => (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      tabIndex={0}
      className={`column-resize ${column === 'author' || column === 'date' ? 'start' : 'end'}`}
      data-tooltip="Drag to resize · double-click to reset"
      onPointerDown={(event) => dragColumn(column, event)}
      onDoubleClick={() => saveColumns({ ...columns, [column]: DEFAULT_COLUMNS[column] })}
      onKeyDown={(event) => {
        const step = { ArrowLeft: -10, ArrowRight: 10 }[event.key];
        if (!step || event.altKey) return;
        event.preventDefault();
        const current = column === 'graph' ? graphWidth : columns[column];
        const flip = column === 'author' || column === 'date' ? -1 : 1;
        resizeColumn(column, current + step * flip);
      }}
    />
  );
  const matching = (commit: Commit) =>
    (!query || matches.has(commit.oid)) && (!filtering || passesFilter(commit, filter));
  const searching = !!query || filtering;
  const matchCount = useMemo(
    () => (searching ? commits.filter(matching).length : 0),
    // `matching` reads only these.
    [commits, matches, query, filter, filtering, searching],
  );
  // Where each match is in the loaded history, to step between them.
  const matchRows = useMemo(
    () => (searching ? commits.flatMap((commit, index) => (matching(commit) ? [index] : [])) : []),
    // `matching` reads only these.
    [commits, matches, query, filter, filtering, searching],
  );
  const selectedRow = selected ? commits.findIndex((commit) => commit.oid === selected) : -1;
  const position = matchRows.indexOf(selectedRow);
  const loadedOids = useMemo(() => new Set(commits.map((commit) => commit.oid)), [commits]);
  /** Select the next or previous match and bring it to the middle of the view. */
  function stepMatch(by: 1 | -1) {
    const index = stepIndex(matchRows, selectedRow, by);
    if (index < 0) return;
    onSelect(commits[index].oid);
    const node = scroll.current;
    node?.scrollTo({ top: Math.max(0, (index + 0.5) * ROW_HEIGHT - node.clientHeight / 2) });
  }
  useEffect(() => {
    if (step) stepMatch(step.by);
    // Runs once for each request, with the matches as they are then.
  }, [step]);

  // Where a Shift+arrow range started.
  const anchor = useRef<string | null>(null);
  function selectNext(direction: number, extend = false) {
    const current = commits.findIndex((c) => c.oid === selected);
    const index = Math.max(0, Math.min(commits.length - 1, current + direction));
    if (!commits[index]) return;
    if (extend && onPick && selected) {
      // Shift+arrow picks the range from where it started, like Shift-click.
      if (!picked.length || !anchor.current) anchor.current = selected;
      const from = commits.findIndex((c) => c.oid === anchor.current);
      const [a, b] = from < index ? [from, index] : [index, from];
      onPick(commits.slice(a, b + 1).map((commit) => commit.oid));
    } else if (picked.length) {
      onPick?.([]);
    }
    onSelect(commits[index].oid);
    scroll.current?.scrollTo({ top: Math.max(0, index * ROW_HEIGHT - 100) });
  }
  /** Open the selected commit's menu from the keyboard, anchored to its row. */
  function openSelectedMenu() {
    // With several commits picked, the menu is theirs even if the selection is not one.
    const target =
      picked.length > 1 && !(selected && pickedSet.has(selected)) ? picked[0] : selected;
    const row = target
      ? scroll.current?.querySelector<HTMLElement>(`[data-oid="${target}"]`)
      : null;
    row?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  }

  return (
    <div
      className="history-panel"
      style={
        {
          '--ref-width': `${columns.refs}px`,
          '--graph-width': `${graphWidth}px`,
          '--author-width': `${columns.author}px`,
          '--date-width': `${columns.date}px`,
        } as CSSProperties
      }
    >
      <div className="table-heading">
        <span>
          BRANCH / TAG
          {handle('refs', 'branch and tag')}
        </span>
        <span>
          <span className="graph-lane-heads" aria-label="History branch names">
            {shownHeads.map((head) => (
              <button
                type="button"
                key={head.ref.name}
                className="graph-lane-head"
                aria-label={`Jump to ${head.name}`}
                onClick={() => jumpToBranch(head.ref.name)}
                data-tooltip={`${head.name} · Jump to branch tip`}
                style={
                  {
                    width: headWidth(head.name),
                    '--lane': head.color,
                  } as CSSProperties
                }
              >
                <i className="graph-branch-dot" /> <span>{head.name}</span>
              </button>
            ))}
            {hiddenHeads > 0 && (
              <ChoicePicker
                className="graph-branch-overflow"
                label="More history branches"
                value={`+${hiddenHeads}`}
                choices={branchChoices}
                onChange={jumpToBranch}
              />
            )}
            {!branchHeads.length && <span className="graph-lane-fallback">GRAPH</span>}
          </span>
          {handle('graph', 'graph')}
        </span>
        <span>COMMIT MESSAGE</span>
        <span>
          {handle('author', 'author')}
          AUTHOR
        </span>
        <span>
          {handle('date', 'date')}
          DATE
        </span>
      </div>
      {searching && (
        <div className="search-summary">
          <div className="search-bar">
            <span className="search-count" role="status">
              {!matchCount
                ? 'No matches'
                : position >= 0
                  ? `Match ${position + 1} of ${matchCount}`
                  : `${matchCount} ${matchCount === 1 ? 'match' : 'matches'}`}
              <small> in {commits.length.toLocaleString()} loaded commits</small>
            </span>
            <span className="search-step">
              <button
                aria-label="Previous match"
                data-tooltip="Previous match · Shift+Enter"
                disabled={!matchCount}
                onClick={() => stepMatch(-1)}
              >
                <ChevronUp size={15} />
              </button>
              <button
                aria-label="Next match"
                data-tooltip="Next match · Enter"
                disabled={!matchCount}
                onClick={() => stepMatch(1)}
              >
                <ChevronDown size={15} />
              </button>
            </span>
            {onSearchAll && (
              <span className="search-scope">
                <button
                  className={results && !found?.content ? 'active' : ''}
                  disabled={results === null}
                  onClick={() => searchAll(false)}
                  data-tooltip="Messages, authors and commit IDs in every branch and tag"
                >
                  {results === null && !found?.content ? <Spinner /> : <History size={13} />}
                  {results === null && !found?.content ? 'Searching…' : 'Search all history'}
                </button>
                <button
                  className={results && found?.content ? 'active' : ''}
                  disabled={results === null || !query}
                  onClick={() => searchAll(true)}
                  data-tooltip="Commits that added or removed this text in a file (git log -S)"
                >
                  {results === null && found?.content ? <Spinner /> : <FileSearch size={13} />}
                  {results === null && found?.content ? 'Searching…' : 'Search file changes'}
                </button>
              </span>
            )}
          </div>
          {results && (
            <div className="search-results-panel">
              <div className="search-results-heading">
                <strong>
                  {results.length.toLocaleString()} {results.length === 1 ? 'commit' : 'commits'}
                </strong>
                <span>
                  {found?.content
                    ? query
                      ? `that added or removed “${query}”`
                      : 'that changed matching text'
                    : 'in all branches and tags'}
                </span>
                <button
                  aria-label="Close results"
                  data-tooltip="Close results"
                  onClick={() => setFound(null)}
                >
                  <X size={14} />
                </button>
              </div>
              <ul
                className="search-results"
                aria-label={
                  found?.content ? 'Commits that changed this text' : 'Matches in all history'
                }
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                  const buttons = [...event.currentTarget.querySelectorAll('button')];
                  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
                  const next = buttons[at + (event.key === 'ArrowDown' ? 1 : -1)];
                  if (!next) return;
                  event.preventDefault();
                  next.focus();
                }}
              >
                {!results.length && <li className="subtle-empty">No commits match.</li>}
                {results.map((commit) => (
                  <li key={commit.oid}>
                    <button
                      className={commit.oid === selected ? 'current' : ''}
                      onClick={() => onFound?.(commit)}
                    >
                      <code>{commit.oid.slice(0, 7)}</code>
                      <span className="search-result-subject">
                        <Highlighted text={commit.subject} query={found?.content ? '' : query} />
                      </span>
                      <span>
                        {!loadedOids.has(commit.oid) && (
                          <span
                            className="search-result-older"
                            data-tooltip="Not in the loaded history: opens history from this commit"
                          >
                            older
                          </span>
                        )}
                      </span>
                      <span className="search-result-author">
                        <Highlighted text={commit.author} query={found?.content ? '' : query} />
                      </span>
                      <DateText
                        value={commit.date}
                        format={{ year: 'numeric', month: 'short', day: 'numeric' }}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div
        className="graph-scroll"
        ref={scroll}
        tabIndex={0}
        aria-label="Commit history"
        onKeyDown={(event) => {
          // Alt with the arrows steps through changed files instead.
          if (event.target !== event.currentTarget || event.altKey) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            selectNext(event.key === 'ArrowDown' ? 1 : -1, event.shiftKey);
          } else if (event.key === ' ' && selected && onPick) {
            // Space adds the selected commit to the picks, or takes it out.
            event.preventDefault();
            anchor.current = selected;
            onPick(
              pickedSet.has(selected)
                ? picked.filter((oid) => oid !== selected)
                : [...picked, selected],
            );
          } else if (event.key === 'Escape' && picked.length) {
            event.preventDefault();
            onPick?.([]);
          } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault();
            openSelectedMenu();
          }
        }}
        onScroll={(event) => setTopRow(Math.floor(event.currentTarget.scrollTop / ROW_HEIGHT))}
      >
        <div style={{ height: commits.length * ROW_HEIGHT, position: 'relative', minWidth: 550 }}>
          {commits.slice(start, start + count).map((commit, offset) => {
            const index = start + offset;
            const row = rows[index];
            const groups = groupRefs(refsByCommit.get(commit.oid) ?? []);
            const first = groups[0];
            const shown = fitLabels(groups, columns.refs);
            const hidden = groups.filter((group) => !shown.includes(group));
            const lane = lineColors[row.color];
            const merge = commit.parents.length > 1;
            const isSelected = selected === commit.oid;
            const avatar = avatarFor?.(commit);
            const showAvatar = !!avatar && !brokenAvatars.has(avatar);
            const isUnpushed = local.has(commit.oid);
            return (
              <button
                key={commit.oid}
                className={`commit-row ${isSelected ? 'selected' : ''} ${pickedSet.has(commit.oid) ? 'picked' : ''} ${searching && !matching(commit) ? 'dimmed' : ''} ${arrived?.has(commit.oid) ? (rewritten?.has(commit.oid) ? 'arrived rewritten' : 'arrived') : ''} ${culprit === commit.oid ? 'culprit' : ''}`}
                style={
                  { top: index * ROW_HEIGHT, height: ROW_HEIGHT, '--lane': lane } as CSSProperties
                }
                data-oid={commit.oid}
                onClick={(event) => pick(commit.oid, event)}
                onContextMenu={(event) => onCommitMenu(commit, event)}
                draggable
                onDragStart={(event) =>
                  startDrag(event.dataTransfer, {
                    kind: 'commit',
                    oid: commit.oid,
                    label: commit.subject,
                    // One of several picked commits takes them all, oldest first.
                    ...(picked.length > 1 && pickedSet.has(commit.oid)
                      ? {
                          oids: commits
                            .filter((item) => pickedSet.has(item.oid))
                            .reverse()
                            .map((item) => item.oid),
                        }
                      : {}),
                  })
                }
                aria-pressed={picked.length ? pickedSet.has(commit.oid) : isSelected}
                aria-haspopup="menu"
              >
                <span className={`ref-cell ${first ? 'has-refs' : ''}`}>
                  {shown.map((group) => (
                    <span
                      key={(group.local ?? group.remote ?? group.tag)!.name}
                      data-ref={(group.local ?? group.remote ?? group.tag)!.name}
                      className={`ref-label ${group.tag ? 'tag' : 'branch'} ${group.local?.current ? 'current' : ''}${group.local && onDropCommit ? ' takes-commit' : ''}`}
                      {...(group.local && onDropCommit
                        ? commitDrop((drop) => onDropCommit(group.local!, drop))
                        : undefined)}
                      data-tooltip={[group.local, group.remote, group.tag]
                        .filter((ref): ref is Reference => !!ref)
                        .map((ref) => shortRef(ref.name))
                        .join(' · ')}
                      onContextMenu={(event) =>
                        onRefMenu((group.local ?? group.remote ?? group.tag)!, event)
                      }
                    >
                      {group.tag && <Tag size={12} aria-hidden="true" />}
                      {group.local && <GitBranch size={12} aria-label="Local branch" />}
                      {group.remote && (
                        <span
                          className="ref-remote"
                          onContextMenu={(event) => onRefMenu(group.remote!, event)}
                        >
                          <Cloud
                            size={10}
                            aria-label={`Remote branch ${shortRef(group.remote.name)}`}
                          />
                        </span>
                      )}
                      <span className="ref-name">{group.name}</span>
                    </span>
                  ))}
                  {!!hidden.length && (
                    <span
                      className="ref-more"
                      data-tooltip={hidden.map((group) => group.name).join(', ')}
                    >
                      +{hidden.length}
                    </span>
                  )}
                </span>
                <svg
                  className="graph-art"
                  width={graphWidth}
                  height={ROW_HEIGHT}
                  aria-hidden="true"
                  onWheel={(event) => {
                    const delta = event.shiftKey ? event.deltaY : event.deltaX;
                    if (graphOverflow && delta && graphBar.current)
                      graphBar.current.scrollLeft += delta;
                  }}
                >
                  <g transform={graphShift ? `translate(${-graphShift} 0)` : undefined}>
                    {visibleLanes.map((lane) => (
                      <LaneBackground
                        key={`band-${lane}`}
                        band={bands[lane]}
                        lane={lane}
                        row={index}
                        height={ROW_HEIGHT}
                        arrives={!!row.before[lane]}
                        continues={!!row.after[lane]}
                      />
                    ))}
                    {first && (
                      <path
                        className="ref-connector"
                        d={`M ${graphShift} ${MID} H ${Math.max(graphShift, x(row.lane))}`}
                        stroke={lane}
                      />
                    )}
                    {row.edges.map((edge, i) => (
                      <path
                        key={i}
                        d={edgePath(edge, ROW_HEIGHT)}
                        stroke={lineColors[edge.color]}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        fill="none"
                      />
                    ))}
                    {isSelected && (
                      <circle
                        className="graph-selection-halo"
                        cx={x(row.lane)}
                        cy={MID}
                        r={NODE + 5}
                        fill={lane}
                        opacity="0.22"
                      />
                    )}
                    {merge ? (
                      <g className="graph-node" data-tooltip={commit.author}>
                        <circle
                          cx={x(row.lane)}
                          cy={MID}
                          r={NODE}
                          fill="var(--surface)"
                          stroke={lane}
                          strokeWidth="2"
                        />
                        <GitMerge
                          x={x(row.lane) - 6}
                          y={MID - 6}
                          width={12}
                          height={12}
                          color={lane}
                        />
                      </g>
                    ) : (
                      <g className="graph-node" data-tooltip={commit.author}>
                        <circle cx={x(row.lane)} cy={MID} r={NODE} fill="var(--surface)" />
                        {showAvatar ? (
                          <>
                            <clipPath id={`avatar-${commit.oid}`}>
                              <circle cx={x(row.lane)} cy={MID} r={NODE} />
                            </clipPath>
                            <image
                              className="graph-avatar"
                              href={avatar}
                              x={x(row.lane) - NODE}
                              y={MID - NODE}
                              width={NODE * 2}
                              height={NODE * 2}
                              clipPath={`url(#avatar-${commit.oid})`}
                              preserveAspectRatio="xMidYMid slice"
                              onError={() =>
                                setBrokenAvatars((broken) => new Set(broken).add(avatar!))
                              }
                            />
                          </>
                        ) : (
                          <text
                            x={x(row.lane)}
                            y={MID}
                            fill={lane}
                            textAnchor="middle"
                            dominantBaseline="central"
                          >
                            {initials(commit.author)}
                          </text>
                        )}
                        <circle
                          cx={x(row.lane)}
                          cy={MID}
                          r={NODE}
                          fill="none"
                          stroke={lane}
                          strokeWidth="2.5"
                          strokeDasharray={isUnpushed ? '3.2 2.2' : undefined}
                        />
                      </g>
                    )}
                  </g>
                </svg>
                <span className="commit-summary">
                  {isUnpushed && (
                    <span
                      className="unpushed-mark"
                      role="img"
                      aria-label="Not pushed yet"
                      data-tooltip="Committed locally, not pushed yet"
                    >
                      <ArrowUp size={11} aria-hidden="true" />
                    </span>
                  )}
                  <span className="commit-subject" data-tooltip={commit.subject}>
                    {query && matches.has(commit.oid) ? (
                      <Highlighted text={commit.subject} query={query} />
                    ) : (
                      commit.subject
                    )}
                  </span>
                </span>
                <span className="commit-author">{commit.author}</span>
                <DateText value={commit.date} format={{ month: 'short', day: 'numeric' }} />
              </button>
            );
          })}
        </div>
        {!commits.length && (
          <div className="empty-state">
            <SleepingKitten mood="peeking" />
            <h3>A fresh start</h3>
            <p>Your commits will appear here.</p>
          </div>
        )}
        {hasMore && (
          <button className="load-more" disabled={loading} onClick={onLoadMore}>
            {loading && <Spinner />}
            {loading ? 'Loading history…' : 'Load older commits'}
          </button>
        )}
      </div>
      {graphOverflow > 0 && (
        <div
          className="graph-hscroll"
          ref={graphBar}
          aria-label="Graph scrollbar"
          onScroll={(event) => setGraphScroll(event.currentTarget.scrollLeft)}
        >
          <div style={{ width: fullGraph }} />
        </div>
      )}
      <div className="panel-footer">
        <span>
          <i className="status-dot" /> {commits.length.toLocaleString()} commits loaded
        </span>
        <span data-tooltip="Ctrl/Shift-click, Shift+↑ ↓ or Space picks several commits; the Menu key or Shift+F10 opens actions">
          ↑ ↓ navigate · click to inspect · Space or Shift to pick several
        </span>
      </div>
    </div>
  );
});
