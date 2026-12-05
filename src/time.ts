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
