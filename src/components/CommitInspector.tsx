import { Cherry, GitCommitHorizontal, X } from 'lucide-react';
import { FileStatusIcon } from './FileStatusIcon';
import { LineCounts, totalLines } from './LineCounts';
import { type Commit, type CommitDetails, type FileSelection } from '../types';
import { FileIcon } from './FileIcon';
interface Props {
  commit: Commit;
  details: CommitDetails | null;
  branch: string;
  /** Why cherry-picking is unavailable, or null when it can run. */
  cherryPickBlocked: string | null;
  onCherryPick: () => void;
  onFile: (file: FileSelection) => void;
  onClose: () => void;
}
export function CommitInspector({
  commit,
  details,
  branch,
  cherryPickBlocked,
  onCherryPick,
  onFile,
  onClose,
}: Props) {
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
        <div className="button-row commit-actions">
          <button
            disabled={!!cherryPickBlocked}
            title={cherryPickBlocked ?? `Apply this commit's changes as a new commit on ${branch}`}
            onClick={onCherryPick}
          >
            <Cherry size={13} /> Cherry-pick onto {branch}
          </button>
        </div>
      </div>
      <div className="section-heading">
        <span>
          CHANGED FILES <b>{details?.files.length ?? '…'}</b>
        </span>
        {details && <LineCounts {...totalLines(details.files)} />}
      </div>
      {details ? (
        details.files.map((file) => (
          <button
            className="historical-file"
            key={file.path}
            onClick={() => onFile({ file, source: 'commit', oid: commit.oid })}
          >
            <FileIcon path={file.path} />
            <span className="historical-file-name">{file.path}</span>
            <LineCounts additions={file.additions} deletions={file.deletions} />
            <FileStatusIcon file={file} />
          </button>
        ))
      ) : (
        <p className="subtle-empty">Loading changes…</p>
      )}
    </div>
  );
}
