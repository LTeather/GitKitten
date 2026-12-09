import { createContext, useContext } from 'react';
import type { Appearance } from './types';

/** Text sizes offered for diffs, in pixels. */
export const codeSizes = [
  [10, 'Small'],
  [11, 'Default'],
  [13, 'Large'],
  [15, 'Larger'],
] as const;
export const DEFAULT_CODE_SIZE = 11;
/**
 * Wrapped lines have no fixed height, so they cannot be virtualized. Longer diffs
 * keep one row per line and scroll sideways instead.
 */
export const WRAP_LIMIT = 2000;

export const codeDisplay = (
  { codeSize, wrapLines, splitDiff }: Pick<Appearance, 'codeSize' | 'wrapLines' | 'splitDiff'>,
  /** Saves the side-by-side choice; without it, the choice lasts while the diff is open. */
  onSplit?: (split: boolean) => Promise<void>,
) => {
  const size = codeSize ?? DEFAULT_CODE_SIZE;
  return { size, rowHeight: size + 9, wrap: !!wrapLines, split: !!splitDiff, onSplit };
};
export type CodeDisplay = ReturnType<typeof codeDisplay>;

export const CodeDisplayContext = createContext<CodeDisplay>(codeDisplay({}));
export const useCodeDisplay = () => useContext(CodeDisplayContext);
