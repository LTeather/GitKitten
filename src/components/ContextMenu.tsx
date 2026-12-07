import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react';

export type MenuItem =
  | {
      label: string;
      onSelect: () => void;
      /** A reason string disables the item and explains why. */
      disabled?: string | false;
      danger?: boolean;
    }
  | 'separator';

interface MenuState {
  x: number;
  y: number;
  label: string;
  items: MenuItem[];
  returnFocus: HTMLElement | null;
}

/** Open from a right-click (at the pointer) or a button/keyboard (under the element). */
export function useContextMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const open = useCallback((event: MouseEvent<HTMLElement>, label: string, items: MenuItem[]) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    const fromPointer = event.type === 'contextmenu' && (event.clientX || event.clientY);
    setMenu({
      x: fromPointer ? event.clientX : rect.left,
      y: fromPointer ? event.clientY : rect.bottom + 2,
      label,
      items,
      returnFocus: target,
    });
  }, []);
  const close = useCallback(() => setMenu(null), []);
  return { menu, open, close };
}

export function ContextMenu({ menu, onClose }: { menu: MenuState | null; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; up: boolean } | null>(null);

  // Keep the menu inside the window, flipping above or left of the pointer if needed.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPosition(null);
    const { width, height } = ref.current.getBoundingClientRect();
    const left = menu.x + width > innerWidth - 8 ? Math.max(8, menu.x - width) : menu.x;
    const up = menu.y + height > innerHeight - 8;
    const top = up ? Math.max(8, menu.y - height) : menu.y;
    setPosition({ left, top, up });
  }, [menu]);

  // Focus only once positioned: the menu is hidden while it is measured.
  useEffect(() => {
    if (position)
      ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [position]);

  useEffect(() => {
    if (!menu) return;
    const dismiss = (event: Event) => {
      if (!(event.target instanceof Node && ref.current?.contains(event.target))) onClose();
    };
    const resize = () => onClose();
    // Escape closes the menu even if focus never reached it.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || ref.current?.contains(event.target as Node)) return;
      onClose();
      menu.returnFocus?.focus();
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('scroll', dismiss, true);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', resize);
    window.addEventListener('blur', resize);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('scroll', dismiss, true);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', resize);
      window.removeEventListener('blur', resize);
    };
  }, [menu, onClose]);

  if (!menu) return null;
  const finish = (refocus: boolean) => {
    onClose();
    if (refocus) menu.returnFocus?.focus();
  };
  const move = (step: number | 'first' | 'last') => {
    const items = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      step === 'first'
        ? 0
        : step === 'last'
          ? items.length - 1
          : (current + step + items.length) % items.length;
    items[next].focus();
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label={menu.label}
      style={
        {
          left: position?.left ?? menu.x,
          top: position?.top ?? menu.y,
          visibility: position ? 'visible' : 'hidden',
          '--menu-shift': position?.up ? '4px' : '-4px',
        } as CSSProperties
      }
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        const keys: Record<string, () => void> = {
          ArrowDown: () => move(1),
          ArrowUp: () => move(-1),
          Home: () => move('first'),
          End: () => move('last'),
          Escape: () => finish(true),
          Tab: () => finish(false),
        };
        const action = keys[event.key];
        if (!action) return;
        if (event.key !== 'Tab') event.preventDefault();
        action();
      }}
    >
      {menu.items.map((item, index) =>
        item === 'separator' ? (
          <div className="context-separator" role="separator" key={`separator-${index}`} />
        ) : (
          <button
            key={item.label}
            role="menuitem"
            className={item.danger ? 'danger-text' : undefined}
            disabled={!!item.disabled}
            data-tooltip={item.disabled || undefined}
            onClick={() => {
              finish(true);
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        ),
      )}
    </div>
  );
}
