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
import type { Issue } from '../issues';
import { complete, matching, tokenAt, type Suggestion, type Token } from '../suggest';

type Load = (kind: Token['kind']) => Promise<Suggestion[]>;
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
    const cache = new Map<Token['kind'], { at: number; items: Promise<Suggestion[]> }>();
    return (kind) => {
      const hit = cache.get(kind);
      if (hit && Date.now() - hit.at < FRESH) return hit.items;
      const items = (async () => {
        const remote = await api.githubRemote(path);
        if (!remote) return [];
        if (kind === '@') {
          const people = await api.github<{ login: string }[]>(
            'assignees',
            1,
            remote.owner,
            remote.repo,
          );
          return people.map(({ login }) => ({ value: login, label: '' }));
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

type Field = HTMLTextAreaElement | HTMLInputElement;
interface Props extends Pick<
  TextareaHTMLAttributes<Field>,
  | 'aria-label'
  | 'aria-describedby'
  | 'autoFocus'
  | 'disabled'
  | 'onKeyDown'
  | 'placeholder'
  | 'required'
  | 'rows'
> {
  as?: 'textarea' | 'input';
  value: string;
  onValue: (value: string) => void;
}

/** A text field that suggests issues after `#` and people after `@`. */
export function SuggestField({ as = 'textarea', value, onValue, ...props }: Props) {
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
    if (!kind || !load) return;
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
  const shown = useMemo(() => (token ? matching(items, token.query) : []), [items, token]);
  const open = shown.length > 0;
  useEffect(() => setActive(0), [token?.query, token?.start, items]);

  function track() {
    const node = field.current;
    const next =
      load && node && node.selectionStart === node.selectionEnd
        ? tokenAt(node.value, node.selectionStart ?? 0)
        : null;
    if (!next) dismissed.current = null;
    setToken(next && next.start !== dismissed.current ? next : null);
  }
  function choose(item: Suggestion) {
    const node = field.current;
    if (!node || !token) return;
    const next = complete(node.value, token, node.selectionStart ?? node.value.length, item);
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
    const rect = field.current.getBoundingClientRect();
    const down = innerHeight - rect.bottom > 230 || rect.top < 230;
    const width = Math.min(Math.max(rect.width, 240), innerWidth - 16);
    setPosition({
      position: 'fixed',
      width,
      left: Math.max(8, Math.min(rect.left, innerWidth - width - 8)),
      ...(down ? { top: rect.bottom + 4 } : { bottom: innerHeight - rect.top + 4 }),
    });
  }, [open]);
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
        onSelect={() => token && track()}
        onBlur={() => setToken(null)}
        onKeyDown={(event) => {
          const plain =
            !event.ctrlKey && !event.metaKey && !event.altKey && !event.nativeEvent.isComposing;
          if (open && plain) {
            const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            if (step) setActive((active + step + shown.length) % shown.length);
            else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey)
              choose(shown[active]);
            else if (event.key === 'Escape') {
              dismissed.current = token!.start;
              setToken(null);
            } else return;
            event.preventDefault();
            event.stopPropagation();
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
                key={item.value}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                // Keeps the field focused, so the caret stays where it is.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => choose(item)}
              >
                <strong>
                  {kind}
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
