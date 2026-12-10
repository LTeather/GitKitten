import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { coAuthorAt, completeCoAuthor, matchingPeople, type CoAuthor } from '../coauthors';
import { noreplyEmail } from '../github';
import type { Issue } from '../issues';
import { complete, matching, tokenAt, type Suggestion, type Token } from '../suggest';
import { UserAvatar } from './UserAvatar';

type Load = (kind: '#' | '@') => Promise<Suggestion[]>;
const SuggestionsContext = createContext<Load | null>(null);
/** How long issues and people are kept before they are asked for again. */
const FRESH = 5 * 60_000;

/** Lets every message field suggest the open repository's issues and people. */
export function Suggestions({
  path,
  account,
  children,
}: {
  path: string;
  account: string | null;
  children: ReactNode;
}) {
  const load = useMemo<Load | null>(() => {
    if (!path || !account) return null;
    const cache = new Map<'#' | '@', { at: number; items: Promise<Suggestion[]> }>();
    return (kind) => {
      const hit = cache.get(kind);
      if (hit && Date.now() - hit.at < FRESH) return hit.items;
      const items = (async () => {
        const remote = await api.githubRemote(path);
        if (!remote) return [];
        if (kind === '@') {
          const people = await api.github<{ login: string; id?: number; avatar_url?: string }[]>(
            'assignees',
            1,
            remote.owner,
            remote.repo,
          );
          const host = remote.webUrl ? new URL(remote.webUrl).host : 'github.com';
          return people.map((person) => {
            const email = person.login === account ? null : noreplyEmail(person, host);
            return {
              value: person.login,
              label: '',
              author: email ? { name: person.login, email, avatar: person.avatar_url } : undefined,
            };
          });
        }
        // Open issues and pull requests, those updated last first.
        const issues = await api.github<Issue[]>('issues', 1, remote.owner, remote.repo);
        return issues.map((issue) => ({ value: String(issue.number), label: issue.title }));
      })();
      cache.set(kind, { at: Date.now(), items });
      items.catch(() => cache.delete(kind));
      return items;
    };
  }, [path, account]);
  return <SuggestionsContext value={load}>{children}</SuggestionsContext>;
}

const nobody: CoAuthor[] = [];

