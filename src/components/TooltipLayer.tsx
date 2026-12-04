import { useEffect, useRef, useState } from 'react';

const SHOW_DELAY = 450;
const GAP = 7;
const MARGIN = 8;

interface Tip {
  text: string;
  left: number;
  top: number;
  below: boolean;
}

/**
 * Replaces native `title` tooltips with styled ones. While an element is hovered or
 * keyboard-focused its `title` is moved aside so the browser tooltip stays hidden,
 * then restored on leave so markup, tests and accessible names are unchanged.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [anchor, setAnchor] = useState<{ rect: DOMRect; text: string } | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active: HTMLElement | null = null;
    let addedLabel = false;
    let timer = 0;

    const release = () => {
      window.clearTimeout(timer);
      if (active) {
        const text = active.dataset.tooltip;
        if (text !== undefined && !active.hasAttribute('title')) active.setAttribute('title', text);
        delete active.dataset.tooltip;
        if (addedLabel) active.removeAttribute('aria-label');
        active.removeAttribute('aria-describedby');
      }
      active = null;
      addedLabel = false;
      setAnchor(null);
    };

    const capture = (element: HTMLElement, delay: number) => {
      if (element === active) return;
      release();
      const text = element.getAttribute('title')?.trim();
      if (!text) return;
      active = element;
      element.dataset.tooltip = text;
      element.removeAttribute('title');
      // Icon-only controls rely on title for their accessible name.
      if (!element.hasAttribute('aria-label') && !element.textContent?.trim()) {
        element.setAttribute('aria-label', text);
        addedLabel = true;
      }
      timer = window.setTimeout(() => {
        if (active !== element || !element.isConnected) return;
        element.setAttribute('aria-describedby', 'app-tooltip');
        setAnchor({ rect: element.getBoundingClientRect(), text });
      }, delay);
    };

    const titled = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<HTMLElement>('[title]') : null;

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const element = titled(event.target);
      if (element) capture(element, SHOW_DELAY);
      else if (active && !(event.target instanceof Node && active.contains(event.target)))
        release();
    };
    const onFocusIn = (event: FocusEvent) => {
      const element = titled(event.target);
      if (element && element.matches(':focus-visible')) capture(element, 0);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (active && event.target === active) release();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && active) setAnchor(null);
    };

    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('pointerdown', release, true);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('scroll', release, true);
    window.addEventListener('blur', release);
    return () => {
      release();
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerdown', release, true);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', release, true);
      window.removeEventListener('blur', release);
    };
  }, []);

  // Measure the rendered tooltip, then place it above the anchor (below if there is no room),
  // clamped to the viewport.
  useEffect(() => {
    if (!anchor) {
      setTip(null);
      return;
    }
    setTip({ text: anchor.text, left: -9999, top: -9999, below: false });
  }, [anchor]);

  useEffect(() => {
    const node = tipRef.current;
    if (!anchor || !tip || tip.left !== -9999 || !node) return;
    const { width, height } = node.getBoundingClientRect();
    const { rect } = anchor;
    const below = rect.top - height - GAP < MARGIN;
    const top = below ? rect.bottom + GAP : rect.top - height - GAP;
    const centre = rect.left + rect.width / 2 - width / 2;
    const left = Math.min(Math.max(centre, MARGIN), window.innerWidth - width - MARGIN);
    setTip({ text: anchor.text, left, top, below });
  }, [anchor, tip]);

  if (!tip) return null;
  const placed = tip.left !== -9999;
  return (
    <div
      ref={tipRef}
      id="app-tooltip"
      role="tooltip"
      className={`app-tooltip${placed ? ' visible' : ''}${tip.below ? ' below' : ''}`}
      style={{ left: tip.left, top: tip.top }}
    >
      {tip.text}
    </div>
  );
}
