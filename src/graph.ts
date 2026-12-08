import type { Commit } from './types';

/** Line colours, ordered so consecutive branches contrast. The first lane uses the accent. */
export const lineColors = [
  'var(--accent)',
  '#55bfbd',
  '#f2b66d',
  '#ee8dac',
  '#70b6ff',
  '#b9d981',
  '#f0826b',
  '#d98be8',
  '#5fcf8a',
  '#dcc04f',
  '#7f8ff5',
  '#c9a58a',
];

/**
 * One line segment within a row. `through` crosses the whole row in one lane;
 * `in` arrives from the top of lane `from` and joins the commit in lane `to`;
 * `out` leaves the commit in lane `from` for the bottom of lane `to`.
 */
export interface GraphEdge {
  kind: 'through' | 'in' | 'out';
  from: number;
  to: number;
  /** Index into `lineColors`. */
  color: number;
}
export interface GraphRow {
  lane: number;
  color: number;
  before: (string | null)[];
  after: (string | null)[];
  edges: GraphEdge[];
}

/**
 * Carry expected parent IDs between rows. Every commit's first parent continues
 * in the commit's own lane, so a branch keeps its lane until it reaches the
 * commit it forked from and then joins it there, as GitKraken draws it. Several
 * lanes may expect the same parent; they all converge on that parent's row.
 * Slots are reused without compacting, so unrelated branches do not jump
 * horizontally, and recomputing a larger prefix gives identical geometry.
 * Colours belong to lines rather than lanes: each line opened beside the first
 * lane takes the next colour not already on screen beside it, even in a reused slot.
 */
export function layoutGraph(commits: Commit[]): GraphRow[] {
  const lanes: (string | null)[] = [];
  const free = () => {
    const slot = lanes.indexOf(null);
    return slot < 0 ? lanes.length : slot;
  };
  /** The colour of the line in each lane; only meaningful while the lane is in use. */
  const colors: number[] = [];
  let last = 0;
  let after: (string | null)[] = [];
  const open = (oid: string) => {
    const slot = free();
    if (slot > 0) {
      const used = new Set(colors.filter((_, index) => lanes[index]));
      const next = (color: number) => (color % (lineColors.length - 1)) + 1;
      let color = next(last);
      for (let tries = lineColors.length - 1; used.has(color) && tries; tries--)
        color = next(color);
      last = color;
      colors[slot] = color;
    } else colors[slot] = 0;
    lanes[slot] = oid;
    return slot;
  };
  return commits.map((commit) => {
    let lane = lanes.indexOf(commit.oid);
    // Usually just as the row above left them, so long histories keep one copy.
    const opened = lane < 0;
    if (opened) {
      lane = open(commit.oid);
      lanes[lane] = null;
    }
    const color = colors[lane];
    const before = opened ? [...lanes] : after;
    const edges: GraphEdge[] = [];

    before.forEach((oid, index) => {
      if (oid === commit.oid) {
        edges.push({ kind: 'in', from: index, to: lane, color: colors[index] });
        lanes[index] = null;
      } else if (oid) {
        edges.push({ kind: 'through', from: index, to: index, color: colors[index] });
      }
    });

    commit.parents.forEach((parent, index) => {
      if (index === 0) {
        lanes[lane] = parent;
        edges.push({ kind: 'out', from: lane, to: lane, color });
        return;
      }
      // A merged-in parent joins a lane already waiting for it, or opens one.
      let target = lanes.indexOf(parent);
      if (target < 0) target = open(parent);
      edges.push({ kind: 'out', from: lane, to: target, color: colors[target] });
    });

    // Drop trailing empty slots so the graph narrows again once branches end.
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    after = [...lanes];
    return { lane, color, before, after, edges };
  });
}

/** The lines that ran through one lane, in row order, with the rows each one spans. */
export type LaneBand = { start: number; end: number; color: number }[];

/** Index each lane's lines once, so scrolling only looks them up. */
export function laneBands(rows: GraphRow[]): LaneBand[] {
  const bands: LaneBand[] = [];
  rows.forEach((row, index) => {
    const paint = (lane: number, color: number) => {
      const band = (bands[lane] ??= []);
      const last = band[band.length - 1];
      if (last?.color === color && last.end >= index - 1) last.end = index;
      else if (last?.start === index) last.color = color;
      else band.push({ start: index, end: index, color });
    };
    paint(row.lane, row.color);
    for (const edge of row.edges) paint(edge.kind === 'out' ? edge.to : edge.from, edge.color);
  });
  return bands;
}

/** The line running through a lane at a row, else the last one above, else the first. */
export function bandAt(band: LaneBand, row: number) {
  let low = 0;
  let high = band.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (band[middle].start <= row) low = middle;
    else high = middle - 1;
  }
  return band[low];
}