/** The repository's other people on GitHub, once wanted. Empty when they cannot be read. */
export function useGitHubPeople(wanted: boolean): CoAuthor[] {
  const load = useContext(SuggestionsContext);
  const [people, setPeople] = useState(nobody);
  useEffect(() => {
    setPeople(nobody);
    if (!wanted || !load) return;
    let current = true;
    void load('@')
      .then((found) => current && setPeople(found.flatMap(({ author }) => author ?? [])))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [wanted, load]);
  return people;
}

/** Where a list of suggestions goes: under its field, or above it near the window's end. */
export function besideField(field: Element): CSSProperties {
  const rect = field.getBoundingClientRect();
  const down = innerHeight - rect.bottom > 230 || rect.top < 230;
  const width = Math.min(Math.max(rect.width, 240), innerWidth - 16);
  return {
    position: 'fixed',
    width,
    // The room up to the window's edge, which _app.scss keeps the list within.
    '--room': `${Math.max(80, (down ? innerHeight - rect.bottom : rect.top) - 12)}px`,
    left: Math.max(8, Math.min(rect.left, innerWidth - width - 8)),
    ...(down ? { top: rect.bottom + 4 } : { bottom: innerHeight - rect.top + 4 }),
  } as unknown as CSSProperties;
}

type Field = HTMLTextAreaElement | HTMLInputElement;
interface Props extends Pick<
  TextareaHTMLAttributes<Field>,
  | 'aria-label'
  | 'aria-describedby'
  | 'autoFocus'
  | 'disabled'
  | 'onFocus'
  | 'onKeyDown'
  | 'placeholder'
  | 'required'
  | 'rows'
> {
  as?: 'textarea' | 'input';
  value: string;
  onValue: (value: string) => void;
  /** Makes this a list of co-authors, suggesting these people when clicked or typed in. */
  people?: CoAuthor[];
}

/** A text field that suggests issues after `#` and people after `@`. */
export function SuggestField({ as = 'textarea', value, onValue, people, ...props }: Props) {
  // Both elements take these properties; only `rows` is the textarea's own.
  const Tag = as as 'textarea';
  const load = useContext(SuggestionsContext);
  const id = useId();
  const field = useRef<Field>(null);
  const [token, setToken] = useState<Token | null>(null);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  // A list closed with Escape stays closed for that word.
  const dismissed = useRef<number | null>(null);
  const caret = useRef<number | null>(null);
  const kind = token?.kind;
  useEffect(() => {
    if (!kind || kind === 'author' || !load) return;
    let current = true;
    setItems([]);
    // Suggestions are a convenience: without them, typing works as usual.
    void load(kind)
      .then((found) => current && setItems(found))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [kind, load]);
  const shown = useMemo<Suggestion[]>(() => {
    if (!token) return [];
    if (token.kind !== 'author') return matching(items, token.query);
    return matchingPeople(people ?? nobody, token.query).map((author) => ({
      value: author.name,
      label: author.email,
      author,
    }));
  }, [items, people, token]);
  const open = shown.length > 0;
  useEffect(() => setActive(0), [token?.query, token?.start, items]);

  function track() {
    const node = field.current;
    const read = people ? coAuthorAt : load && tokenAt;
    const next =
      read && node && node.selectionStart === node.selectionEnd
        ? read(node.value, node.selectionStart ?? 0)
        : null;
    if (!next) dismissed.current = null;
    setToken(next && next.start !== dismissed.current ? next : null);
  }
  /** Open the list of people again, even after Escape. */
  function browse() {
    dismissed.current = null;
    track();
  }
  function choose(item: Suggestion) {
    const node = field.current;
    if (!node || !token) return;
    const next =
      token.kind === 'author'
        ? completeCoAuthor(node.value, token, item.author!)
        : complete(node.value, token, node.selectionStart ?? node.value.length, item);
    caret.current = next.caret;
    setToken(null);
    onValue(next.text);
  }
  useLayoutEffect(() => {
    if (caret.current === null) return;
    field.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);

  useLayoutEffect(() => {
    if (!open || !field.current) return;
    setPosition(besideField(field.current));
    // Typing can move the field, such as when a message appears under it.
  }, [open, value]);
  useEffect(() => {
    if (!open) return;
    const close = () => setToken(null);
    const scroll = (event: Event) => event.target !== field.current && close();
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <Tag
        {...props}
        ref={field as RefObject<HTMLTextAreaElement | null>}
        value={value}
        aria-autocomplete="list"
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onChange={(event) => {
          onValue(event.currentTarget.value);
          track();
        }}
        onClick={people && browse}
        onSelect={() => token && track()}
        onBlur={() => setToken(null)}
        onKeyDown={(event) => {
          const plain =
            !event.ctrlKey && !event.metaKey && !event.altKey && !event.nativeEvent.isComposing;
          if (open && plain) {
            const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            if (step) setActive((active + step + shown.length) % shown.length);
            else if (
              !event.shiftKey &&
              (event.key === 'Enter' ||
                // Tab leaves a list of co-authors unless a name is being typed.
                (event.key === 'Tab' && (kind !== 'author' || token?.query)))
            )
              choose(shown[active] ?? shown[0]);
            else if (event.key === 'Escape') {
              dismissed.current = token!.start;
              setToken(null);
            } else return;
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (people && plain && event.key === 'ArrowDown') {
            event.preventDefault();
            browse();
            return;
          }
          props.onKeyDown?.(event);
        }}
      />
      {open &&
        createPortal(
          <ul
            id={id}
            className="suggestions choice-menu"
            role="listbox"
            aria-label={kind === '#' ? 'Issues and pull requests' : 'People'}
            style={position ?? { visibility: 'hidden' }}
          >
            {shown.map((item, index) => (
              <li
                key={`${item.value} ${item.label}`}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                // Keeps the field focused, so the caret stays where it is.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => choose(item)}
              >
                {kind === 'author' && <UserAvatar login={item.value} url={item.author?.avatar} />}
                <strong>
                  {kind !== 'author' && kind}
                  {item.value}
                </strong>
                {item.label && <span>{item.label}</span>}
              </li>
            ))}
          </ul>,
          field.current?.closest('dialog') ?? document.body,
        )}
    </>
  );
}
