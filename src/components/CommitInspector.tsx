import { DateText } from './DateText';
import { CommitChecks } from './ChecksBadge';
import { useEffect, useState, type MouseEvent } from 'react';
import { api, type CommitGitHub } from '../api';
import { accountLogin, type GitHubRemote } from '../github';
import { authorMenu } from '../menus';
import { GitCommitHorizontal, ShieldAlert, ShieldCheck, ShieldQuestion, X } from 'lucide-react';
import { FileStatusIcon } from './FileStatusIcon';
import { LineCounts, totalLines } from './LineCounts';
import {
  errorMessage,
  type Commit,
  type CommitDetails,
  type FileChange,
  type FileSelection,
  type GitHubAccount,
  type Signature,
} from '../types';
import { ContextMenu, useContextMenu } from './ContextMenu';
import { inSandbox } from '../sandbox/flag';
import { FileIcon } from './FileIcon';
import { CommitDescription } from './CommitDescription';
import { displayPath } from '../paths';
/** GitHub's view of each commit, cached per repository and commit. */
const lookups = new Map<string, Promise<CommitGitHub | null>>();

interface Props {
  path: string;
  commit: Commit;
  authorAvatar?: string | null;
  /** The signed-in account, to recognise the user's own unpublished commits. */
  account?: GitHubAccount | null;
  details: CommitDetails | null;
  onFile: (file: FileSelection) => void;
  onClose: () => void;
  /** Reports a file that could not be opened. */
  onError?: (message: string) => void;
  onCopy: (text: string, what: string) => void;
  /** The file's history, and who changed its lines as of this commit. */
  onHistory: (file: string) => void;
  onBlame: (file: string, oid: string) => void;
  /** Bring back the file as it was in commit `oid`. */
  onRestore: (file: string, oid: string) => void;
  editorName: string;
  /** Why files cannot be restored now. */
  blocked: string | false;
}
export function CommitInspector({
  path,
  commit,
  authorAvatar,
  account,
  details,
  onFile,
  onClose,
  onError,
  onCopy,
  onHistory,
  onBlame,
  onRestore,
  editorName,
  blocked,
}: Props) {
  const menus = useContextMenu();
  function fileMenu(file: FileChange, event: MouseEvent<HTMLElement>) {
    const external = (action: 'reveal' | 'editor' | 'open') => () =>
      void api.fileAction(path, file.path, action).catch((error) => onError?.(errorMessage(error)));
    const desktopOnly = inSandbox() && 'Available in the desktop app.';
    const deleted = file.index === 'D';
    // A deleted file's last version is in the commit before.
    const source = deleted ? commit.parents[0] : commit.oid;
    menus.open(event, `Actions for ${displayPath(file.path)}`, [
      { label: 'Show file history', onSelect: () => onHistory(file.path) },
      {
        label: 'Blame at this commit',
        disabled: deleted && 'This commit deleted the file.',
        onSelect: () => onBlame(file.path, commit.oid),
      },
      { label: 'Copy file path', onSelect: () => onCopy(displayPath(file.path), 'file path') },
      'separator',
      {
        label: 'Show in file manager',
        disabled: desktopOnly,
        onSelect: external('reveal'),
      },
      {
        label: `Open current version in ${editorName}`,
        disabled: desktopOnly,
        onSelect: external('editor'),
      },
      {
        label: 'Open with default program',
        disabled: desktopOnly,
        onSelect: external('open'),
      },
      'separator',
      {
        label: deleted ? 'Restore deleted file…' : 'Restore this version…',
        disabled: blocked,
        onSelect: () => onRestore(file.path, source),
      },
    ]);
  }
  /** Double-click opens the file as it is now in the working tree. */
  const openFile = (file: string) => {
    if (inSandbox()) return onError?.('Opening files is available in the desktop app.');
    void api.fileAction(path, file, 'open').catch((error) => onError?.(errorMessage(error)));
  };
  const [login, setLogin] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [remote, setRemote] = useState<GitHubRemote | null>(null);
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
    setLogin(null);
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
        setLogin(info?.login ?? null);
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
  const [signature, setSignature] = useState<Signature | null>(null);
  useEffect(() => {
    let current = true;
    setSignature(null);
    void api
      .commitSignature(path, commit.oid)
      .then((found) => current && setSignature(found))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [path, commit.oid]);
  const description = details?.message.split('\n').slice(1).join('\n').trim();
  const shownAvatar = avatar ?? authorAvatar;
  const openAuthorMenu = (event: MouseEvent<HTMLElement>) =>
    menus.open(
      event,
      `Actions for ${commit.author}`,
      authorMenu(
        commit,
        remote,
        login ?? accountLogin(commit.email, authorAvatar, account, remote),
        {
          copy: onCopy,
          openUrl: (url) => void api.openUrl(url).catch((error) => onError?.(errorMessage(error))),
        },
      ),
    );
  return (
    <div className="commit-inspector">
      <div className="inspector-title">
        <GitCommitHorizontal size={17} />
        <h3>Commit details</h3>
        <button
          className="commit-sha"
          data-tooltip={`Copy ${commit.oid}`}
          aria-label={`Copy commit ID ${commit.oid}`}
          onClick={() => onCopy(commit.oid, 'commit ID')}
        >
          <code>{commit.oid.slice(0, 8)}</code>
        </button>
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
        <CommitChecks remote={remote} sha={commit.oid} onError={onError}>
          <div
            className="author-person"
            role="group"
            aria-label={`Author ${commit.author}`}
            tabIndex={0}
            onContextMenu={openAuthorMenu}
          >
            {shownAvatar && !failed ? (
              <img
                className="avatar"
                src={shownAvatar}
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
                {!verified && signature && <SignatureBadge signature={signature} />}
              </strong>
              <small>
                <DateText value={commit.date} format={{ dateStyle: 'medium' }} />
              </small>
            </div>
          </div>
        </CommitChecks>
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
              onContextMenu={(event) => fileMenu(file, event)}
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
      <ContextMenu menu={menus.menu} onClose={menus.close} />
    </div>
  );
}

/** How a commit's signature looks to the signing tools on this device. */
function SignatureBadge({ signature }: { signature: Signature }) {
  const by = signature.signer ? ` by ${signature.signer}` : '';
  const key = signature.key ? ` (key ${signature.key})` : '';
  const [label, tone, tooltip] = {
    good: ['Signed', 'good', `Signed${by}${key}, checked with the keys on this device.`],
    untrusted: [
      'Signed',
      'good',
      `Signed${by}${key}. The signature is valid, but the key is not marked as trusted here.`,
    ],
    unknown: [
      'Signed',
      'unknown',
      `Signed${key}, but it cannot be checked with the keys and tools on this device.`,
    ],
    expired: ['Expired key', 'warn', `Signed${by}${key} with a key that has expired.`],
    revoked: ['Revoked key', 'bad', `Signed${by}${key} with a key that was revoked.`],
    bad: ['Bad signature', 'bad', `The signature${key} does not match this commit.`],
  }[signature.state];
  const Icon = tone === 'good' ? ShieldCheck : tone === 'unknown' ? ShieldQuestion : ShieldAlert;
  return (
    <span className={`verified-badge signature-${tone}`} data-tooltip={tooltip}>
      <Icon size={11} aria-hidden="true" />
      {label}
    </span>
  );
}
