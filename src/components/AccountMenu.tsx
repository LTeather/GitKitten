import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Keyboard, ListChecks, LogOut, Settings, Terminal } from 'lucide-react';
import type { GitHubAccount } from '../types';

interface Props {
  account: GitHubAccount;
  onSettings: () => void;
  onShortcuts: () => void;
  onActivity: () => void;
  /** Open a terminal in the current repository; absent with no repository open. */
  onTerminal?: () => void;
  terminalDisabled?: boolean;
  onSignOut: () => Promise<void>;
}

export function AccountMenu({
  account,
  onSettings,
  onShortcuts,
  onActivity,
  onTerminal,
  terminalDisabled,
  onSignOut,
}: Props) {
  const [open, setOpen] = useState(false);
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    } else if (event.key === 'Tab') setOpen(false);
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = Array.from(
        menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') || [],
      );
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : (current + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
      items[next]?.focus();
    }
  }

  return (
    <div className="account-menu" ref={root}>
      <button
        ref={trigger}
        className="account-trigger"
        aria-label="Account menu"
        data-tooltip={`GitHub account: ${account.login}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="account-menu"
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="profile-avatar">
          {account.avatarUrl && failedAvatar !== account.avatarUrl ? (
            <img
              src={account.avatarUrl}
              alt={`${account.login}'s GitHub profile`}
              referrerPolicy="no-referrer"
              onError={() => setFailedAvatar(account.avatarUrl)}
            />
          ) : (
            <span aria-hidden="true">{account.login.slice(0, 1).toUpperCase()}</span>
          )}
        </span>
        <ChevronDown size={11} />
      </button>
      {open && (
        <div
          ref={menu}
          className="account-popover"
          id="account-menu"
          role="menu"
          aria-label="GitHub account"
          onKeyDown={keydown}
        >
          <div className="account-identity">
            <small>Signed in as</small>
            <strong>{account.login}</strong>
          </div>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onActivity();
            }}
          >
            <ListChecks size={15} />
            Activity log
          </button>
          {onTerminal && (
            <button
              role="menuitem"
              disabled={terminalDisabled}
              onClick={() => {
                setOpen(false);
                onTerminal();
              }}
            >
              <Terminal size={15} />
              Open terminal
            </button>
          )}
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onShortcuts();
            }}
          >
            <Keyboard size={15} />
            Keyboard shortcuts
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onSettings();
            }}
          >
            <Settings size={15} />
            Settings
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void onSignOut();
            }}
          >
            <LogOut size={15} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
