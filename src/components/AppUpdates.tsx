import { SettingsSection } from './SettingsSection';
import { Download, X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { desktop } from '../api';
import { errorMessage } from '../types';
import { Spinner } from './Spinner';
import { useToast } from './Toasts';
import { useMenuActions } from '../appMenu';

type Phase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'installing'
  | 'installed'
  | 'current'
  | 'disabled'
  | 'error';

function useAppUpdates() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [version, setVersion] = useState('');
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [downloadFinished, setDownloadFinished] = useState(false);
  /** Whether the pop-up shows, until it is dismissed. */
  const [announced, setAnnounced] = useState(false);
  const pending = useRef<Update | null>(null);
  const locked = useRef(false);
  const installed = useRef(false);

  /** Check for an update, returning the outcome unless it failed or the pop-up shows it. */
  async function checkNow(announce = true): Promise<string | undefined> {
    if (!desktop || locked.current || installed.current) return;
    locked.current = true;
    setPhase('checking');
    setMessage('');
    try {
      if (!(await invoke<boolean>('updater_configured'))) {
        setPhase('disabled');
        return 'Updates are not configured for this build.';
      }
      const update = await check({ timeout: 15000 });
      await pending.current?.close();
      pending.current = update;
      setVersion(update?.version || '');
      setPhase(update ? 'available' : 'current');
      setAnnounced(!!update && announce);
      return update ? undefined : 'You are running the latest version.';
    } catch (error) {
      setMessage(`Could not check for updates: ${errorMessage(error)}`);
      setPhase('error');
    } finally {
      locked.current = false;
    }
  }

  async function install() {
    if (!pending.current || locked.current) return;
    locked.current = true;
    setPhase('installing');
    setProgress(null);
    setDownloadFinished(false);
    let downloaded = 0;
    let total = 0;
    try {
      await pending.current.downloadAndInstall((event) => {
        if (event.event === 'Started') total = event.data.contentLength || 0;
        if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          if (total) setProgress(Math.min(100, Math.round((downloaded / total) * 100)));
        }
        if (event.event === 'Finished') setDownloadFinished(true);
      });
      installed.current = true;
      setPhase('installed');
      await pending.current.close().catch(() => {});
      pending.current = null;
    } catch (error) {
      setMessage(`Could not install the update: ${errorMessage(error)}`);
      setPhase('error');
    } finally {
      locked.current = false;
    }
  }

  async function restart() {
    try {
      await relaunch();
    } catch (error) {
      setMessage(`Please restart GitKitten manually: ${errorMessage(error)}`);
    }
  }

  useEffect(() => {
    if (!desktop) return;
    // Deferring lets StrictMode clean up its first effect before a check starts.
    const initial = window.setTimeout(() => void checkNow(), 1000);
    const interval = window.setInterval(
      () => {
        if (!pending.current) void checkNow();
      },
      6 * 60 * 60 * 1000,
    );
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, []);

  return {
    phase,
    version,
    message,
    progress,
    downloadFinished,
    announced,
    dismiss: () => setAnnounced(false),
    checkNow,
    install,
    restart,
  };
}

const Updates = createContext<ReturnType<typeof useAppUpdates> | null>(null);
export function UpdateProvider({ children }: { children: ReactNode }) {
  const updates = useAppUpdates();
  const toast = useToast();
  useMenuActions({
    check_updates:
      !['checking', 'installing', 'installed'].includes(updates.phase) &&
      (() => void updates.checkNow().then((result) => result && toast.info(result))),
  });
  return <Updates.Provider value={updates}>{children}</Updates.Provider>;
}

export function UpdateBanner() {
  const updates = useContext(Updates)!;
  if (!updates.message) return null;
  return (
    <div className="notice" role="alert">
      {updates.message}
    </div>
  );
}

const INSTALL_HINT = 'Save your work first; installing may close the app.';

