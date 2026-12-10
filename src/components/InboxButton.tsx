import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Bell, CheckCheck, CircleDot, GitPullRequest, ShieldAlert, X } from 'lucide-react';
import { api } from '../api';
import {
  inboxKey,
  inboxRows,
  loadInboxDismissed,
  loadInboxSeen,
  saveInboxDismissed,
  saveInboxSeen,
  seenState,
  unseenCount,
  withoutDismissed,
  type Inbox,
  type InboxItem,
} from '../inbox';
import { mergeSecurityItems, securityInboxItems } from '../security';
import { errorMessage } from '../types';
import { DateText } from './DateText';
import { RefreshIcon } from './Spinner';

/** Looking again sooner than this when the window regains focus is not worth a search. */
const STALE = 3 * 60_000;
/** The first look waits for the app to settle after it starts. */
const FIRST_LOOK = 8_000;
/** Recent repositories whose security alerts are read, the open one first. */
const SECURITY_PROJECTS = 5;

/**
 * Urgent security alerts in the most recent repositories that have a GitHub
 * remote. One that cannot be read, or whose alerts are turned off, is skipped.
 */
async function securityItems(projects: string[]) {
  const remotes = await Promise.all(
    projects.slice(0, SECURITY_PROJECTS).map((path) => api.githubRemote(path).catch(() => null)),
  );
  const names = [
    ...new Set(remotes.flatMap((remote) => (remote ? [`${remote.owner}/${remote.repo}`] : []))),
  ];
  const lists = await Promise.all(
    names.map((name) => {
      const [owner, repo] = name.split('/');
      return api
        .githubSecurity(owner, repo)
        .then((security) => securityInboxItems(name, security))
        .catch(() => []);
    }),
  );
  return mergeSecurityItems(lists);
}

interface Props {
  login: string;
  /** Recent repositories, newest first; their urgent security alerts are listed too. */
  projects: string[];
  /** Show an item: in the app when its repository is here, otherwise on GitHub. */
  onOpen: (item: InboxItem) => void;
}

/**
 * The toolbar's bell: pull requests and issues waiting for the signed-in person.
 * GitHub is asked when the app starts, when the bell opens, and when the window
 * comes back after a while; never on a timer.
 */
