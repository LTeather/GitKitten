import { FileMinus2, FilePenLine, FilePlus2 } from 'lucide-react';
import { isConflicted, type FileChange } from '../types';

/** How a changed file differs, for its icon and tooltip. */
export function fileStatus(file: FileChange) {
  const code = file.index.trim() || file.worktree.trim();
  if (isConflicted(file)) return { kind: 'conflict', label: 'Conflicted' } as const;
  if (code === '?') return { kind: 'added', label: 'Untracked (new file)' } as const;
  if (file.index === 'A' || code === 'A') return { kind: 'added', label: 'Added' } as const;
  if (file.index === 'D' || file.worktree === 'D')
    return { kind: 'removed', label: 'Deleted' } as const;
  if (code.startsWith('R') || file.originalPath)
    return { kind: 'modified', label: 'Renamed' } as const;
  return { kind: 'modified', label: 'Modified' } as const;
}

export function FileStatusIcon({ file }: { file: FileChange }) {
  const { kind, label } = fileStatus(file);
  return (
    <span className="change-status" data-tooltip={label}>
      {kind === 'conflict' ? (
        <span className="file-status conflict">!</span>
      ) : kind === 'added' ? (
        <FilePlus2 className="file-added" size={14} />
      ) : kind === 'removed' ? (
        <FileMinus2 className="file-removed" size={14} />
      ) : (
        <FilePenLine className="file-modified" size={14} />
      )}
    </span>
  );
}
