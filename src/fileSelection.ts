/** Select an inclusive range in the current visible order; a hidden anchor starts a new range. */
export function fileRange(paths: string[], anchor: string | null, end: string): string[] {
  const last = paths.indexOf(end);
  if (last < 0) return [];
  const first = anchor === null ? last : paths.indexOf(anchor);
  return first < 0 ? [end] : paths.slice(Math.min(first, last), Math.max(first, last) + 1);
}
