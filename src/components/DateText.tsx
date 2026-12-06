import { useSyncExternalStore } from 'react';
import { shortDate } from '../time';

// One timer for every date on screen, so ages stay right while the app is idle.
let minute = 0;
let timer = 0;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  if (!listeners.size)
    timer = window.setInterval(() => {
      minute++;
      listeners.forEach((notify) => notify());
    }, 60_000);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.clearInterval(timer);
  };
}

/** "3 hours ago" within the last day, then a date. The tooltip has the exact time. */
export function DateText({
  value,
  format,
}: {
  value: string;
  /** How dates older than a day look. */
  format?: Intl.DateTimeFormatOptions;
}) {
  useSyncExternalStore(subscribe, () => minute);
  return (
    <time dateTime={value} data-tooltip={new Date(value).toLocaleString()}>
      {shortDate(value, format)}
    </time>
  );
}
