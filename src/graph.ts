import type { Commit } from './types';

export const laneColors = ['#ad98ff', '#55bfbd', '#f2b66d', '#ee8dac', '#70b6ff', '#b9d981'];

/**
 * One line segment within a row. `through` crosses the whole row in one lane;
 * `in` arrives from the top of lane `from` and joins the commit in lane `to`;
 * `out` leaves the commit in lane `from` for the bottom of lane `to`.
 */
export interface GraphEdge {
  kind: 'through' | 'in' | 'out';
  from: number;
  to: number;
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
 */
export function layoutGraph(commits: Commit[]): GraphRow[] {
  const lanes: (string | null)[] = [];
  const free = () => {
    const slot = lanes.indexOf(null);
    return slot < 0 ? lanes.length : slot;
  };
  return commits.map((commit) => {
    let lane = lanes.indexOf(commit.oid);
    if (lane < 0) {
      lane = free();
      lanes[lane] = null;
    }
    const before = [...lanes];
    const edges: GraphEdge[] = [];

    before.forEach((oid, index) => {
      if (oid === commit.oid) {
        edges.push({ kind: 'in', from: index, to: lane, color: index });
        lanes[index] = null;
      } else if (oid) {
        edges.push({ kind: 'through', from: index, to: index, color: index });
      }
    });

    commit.parents.forEach((parent, index) => {
      if (index === 0) {
        lanes[lane] = parent;
        edges.push({ kind: 'out', from: lane, to: lane, color: lane });
        return;
      }
      // A merged-in parent joins a lane already waiting for it, or opens one.
      let target = lanes.indexOf(parent);
      if (target < 0) {
        target = free();
        lanes[target] = parent;
      }
      edges.push({ kind: 'out', from: lane, to: target, color: target });
    });

    // Drop trailing empty slots so the graph narrows again once branches end.
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    return { lane, color: lane, before, after: [...lanes], edges };
  });
}
