import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Bell, CheckCheck, CircleDot, GitPullRequest } from 'lucide-react';
import { api } from '../api';
import {
  inboxRows,
  loadInboxSeen,
  saveInboxSeen,
  seenState,
  unseenCount,
  type Inbox,
  type InboxItem,
} from '../inbox';
import { errorMessage } from '../types';
import { DateText } from './DateText';
import { RefreshIcon } from './Spinner';

/** Looking again sooner than this when the window regains focus is not worth a search. */
const STALE = 3 * 60_000;
/** The first look waits for the app to settle after it starts. */
const FIRST_LOOK = 8_000;

interface Props {
  login: string;
  /** Show an item: in the app when its repository is here, otherwise on GitHub. */
  onOpen: (item: InboxItem) => void;
}

/**
 * The toolbar's bell: pull requests and issues waiting for the signed-in person.
 * GitHub is asked when the app starts, when the bell opens, and when the window
 * comes back after a while; never on a timer.
 */
export function InboxButton({ login, onOpen }: Props) {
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
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const looked = useRef(0);
  const request = useRef(0);

  const look = useCallback(() => {
    const current = ++request.current;
    looked.current = Date.now();
    setLoading(true);
    setError('');
    void api
      .githubInbox()
      .then((found) => current === request.current && setInbox(found))
      .catch((error) => current === request.current && setError(errorMessage(error)))
      .finally(() => current === request.current && setLoading(false));
  }, []);

  useEffect(() => {
    setSeen(loadInboxSeen(login));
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

  const unseen = inbox ? unseenCount(inbox, seen) : 0;
  const sections = inbox ? inboxRows(inbox) : [];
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
          {inbox && !sections.length && !error && (
            <p className="inbox-note">Nothing is waiting for you.</p>
          )}
          {sections.map((section) => (
            <section key={section.kind} aria-label={section.title}>
              <h3>{section.title}</h3>
              {section.items.map((item) => (
                <button
                  key={`${item.repo}#${item.number}`}
                  className="inbox-item"
                  onClick={() => {
                    markRead([item]);
                    setOpen(false);
                    onOpen(item);
                  }}
                >
                  {item.pull ? (
                    <GitPullRequest size={14} className="state-icon open" aria-hidden="true" />
                  ) : (
                    <CircleDot size={14} className="state-icon open" aria-hidden="true" />
                  )}
                  <span className="inbox-text">
                    <span className="inbox-title">{item.title}</span>
                    <small>
                      {item.repo}#{item.number}
                      {item.author ? ` · ${item.author}` : ''}
                      {item.updated && (
                        <>
                          {' · '}
                          <DateText value={item.updated} />
                        </>
                      )}
                    </small>
                  </span>
                  {seen[`${item.repo}#${item.number}`] !== item.updated && (
                    <span className="inbox-new" aria-label="Unread" />
                  )}
                </button>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
