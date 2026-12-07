import { DateText } from './DateText';
import { ChecksBadge } from './ChecksBadge';
import { useEffect, useState } from 'react';
import { api, type CommitGitHub } from '../api';
import { GitCommitHorizontal, ShieldCheck, X } from 'lucide-react';
import { FileStatusIcon } from './FileStatusIcon';
import { LineCounts, totalLines } from './LineCounts';
import { errorMessage, type Commit, type CommitDetails, type FileSelection } from '../types';
import { inSandbox } from '../sandbox/flag';
import { FileIcon } from './FileIcon';
import { CommitDescription } from './CommitDescription';
import { displayPath } from '../paths';
/** GitHub's view of each commit, cached per repository and commit. */
const lookups = new Map<string, Promise<CommitGitHub | null>>();

interface Props {
  path: string;
  commit: Commit;
  details: CommitDetails | null;
  onFile: (file: FileSelection) => void;
  onClose: () => void;
  /** Reports a file that could not be opened. */
  onError?: (message: string) => void;
}
export function CommitInspector({ path, commit, details, onFile, onClose, onError }: Props) {
  /** Double-click opens the file as it is now in the working tree. */
  const openFile = (file: string) => {
    if (inSandbox()) return onError?.('Opening files is available in the desktop app.');
    void api.fileAction(path, file, 'open').catch((error) => onError?.(errorMessage(error)));
  };
  const [avatar, setAvatar] = useState<string | null>(null);
  const [remote, setRemote] = useState<{ owner: string; repo: string } | null>(null);
  useEffect(() => {
    let current = true;
    void api
      .githubRemote(path)
      .then((found) => current && setRemote(found))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [path]);
  const [verified, setVerified] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setAvatar(null);
    setVerified(false);
    setFailed(false);
    const key = `${path}:${commit.oid}`;
    let lookup = lookups.get(key);
    if (!lookup) {
      lookup = api
        .githubRemote(path)
        .then((remote) =>
          remote ? api.commitGitHub(remote.owner, remote.repo, commit.oid) : null,
        );
      if (lookups.size > 500) lookups.clear();
      lookups.set(key, lookup);
      void lookup.catch(() => lookups.delete(key));
    }
    void lookup
      .then((info) => {
        if (!current) return;
        setAvatar(info?.avatarUrl ?? null);
        setVerified(!!info?.verified);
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
        <ChecksBadge remote={remote} sha={commit.oid} />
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
            <strong>
              {commit.author}
              {verified && (
                <span
                  className="verified-badge"
                  data-tooltip="GitHub verified this commit's signature"
                >
                  <ShieldCheck size={11} aria-hidden="true" />
                  Verified
                </span>
              )}
            </strong>
            <small>
              <DateText value={commit.date} format={{ dateStyle: 'medium' }} />
            </small>
          </div>
        </div>
        {description && <CommitDescription text={description} />}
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
              data-file={file.path}
              key={file.path}
              onClick={() => onFile({ file, source: 'commit', oid: commit.oid })}
              onDoubleClick={() => openFile(file.path)}
            >
              <FileIcon path={file.path} />
              <span className="historical-file-name">{displayPath(file.path)}</span>
              <LineCounts additions={file.additions} deletions={file.deletions} />
              <FileStatusIcon file={file} />
            </button>
          ))
        ) : (
          <p className="subtle-empty loading-message">Loading changes…</p>
        )}
      </div>
    </div>
  );
}
