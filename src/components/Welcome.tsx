import type { MouseEvent } from 'react';
import { Download, FolderOpen, Github, Pin, Plus } from 'lucide-react';
import { desktop } from '../api';
import type { GitHubAuth } from '../hooks/useGitHubAuth';
import { displayPath, repositoryName } from '../paths';
import { usePins } from '../pins';
import { inSandbox } from '../sandbox/flag';
import { GitHubConnection } from './GitHubConnection';
import { ChangesDot, SyncCounts } from './SyncCounts';
import type { RemoteStatus } from '../types';

interface Props {
  auth: GitHubAuth;
  recentRepositories: string[];
  /** Background-fetched counts for each project, by path. */
  remoteStatus?: Record<string, RemoteStatus>;
  onOpen: () => Promise<void>;
  onClone: () => void;
  onInitialize: () => Promise<void>;
  onRecent: (path: string) => Promise<void>;
  onRepositoryMenu: (path: string, event: MouseEvent<HTMLElement>) => void;
  onGitHub: () => void;
}

export function Welcome({
  auth,
  recentRepositories,
  remoteStatus = {},
  onOpen,
  onClone,
  onInitialize,
  onRecent,
  onRepositoryMenu,
  onGitHub,
}: Props) {
  const locked = !auth.account;
  const pinned = usePins().repositories;
  const repositories = [...new Set([...pinned, ...recentRepositories])];
  return (
    <main className="welcome">
      <div className="welcome-card">
        <div className="welcome-heading">
          <img src="/brand/gitkitten-logo.png" alt="GitKitten" />
          <div>
            <h1>Welcome to GitKitten</h1>
            <p>
              {auth.account
                ? 'Open a repository to get started.'
                : 'Sign in to access your repositories.'}
            </p>
          </div>
        </div>
        {desktop && !auth.account && <GitHubConnection auth={auth} />}
        <div className="welcome-actions" aria-label="Repository actions">
          <button disabled={locked} onClick={() => void onOpen()}>
            <FolderOpen size={21} />
            <strong>Open a repository</strong>
            <span>Choose a local folder</span>
          </button>
          <button disabled={locked} onClick={onClone}>
            <Download size={21} />
            <strong>Clone repository</strong>
            <span>Download from a remote</span>
          </button>
          <button disabled={locked} onClick={() => void onInitialize()}>
            <Plus size={21} />
            <strong>New repository</strong>
            <span>Start in a local folder</span>
          </button>
        </div>
        {auth.account && (
          <section className="welcome-recent">
            <div className="recent-heading">
              <h2>Recent repositories</h2>
              <button className="text-button" onClick={onGitHub}>
                <Github size={14} />
                Browse GitHub
              </button>
            </div>
            {repositories.length ? (
              <div className="recent-list">
                {repositories.map((path) => (
                  <button
                    className="recent-repo"
                    key={path}
                    onClick={() => void onRecent(path)}
                    onContextMenu={(event) => onRepositoryMenu(path, event)}
                  >
                    <FolderOpen size={17} />
                    <div>
                      <strong>{repositoryName(path)}</strong>
                      <span>{displayPath(path)}</span>
                    </div>
                    {pinned.includes(path) && <Pin size={13} aria-label="Pinned" />}
                    {remoteStatus[path]?.dirty && <ChangesDot />}
                    {remoteStatus[path] && (
                      <SyncCounts
                        ahead={remoteStatus[path].ahead}
                        behind={remoteStatus[path].behind}
                      />
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <p className="recent-empty">Your recently opened repositories will appear here.</p>
            )}
          </section>
        )}
        {inSandbox() && (
          <div className="browser-note">
            <span>
              <strong>Browser sandbox.</strong> Git and GitHub are simulated in this tab with a
              sample project, so every action is safe to try. Sign in, then open idle-airways.
              Reload the page to start over.
            </span>
          </div>
        )}
      </div>
    </main>
  );
}
