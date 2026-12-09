import { parseDiff } from './diff';

/** A suggested change for review comments, starting from the line as it is now. */
export const suggestionBlock = (line: string) => `\`\`\`suggestion\n${line}\n\`\`\``;

/** Add a suggestion to a comment being written, after what is already there. */
export function withSuggestion(body: string, line: string): string {
  const block = suggestionBlock(line);
  const text = body.trimEnd();
  return text ? `${text}\n\n${block}` : block;
}

/** The new version's lines a pull request patch shows, by line number. */
export function newLines(patch: string): Map<number, string> {
  const lines = new Map<number, string>();
  for (const line of parseDiff(patch))
    if ((line.kind === 'add' || line.kind === 'context') && line.newLine)
      lines.set(line.newLine, line.text.slice(1));
  return lines;
}

/** How many unchanged lines either side make sure a suggestion lands where it was made. */
const CONTEXT = 3;

/**
 * A Git patch putting `replacement` in place of line `at` of `file`, with the lines
 * around it from the pull request as context. `git apply` refuses it unless the
 * working file still has those lines, so it never changes content it did not see.
 * Null when the patch does not show enough of the file to be sure.
 */
export function suggestionPatch(
  file: string,
  shown: Map<number, string>,
  at: number,
  replacement: string[],
): string | null {
  const original = shown.get(at);
  if (original === undefined || /[\t\n"\\]/.test(file) || file.startsWith('/')) return null;
  let start = at;
  while (start > 1 && at - start < CONTEXT && shown.has(start - 1)) start--;
  let end = at;
  while (end - at < CONTEXT && shown.has(end + 1)) end++;
  // Without any unchanged line around it, the place cannot be checked.
  if (start === at && end === at) return null;
  const before = Array.from({ length: at - start }, (_, i) => ` ${shown.get(start + i)}`);
  const after = Array.from({ length: end - at }, (_, i) => ` ${shown.get(at + 1 + i)}`);
  const lines = [...before, `-${original}`, ...replacement.map((line) => `+${line}`), ...after];
  const oldCount = end - start + 1;
  const newCount = oldCount - 1 + replacement.length;
  return [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@ -${start},${oldCount} +${start},${newCount} @@`,
    ...lines,
    '',
  ].join('\n');
}
