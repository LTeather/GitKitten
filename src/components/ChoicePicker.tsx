import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface Choice {
  value: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

/** Shared with Theme and Accent: one keyboard-operated, themed choice menu. */
export function ChoicePicker({
  label,
  value,
  choices,
  disabled = false,
  onChange,
  id,
  className = '',
}: {
  label: string;
  value: string;
  choices: Choice[];
  disabled?: boolean;
  onChange: (value: string) => void;
  id?: string;
  className?: string;
}) {
  const identity = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const prefix = useRef({ text: '', at: 0 });
  const selected = choices.find((choice) => choice.value === value);
  const close = (focus = false) => {
    setOpen(false);
    if (focus) trigger.current?.focus({ preventScroll: true });
  };
  function show() {
    if (disabled || !choices.length) return;
    document.dispatchEvent(new CustomEvent('gitkitten-choice-open', { detail: identity }));
    setPosition(null);
    setOpen(true);
  }
  useEffect(() => {
    const other = (event: Event) => {
      if ((event as CustomEvent).detail !== identity) setOpen(false);
    };
    document.addEventListener('gitkitten-choice-open', other);
    return () => document.removeEventListener('gitkitten-choice-open', other);
  }, [identity]);
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const width = Math.min(Math.max(180, rect.width), innerWidth - 16);
    const below = innerHeight - rect.bottom - 14;
    const above = rect.top - 14;
    // The whole list with its border, so a list that fits never gets a scroll bar
    // over its ticks; it opens downwards unless only upwards has room for it.
    const natural =
      menu.current.scrollHeight + menu.current.offsetHeight - menu.current.clientHeight;
    const wanted = Math.min(natural, 400);
    const down = below >= wanted || below >= above;
    const height = Math.max(80, Math.min(wanted, down ? below : above));
    setPosition({
      position: 'fixed',
      width,
      maxHeight: height,
      left: Math.max(8, Math.min(rect.left, innerWidth - width - 8)),
      top: down ? rect.bottom + 6 : Math.max(8, rect.top - height - 6),
      right: 'auto',
      '--menu-shift': down ? '-4px' : '4px',
    } as CSSProperties);
  }, [open, choices.length]);
  useEffect(() => {
    if (!open || !position) return;
    const item =
      menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]:not(:disabled)') ??
      menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    item?.focus({ preventScroll: true });
    item?.scrollIntoView({ block: 'nearest' });
  }, [open, position]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (
        !root.current?.contains(event.target as Node) &&
        !menu.current?.contains(event.target as Node)
      )
        close();
    };
    const scroll = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    const resize = () => close();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', resize);
    };
  }, [open]);
  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      close(true);
      return;
    }
    const items = [
      ...(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
    ];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && event.key !== ' ') {
      event.preventDefault();
      prefix.current = {
        text:
          (Date.now() - prefix.current.at < 700 ? prefix.current.text : '') +
          event.key.toLowerCase(),
        at: Date.now(),
      };
      items
        .find((item) => item.textContent?.trim().toLowerCase().startsWith(prefix.current.text))
        ?.focus();
    }
  }
  const popup = open && (
    <div
      className="appearance-menu choice-menu"
      id={`${identity}-menu`}
      role="menu"
      aria-label={label}
      ref={menu}
      style={position ?? { position: 'fixed', visibility: 'hidden' }}
      onKeyDown={keydown}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      {choices.map((choice) => (
        <button
          type="button"
          key={choice.value}
          role="menuitemradio"
          data-value={choice.value}
          aria-checked={value === choice.value}
          disabled={choice.disabled}
          onClick={(event) => {
            event.stopPropagation();
            close(true);
            onChange(choice.value);
          }}
        >
          {choice.icon}
          <span className="choice-label">{choice.label}</span>
          {value === choice.value && <Check size={16} aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
  return (
    <div className={`appearance-picker choice-picker ${className}`} ref={root}>
      <button
        type="button"
        id={id}
        ref={trigger}
        className="appearance-trigger"
        aria-label={`${label}: ${selected?.label ?? value}`}
        aria-haspopup="menu"
        aria-controls={open ? `${identity}-menu` : undefined}
        aria-expanded={open}
        disabled={disabled || !choices.length}
        onClick={(event) => {
          event.stopPropagation();
          if (open) close();
          else show();
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            show();
          }
        }}
      >
        {selected?.icon}
        <span className="choice-label">{selected?.label ?? value ?? 'Choose…'}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {popup && createPortal(popup, root.current?.closest('dialog') ?? document.body)}
    </div>
  );
}
