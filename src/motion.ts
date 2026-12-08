/** Durations and easing of scripted animations; they match the tokens in _motion.scss. */
export const MOTION_BASE = 160;
export const MOTION_SLOW = 280;
const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/** Animate an element, or return null under reduced motion, which CSS cannot apply here. */
export function play(node: HTMLElement, keyframes: Keyframe[], duration = MOTION_BASE) {
  if (document.documentElement.dataset.motion === 'reduced') return null;
  return node.animate(keyframes, { duration, easing: EASE_OUT });
}
