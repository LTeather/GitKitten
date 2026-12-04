import type { Commit } from './types';

export const laneColors = ['#ad98ff', '#70b6ff', '#f2b66d', '#ee8dac', '#61dbbf', '#b9d981'];
export interface GraphEdge {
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
 * Carry expected parent IDs between rows. Slots are reused without compacting,
 * so unrelated branches do not jump horizontally when another branch ends.
 * Recomputing a larger prefix gives identical geometry for existing rows.
 */
export function layoutGraph(commits: Commit[]): GraphRow[] {
  const lanes: (string | null)[] = [];
  return commits.map((commit) => {
    let lane = lanes.indexOf(commit.oid);
    if (lane < 0) {
      lane = lanes.indexOf(null);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = commit.oid;
    }
    const before = [...lanes];
    const edges: GraphEdge[] = [];
    lanes[lane] = null;

    commit.parents.forEach((parent, index) => {
      let target = lanes.indexOf(parent);
      if (target < 0) {
        target = index === 0 && lanes[lane] === null ? lane : lanes.indexOf(null);
        if (target < 0) target = lanes.length;
        lanes[target] = parent;
      }
      edges.push({ from: lane, to: target, color: index === 0 ? lane : target });
    });
    before.forEach((oid, index) => {
      if (oid && index !== lane) edges.push({ from: index, to: index, color: index });
    });
    return { lane, color: lane, before, after: [...lanes], edges };
  });
}
