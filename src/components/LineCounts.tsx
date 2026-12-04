import type { FileChange } from '../types';

type Counts = Pick<FileChange, 'additions' | 'deletions'>;

/** Sums line counts, ignoring files without them (binary or too large). */
export function totalLines(files: Counts[]): Counts {
  const counted = files.filter((file) => file.additions != null || file.deletions != null);
  if (!counted.length) return {};
  return {
    additions: counted.reduce((sum, file) => sum + (file.additions ?? 0), 0),
    deletions: counted.reduce((sum, file) => sum + (file.deletions ?? 0), 0),
  };
}

const lines = (count: number) => `${count.toLocaleString()} line${count === 1 ? '' : 's'}`;

export function LineCounts({ additions, deletions }: Counts) {
  if (additions == null && deletions == null) return null;
  const added = additions ?? 0;
  const removed = deletions ?? 0;
  return (
    <span className="line-counts" data-tooltip={`${lines(added)} added, ${lines(removed)} removed`}>
      <span className="file-added">+{added.toLocaleString()}</span>
      <span className="file-removed">−{removed.toLocaleString()}</span>
    </span>
  );
}