/** The next step of an update, shared by the footer, the pop-up and Settings. */
function useUpdateAction(busy: boolean) {
  const updates = useContext(Updates)!;
  const { phase, progress } = updates;
  const installing = phase === 'installing';
  const label =
    phase === 'installed'
      ? 'Restart GitKitten'
      : phase === 'error'
        ? 'Retry update check'
        : installing
          ? updates.downloadFinished
            ? 'Installing update…'
            : `Downloading update${progress === null ? '…' : `: ${progress}%`}`
          : 'Download update';
  return {
    updates,
    installing,
    label,
    /** There is an update to download, being installed or waiting for a restart. */
    ready: ['available', 'installing', 'installed'].includes(phase),
    disabled: busy || installing,
    run: () => {
      if (phase === 'available') void updates.install();
      else if (phase === 'installed') void updates.restart();
      else if (phase === 'error') void updates.checkNow();
    },
  };
}

export function UpdateFooter({ busy }: { busy: boolean }) {
  const { updates, installing, label, ready, disabled, run } = useUpdateAction(busy);
  if (!ready && updates.phase !== 'error') return null;
  return (
    <span className="update-footer" aria-live="polite">
      <button
        type="button"
        className="update-link"
        aria-label={label}
        disabled={disabled}
        data-tooltip={
          updates.phase === 'available'
            ? `Download and install GitKitten ${updates.version}. ${INSTALL_HINT}`
            : label
        }
        onClick={run}
      >
        {installing && <Spinner size={12} />}
        {label}
        {!installing && ' →'}
      </button>
    </span>
  );
}

/** Announces a new version beside the toasts, without taking focus from what is being typed. */
export function UpdatePopup({ busy }: { busy: boolean }) {
  const { updates, installing, label, ready, disabled, run } = useUpdateAction(busy);
  const region = document.querySelector('.toast-region');
  if (!region || !ready || !updates.announced) return null;
  const installed = updates.phase === 'installed';
  return createPortal(
    <section className="toast update-popup" aria-label="App update">
      <Download className="toast-icon" size={16} aria-hidden />
      <div className="toast-body">
        <div role="status">
          <strong>{installed ? 'Update installed' : 'Update available'}</strong>
          <p>
            {installed
              ? `Restart to start using GitKitten ${updates.version}.`
              : `GitKitten ${updates.version} is available. You have ${__APP_VERSION__}. ${INSTALL_HINT}`}
          </p>
        </div>
        <div className="update-actions">
          <button type="button" className="primary" disabled={disabled} onClick={run}>
            {installing && <Spinner size={12} />}
            {label}
          </button>
          <button type="button" onClick={updates.dismiss}>
            {installing ? 'Hide' : 'Later'}
          </button>
        </div>
      </div>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss update"
        onClick={updates.dismiss}
      >
        <X size={14} />
      </button>
    </section>,
    region,
  );
}

export function UpdateSettings({ busy }: { busy: boolean }) {
  const { updates, installing, label, ready, disabled, run } = useUpdateAction(busy);
  const { phase, version } = updates;
  return (
    <SettingsSection title="App updates" icon={<Download size={17} aria-hidden="true" />} open>
      <p>GitKitten automatically checks for signed updates at startup and every six hours.</p>
      <div className="update-actions">
        {ready && (
          <button type="button" className="primary" disabled={disabled} onClick={run}>
            {installing && <Spinner />}
            {label}
          </button>
        )}
        {!installing && phase !== 'installed' && (
          <button
            type="button"
            disabled={phase === 'checking'}
            // The result shows here, so the pop-up is not needed as well.
            onClick={() => void updates.checkNow(false)}
          >
            {phase === 'checking' && <Spinner />}
            {phase === 'checking' ? 'Checking for updates…' : 'Check for updates'}
          </button>
        )}
      </div>
      <p role="status">
        {phase === 'current' && 'You are running the latest version.'}
        {phase === 'disabled' && 'Updates are not configured for this build.'}
        {phase === 'available' && `Version ${version} is available. ${INSTALL_HINT}`}
        {phase === 'installed' && !updates.message && `Version ${version} is installed.`}
        {updates.message}
      </p>
    </SettingsSection>
  );
}