export function InboxButton({ login, projects, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // When each item was last read, remembered on this device; changes make it unread.
  const [seen, setSeen] = useState(() => loadInboxSeen(login));
  const markRead = (items: InboxItem[]) => {
    const read = seenState(items);
    // Read again, an item moves to the end, so the oldest marks are the ones dropped.
    const kept = Object.entries(seen).filter(([key]) => !(key in read));
    const next = { ...Object.fromEntries(kept), ...read };
    setSeen(next);
    saveInboxSeen(login, next);
  };
  // Items dismissed as they were then; one that changes on GitHub comes back.
  const [dismissed, setDismissed] = useState(() => loadInboxDismissed(login));
  const dismiss = (item: InboxItem, row: HTMLElement | null) => {
    // Keep the keyboard in the list: on the next item, or the one before.
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('.inbox-row') ?? [])];
    const at = row ? rows.indexOf(row) : -1;
    const neighbour = (rows[at + 1] ?? rows[at - 1])?.querySelector<HTMLElement>('.inbox-item');
    const key = inboxKey(item);
    const kept = Object.entries(dismissed).filter(([name]) => name !== key);
    const next = { ...Object.fromEntries(kept), [key]: item.updated };
    setDismissed(next);
    saveInboxDismissed(login, next);
    requestAnimationFrame(() => (neighbour ?? list.current)?.focus());
  };
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const looked = useRef(0);
  const request = useRef(0);
  const recent = useRef(projects);
  recent.current = projects;

  const look = useCallback(() => {
    const current = ++request.current;
    looked.current = Date.now();
    setLoading(true);
    setError('');
    void Promise.all([api.githubInbox(), securityItems(recent.current)])
      .then(([found, security]) => current === request.current && setInbox({ ...found, security }))
      .catch((error) => current === request.current && setError(errorMessage(error)))
      .finally(() => current === request.current && setLoading(false));
  }, []);

  useEffect(() => {
    setSeen(loadInboxSeen(login));
    setDismissed(loadInboxDismissed(login));
    setInbox(null);
    const first = window.setTimeout(look, FIRST_LOOK);
    const focused = () => {
      if (looked.current && Date.now() - looked.current > STALE) look();
    };
    window.addEventListener('focus', focused);
    return () => {
      window.clearTimeout(first);
      window.removeEventListener('focus', focused);
      // Answers for an account that signed out are not shown.
      request.current++;
    };
  }, [login, look]);

  useEffect(() => {
    if (!open) return;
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
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = Array.from(
        list.current?.querySelectorAll<HTMLButtonElement>('.inbox-item') ?? [],
      );
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : (at + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
      items[next]?.focus();
    }
  }

  const shown = inbox && withoutDismissed(inbox, dismissed);
  const unseen = shown ? unseenCount(shown, seen) : 0;
  const sections = shown ? inboxRows(shown) : [];
  return (
    <div className="inbox-menu" ref={root}>
      <button
        ref={trigger}
        className="inbox-trigger"
        aria-label={unseen ? `Inbox, ${unseen} unread` : 'Inbox'}
        data-tooltip="Waiting for you on GitHub"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!open && Date.now() - looked.current > 30_000) look();
          setOpen(!open);
        }}
      >
        <Bell size={18} />
        {unseen > 0 && <span className="inbox-dot" aria-hidden="true" />}
      </button>
      {open && (
        <div
          className="inbox-popover"
          role="dialog"
          aria-label="Inbox"
          onKeyDown={keydown}
          ref={list}
          tabIndex={-1}
        >
          <div className="inbox-header">
            <strong>Inbox</strong>
            <button
              className="inbox-read-all"
              disabled={!unseen}
              onClick={() => inbox && markRead(sections.flatMap((section) => section.items))}
            >
              <CheckCheck size={13} /> Mark all as read
            </button>
            <button
              aria-label="Refresh inbox"
              data-tooltip="Refresh"
              disabled={loading}
              onClick={look}
            >
              <RefreshIcon size={13} busy={loading} />
            </button>
          </div>
          {error && (
            <p className="notice error inbox-note" role="alert">
              {error}
            </p>
          )}
          {!inbox && !error && <p className="inbox-note loading-message">Looking on GitHub…</p>}
          {shown && !sections.length && !error && (
            <p className="inbox-note">Nothing is waiting for you.</p>
          )}
          {sections.map((section) => (
            <section key={section.kind} aria-label={section.title}>
              <h3>{section.title}</h3>
              {section.items.map((item) => (
                <div key={inboxKey(item)} className="inbox-row">
                  <button
                    className="inbox-item"
                    onClick={() => {
                      markRead([item]);
                      setOpen(false);
                      onOpen(item);
                    }}
                  >
                    {item.alert ? (
                      <ShieldAlert
                        size={14}
                        className={`state-icon severity-${item.alert.severity}`}
                        aria-hidden="true"
                      />
                    ) : item.pull ? (
                      <GitPullRequest size={14} className="state-icon open" aria-hidden="true" />
                    ) : (
                      <CircleDot size={14} className="state-icon open" aria-hidden="true" />
                    )}
                    <span className="inbox-text">
                      <span className="inbox-title">{item.title}</span>
                      <small>
                        {item.alert
                          ? `${item.repo} · ${item.alert.severity} · ${
                              item.alert.source === 'dependabot' ? 'Dependabot' : 'Code scanning'
                            }`
                          : `${item.repo}#${item.number}`}
                        {item.author ? ` · ${item.author}` : ''}
                        {item.updated && (
                          <>
                            {' · '}
                            <DateText value={item.updated} />
                          </>
                        )}
                      </small>
                    </span>
                    {seen[inboxKey(item)] !== item.updated && (
                      <span className="inbox-new" aria-label="Unread" />
                    )}
                  </button>
                  <button
                    className="inbox-dismiss"
                    aria-label={`Remove ${item.title} from the inbox`}
                    data-tooltip="Remove · comes back if it changes"
                    onClick={(event) => dismiss(item, event.currentTarget.closest('.inbox-row'))}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
