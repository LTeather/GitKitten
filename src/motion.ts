/** Durations and easing of scripted animations; they match the tokens in _motion.scss. */
export const MOTION_FAST = 120;
export const MOTION_BASE = 160;
export const MOTION_SLOW = 280;
const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/** Whether Settings or the system asked for less motion. */
export const reducedMotion = () => document.documentElement.dataset.motion === 'reduced';

/**
 * Animate an element, or return null under reduced motion, which CSS cannot apply here.
 * A `delay` holds the first keyframe until it starts.
 */
export function play(node: Element, keyframes: Keyframe[], duration = MOTION_BASE, delay = 0) {
  if (reducedMotion()) return null;
  return node.animate(keyframes, {
    duration,
    delay,
    easing: EASE_OUT,
    fill: delay ? 'backwards' : 'none',
  });
}
