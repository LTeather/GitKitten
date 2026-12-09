import { reducedMotion } from './motion';

/** Where the pointer last pressed, and when: copying by keyboard has no place to show. */
let pressed: { x: number; y: number; at: number } | null = null;
if (typeof window !== 'undefined')
  window.addEventListener(
    'pointerdown',
    (event) => (pressed = { x: event.clientX, y: event.clientY, at: Date.now() }),
    true,
  );

/** A press this recent started the copy. */
const RECENT = 1500;

/**
 * Shows `message` floating up from where the pointer pressed, and returns whether it
 * could; without a recent press, as from the keyboard, the caller says so in another way.
 */
export function showCopied(message = 'Copied'): boolean {
  if (!pressed || Date.now() - pressed.at > RECENT) return false;
  const chip = document.createElement('div');
  chip.className = 'copied-chip';
  chip.setAttribute('role', 'status');
  chip.textContent = message;
  chip.style.left = `${pressed.x}px`;
  chip.style.top = `${pressed.y}px`;
  // An open dialog is drawn above everything else, so the chip goes inside it.
  const dialogs = document.querySelectorAll('dialog[open]:not(.closing)');
  (dialogs[dialogs.length - 1] ?? document.body).append(chip);
  // Eased step by step, so it stays readable for most of its time.
  const rise = reducedMotion()
    ? null
    : chip.animate(
        [
          { opacity: 0, translate: '-50% -60%', scale: '0.85', easing: 'ease-out' },
          { opacity: 1, translate: '-50% -150%', scale: '1', offset: 0.2 },
          { opacity: 1, translate: '-50% -165%', offset: 0.8, easing: 'ease-in' },
          { opacity: 0, translate: '-50% -210%' },
        ],
        1100,
      );
  if (rise) rise.onfinish = rise.oncancel = () => chip.remove();
  else setTimeout(() => chip.remove(), 1100);
  return true;
}
