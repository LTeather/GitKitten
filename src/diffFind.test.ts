import { expect, it } from 'vitest';
import { changeBlocks, FIND_LIMIT, findText, step } from './diffFind';

it('finds text literally, ignoring case, several times on a line', () => {
  expect(findText(['Cat cat', '', 'concat(a.b)'], 'cat')).toEqual([
    { line: 0, range: [0, 3] },
    { line: 0, range: [4, 7] },
    { line: 2, range: [3, 6] },
  ]);
  expect(findText(['axb', 'a.b', '(['], 'a.b')).toEqual([{ line: 1, range: [0, 3] }]);
  expect(findText(['(['], '([')).toHaveLength(1);
  expect(findText(['anything'], '')).toEqual([]);
  expect(findText(['a'.repeat(FIND_LIMIT * 2)], 'a')).toHaveLength(FIND_LIMIT);
});

it('steps round both ends and groups neighbouring changes', () => {
  expect([step(null, 1, 3), step(null, -1, 3), step(2, 1, 3), step(0, -1, 3)]).toEqual([
    0, 2, 0, 2,
  ]);
  expect(changeBlocks([false, true, true, false, true])).toEqual([
    [1, 3],
    [4, 5],
  ]);
});
