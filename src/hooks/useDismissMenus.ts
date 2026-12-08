import { useEffect } from 'react';

/** Native details menus share the same dismissal rules; expandable sections do not. */
export function useDismissMenus() {
  useEffect(() => {
    const openMenus = () =>
      // Settings sections are details too, and may hold menus; they are not menus.
      Array.from(
        document.querySelectorAll<HTMLDetailsElement>('details[open]:not(.settings-collapsible)'),
      ).filter((menu) => menu.querySelector('.menu-popover'));
    const outside = (event: PointerEvent) => {
      openMenus().forEach((menu) => {
        if (!menu.contains(event.target as Node)) menu.open = false;
      });
    };
    const selected = (event: MouseEvent) => {
      const button =
        event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null;
      // Pinning rearranges the list, so it stays open to show where the row went. Checks
      // started again stay in view too.
      if (button && !button.disabled && !button.matches('.pin-toggle, .keeps-menu-open'))
        openMenus().forEach((menu) => {
          if (menu.contains(button)) menu.open = false;
        });
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // A right-click menu over a dropdown closes first, on its own.
      if (event.defaultPrevented || document.querySelector('.context-menu')) return;
      const menus = openMenus();
      menus.forEach((menu) => {
        menu.open = false;
      });
      menus[0]?.querySelector<HTMLElement>('summary')?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('click', selected);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('click', selected);
      document.removeEventListener('keydown', escape);
    };
  }, []);
}
