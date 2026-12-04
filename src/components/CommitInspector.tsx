import { GitCommitHorizontal, X } from 'lucide-react';
import type { Commit, CommitDetails, FileSelection } from '../types';
interface Props {
  commit: Commit;
  details: CommitDetails | null;
  onFile: (file: FileSelection) => void;
  onClose: () => void;
}
export function CommitInspector({ commit, details, onFile, onClose }: Props) {
  return (
    <div className="commit-inspector">
      <div className="inspector-title">
        <GitCommitHorizontal size={17} />
        <h3>Commit details</h3>
        <button title="Show working changes" onClick={() => onClose()}>
          <X size={16} />
        </button>
      </div>
      <div className="commit-info">
        <span className="eyebrow">{commit.oid.slice(0, 8)}</span>
        <h2>{commit.subject}</h2>
        <div className="author-card">
          <span className="avatar">{commit.author.slice(0, 1)}</span>
          <div>
            <strong>{commit.author}</strong>
            <small>{new Date(commit.date).toLocaleString()}</small>
          </div>
        </div>
        <p className="commit-body">{details?.message.split('\n').slice(1).join('\n').trim()}</p>
        <code className="full-oid" title={commit.oid}>
          {commit.oid}
        </code>
        <p className="muted">
          {commit.parents.length} {commit.parents.length === 1 ? 'parent' : 'parents'}
        </p>
      </div>
      <div className="section-heading">
        CHANGED FILES <b>{details?.files.length ?? '…'}</b>
      </div>
      {details ? (
        details.files.map((file) => (
          <button
            className="historical-file"
            key={file.path}
            onClick={() => onFile({ file, source: 'commit', oid: commit.oid })}
          >
            <span className="file-status">{file.index}</span>
            {file.path}
          </button>
        ))
      ) : (
        <p className="subtle-empty">Loading changes…</p>
      )}
    </div>
  );
}
