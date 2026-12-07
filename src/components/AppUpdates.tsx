import { SettingsSection } from './SettingsSection';
import { Download } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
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
  const pending = useRef<Update | null>(null);
  const locked = useRef(false);
  const installed = useRef(false);

  /** Check for an update, returning the outcome unless it failed. */
  async function checkNow(): Promise<string | undefined> {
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
      return update
        ? `Version ${update.version} is ready to download from the footer.`
        : 'You are running the latest version.';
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

  return { phase, version, message, progress, downloadFinished, checkNow, install, restart };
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

export function UpdateFooter({ busy }: { busy: boolean }) {
  const updates = useContext(Updates)!;
  if (!['available', 'installing', 'installed', 'error'].includes(updates.phase)) return null;
  const installing = updates.phase === 'installing';
  const label =
    updates.phase === 'installed'
      ? 'Restart GitKitten'
      : updates.phase === 'error'
        ? 'Retry update check'
        : installing
          ? updates.downloadFinished
            ? 'Installing update…'
            : `Downloading update${updates.progress === null ? '…' : `: ${updates.progress}%`}`
          : 'Download update';
  return (
    <span className="update-footer" aria-live="polite">
      <button
        type="button"
        className="update-link"
        aria-label={label}
        disabled={busy || installing}
        data-tooltip={
          updates.phase === 'available'
            ? `Download and install GitKitten ${updates.version}. Save your work first; installation may close the app.`
            : label
        }
        onClick={() => {
          if (updates.phase === 'available') void updates.install();
          else if (updates.phase === 'installed') void updates.restart();
          else if (updates.phase === 'error') void updates.checkNow();
        }}
      >
        {installing && <Spinner size={12} />}
        {label}
        {!installing && ' →'}
      </button>
    </span>
  );
}

export function UpdateSettings() {
  const updates = useContext(Updates)!;
  const busy = ['checking', 'installing', 'installed'].includes(updates.phase);
  return (
    <SettingsSection title="App updates" icon={<Download size={17} aria-hidden="true" />} open>
      <p>GitKitten automatically checks for signed updates at startup and every six hours.</p>
      <button disabled={busy} onClick={() => void updates.checkNow()}>
        {updates.phase === 'checking' && <Spinner />}
        {updates.phase === 'checking' ? 'Checking for updates…' : 'Check for updates'}
      </button>
      <p role="status">
        {updates.phase === 'current' && 'You are running the latest version.'}
        {updates.phase === 'disabled' && 'Updates are not configured for this build.'}
        {updates.phase === 'available' &&
          `Version ${updates.version} is ready to download from the footer.`}
        {updates.message}
      </p>
    </SettingsSection>
  );
}
