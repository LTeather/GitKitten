import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const SHOW_DELAY = 450;
const GAP = 7;
const MARGIN = 8;

interface Tip {
  text: string;
  left: number;
  top: number;
  below: boolean;
}

/** Render app tooltips from data attributes so native tooltips never have a source,
 * including titled ancestors of nested icons and controls that React re-renders. */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [anchor, setAnchor] = useState<{ rect: DOMRect; text: string; host: HTMLElement } | null>(
    null,
  );
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active: HTMLElement | null = null;
    let activeText = '';
    let previousDescription: string | null = null;
    let timer = 0;
    /** What the pointer is on, until a click, key or scroll dismisses its tooltip. */
    let hovered: Element | null = null;

    const release = () => {
      window.clearTimeout(timer);
      if (active) {
        if (previousDescription === null) active.removeAttribute('aria-describedby');
        else active.setAttribute('aria-describedby', previousDescription);
      }
      active = null;
      activeText = '';
      previousDescription = null;
      setAnchor(null);
    };

    const capture = (element: HTMLElement, delay: number) => {
      const text = readable(element) ? '' : element.dataset.tooltip?.trim();
      if (element === active && text === activeText) return;
      release();
      if (!text) return;
      active = element;
      activeText = text;
      previousDescription = element.getAttribute('aria-describedby');
      timer = window.setTimeout(() => {
        if (active !== element || !element.isConnected) return;
        element.setAttribute(
          'aria-describedby',
          [previousDescription, 'app-tooltip'].filter(Boolean).join(' '),
        );
        setAnchor({
          rect: element.getBoundingClientRect(),
          text,
          host: element.closest('dialog') ?? document.body,
        });
      }, delay);
    };

    const tooltipTarget = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<HTMLElement>('[data-tooltip]') : null;
    /** Text with `data-tooltip-clipped` needs its tooltip only while it is cut short. */
    const readable = (element: HTMLElement) =>
      element.dataset.tooltipClipped !== undefined && element.scrollWidth <= element.clientWidth;

    const dismiss = () => {
      hovered = null;
      release();
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      hovered = event.target instanceof Element ? event.target : null;
      const element = tooltipTarget(event.target);
      if (element) capture(element, SHOW_DELAY);
      else if (active && !(event.target instanceof Node && active.contains(event.target)))
        release();
    };
    const onFocusIn = (event: FocusEvent) => {
      const element = tooltipTarget(event.target);
      if (element && element.matches(':focus-visible')) capture(element, 0);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (active && event.target === active) release();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };

    const onPointerOut = (event: PointerEvent) => {
      hovered = null;
      if (active && !(event.relatedTarget instanceof Node && active.contains(event.relatedTarget)))
        release();
    };
    const observer = new MutationObserver(() => {
      // A control can gain its tooltip while the pointer is already on it, as
      // file icons do once their icon map has loaded.
      const target = hovered?.isConnected ? tooltipTarget(hovered) : null;
      if (target && target !== active) capture(target, SHOW_DELAY);
      else if (active) capture(active, 0);
    });
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-tooltip'],
    });

    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('pointerout', onPointerOut);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('scroll', dismiss, true);
    window.addEventListener('blur', dismiss);
    return () => {
      release();
      observer.disconnect();
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerout', onPointerOut);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('blur', dismiss);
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

  if (!tip || !anchor) return null;
  const placed = tip.left !== -9999;
  return createPortal(
    <div
      ref={tipRef}
      id="app-tooltip"
      role="tooltip"
      className={`app-tooltip${placed ? ' visible' : ''}${tip.below ? ' below' : ''}`}
      style={{ left: tip.left, top: tip.top }}
    >
      {tip.text}
    </div>,
    anchor.host,
  );
}
