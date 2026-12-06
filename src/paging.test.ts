import { expect, it, vi } from 'vitest';
import { loadPages } from './paging';

const pages = (total: number) =>
  vi.fn(async (page: number) =>
    Array.from({ length: Math.max(0, Math.min(100, total - (page - 1) * 100)) }, (_, i) => i),
  );

it('reads every page and stops at the last', async () => {
  const read = pages(250);
  expect(await loadPages(read)).toMatchObject({ items: { length: 250 }, complete: true });
  expect(read).toHaveBeenCalledTimes(3);
  expect(await loadPages(pages(100))).toMatchObject({ items: { length: 100 }, complete: true });
});

it('says when items are missing', async () => {
  expect(await loadPages(pages(5000))).toMatchObject({ items: { length: 1000 }, complete: false });
  const read = pages(250);
  const broken = async (page: number) => {
    if (page === 2) throw new Error('offline');
    return read(page);
  };
  expect(await loadPages(broken)).toMatchObject({ items: { length: 100 }, complete: false });
  await expect(loadPages(() => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
});
