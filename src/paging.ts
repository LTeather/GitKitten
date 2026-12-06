/** Items GitHub returns per page for comments, reviews and pull request files. */
export const PAGE_SIZE = 100;
const MAX_PAGES = 10;

export interface Pages<T> {
  items: T[];
  /** False when there are more items than were loaded. */
  complete: boolean;
}

/**
 * Read pages until the last one, up to a thousand items. A failure after the
 * first page keeps what was loaded.
 */
export async function loadPages<T>(read: (page: number) => Promise<T[]>): Promise<Pages<T>> {
  const items = [...(await read(1))];
  let full = items.length >= PAGE_SIZE;
  for (let page = 2; full && page <= MAX_PAGES; page++) {
    let batch: T[];
    try {
      batch = await read(page);
    } catch {
      break;
    }
    items.push(...batch);
    full = batch.length >= PAGE_SIZE;
  }
  return { items, complete: !full };
}
