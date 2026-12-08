/** "just now", "5 minutes ago", "12 hours ago", "3 days ago", "2 months ago", "1 year ago". */
export function timeAgo(date: string | number | Date, now = Date.now()): string {
  const seconds = Math.max(0, (now - new Date(date).getTime()) / 1000);
  const units: [number, string][] = [
    [60 * 60 * 24 * 365, 'year'],
    [60 * 60 * 24 * 30, 'month'],
    [60 * 60 * 24, 'day'],
    [60 * 60, 'hour'],
    [60, 'minute'],
  ];
  for (const [size, unit] of units) {
    const count = Math.floor(seconds / size);
    if (count >= 1) return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
  }
  return 'just now';
}

// Building a formatter takes far longer than using one, and lists show many dates.
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatDate(date: Date, format?: Intl.DateTimeFormatOptions) {
  const key = JSON.stringify(format ?? null);
  let formatter = formatters.get(key);
  if (!formatter) formatters.set(key, (formatter = new Intl.DateTimeFormat(undefined, format)));
  return Number.isNaN(date.getTime()) ? String(date) : formatter.format(date);
}

/** "5 min ago" or "3 hours ago" within the last day, then a date. */
export function shortDate(
  date: string | number | Date,
  format?: Intl.DateTimeFormatOptions,
  now = Date.now(),
): string {
  const minutes = Math.floor((now - new Date(date).getTime()) / 60_000);
  // A clock slightly ahead still counts as now; a date further ahead is shown as it is.
  if (minutes >= 24 * 60 || minutes < -5 || Number.isNaN(minutes))
    return formatDate(new Date(date), format);
  if (minutes < 1) return 'just now';
  return minutes < 60 ? `${minutes} min ago` : timeAgo(date, now);
}
