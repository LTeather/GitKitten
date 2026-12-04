import { useEffect, useState } from 'react';
import { api } from '../api';
import { GitCommitHorizontal, X } from 'lucide-react';
import { FileStatusIcon } from './FileStatusIcon';
import { LineCounts, totalLines } from './LineCounts';
import { type Commit, type CommitDetails, type FileSelection } from '../types';
import { FileIcon } from './FileIcon';
const avatars = new Map<string, Promise<string | null>>();

interface Props {
  path: string;
  commit: Commit;
  details: CommitDetails | null;
  onFile: (file: FileSelection) => void;
  onClose: () => void;
}
export function CommitInspector({ path, commit, details, onFile, onClose }: Props) {
  const [avatar, setAvatar] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setAvatar(null);
    setFailed(false);
    const key = `${path}:${commit.oid}`;
    let lookup = avatars.get(key);
    if (!lookup) {
      lookup = api
        .githubRemote(path)
        .then((remote) =>
          remote ? api.commitAvatar(remote.owner, remote.repo, commit.oid) : null,
        );
      if (avatars.size > 500) avatars.clear();
      avatars.set(key, lookup);
      void lookup.catch(() => avatars.delete(key));
    }
    void lookup
      .then((url) => {
        if (current) setAvatar(url);
      })
      .catch(() => {
        /* Local or unpublished commits keep their initial. */
      });
    return () => {
      current = false;
    };
  }, [path, commit.oid]);
  const description = details?.message.split('\n').slice(1).join('\n').trim();
  return (
    <div className="commit-inspector">
      <div className="inspector-title">
        <GitCommitHorizontal size={17} />
        <h3>Commit details</h3>
        <code
          className="commit-sha"
          tabIndex={0}
          data-tooltip={commit.oid}
          aria-label={`Commit ID: ${commit.oid}`}
        >
          {commit.oid.slice(0, 8)}
        </code>
        <button
          data-tooltip="Show working changes"
          aria-label="Show working changes"
          onClick={() => onClose()}
        >
          <X size={16} />
        </button>
      </div>
      <div className="commit-info">
        <h2>{commit.subject}</h2>
        <div className="author-card">
          {avatar && !failed ? (
            <img
              className="avatar"
              src={avatar}
              alt={`${commit.author}'s GitHub avatar`}
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
            />
          ) : (
            <span className="avatar">{commit.author.slice(0, 1)}</span>
          )}
          <div>
            <strong>{commit.author}</strong>
            <small>{new Date(commit.date).toLocaleString()}</small>
          </div>
        </div>
        {description && (
          <section className="commit-description" aria-label="Commit description">
            <h3>Description</h3>
            <p className="commit-body">{description}</p>
          </section>
        )}
      </div>
      <div className="section-heading">
        <span>
          CHANGED FILES <b>{details?.files.length ?? '…'}</b>
        </span>
        {details && <LineCounts {...totalLines(details.files)} />}
      </div>
      <div className="historical-files" role="region" aria-label="Committed files">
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
    </div>
  );
}
