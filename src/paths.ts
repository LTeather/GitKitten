export function repositoryName(path: string): string {
  return (
    path
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() || path
  );
}

/**
 * A path as shown to people. Names that are not valid UTF-8 (possible
 * on Linux) reach the frontend with each odd byte as one reserved character, so
 * they can be sent back unchanged; see src-tauri/src/paths.rs. Show those as
 * `\xE9`, and keep the original string for requests and comparisons. Repository
 * folders on Windows start with its internal `\\?\` prefix, which is left out too.
 */
export function displayPath(path: string): string {
  return path
    .replace(/\\\\\?\\(UNC\\)?/g, (_, network) => (network ? '\\\\' : ''))
    .replace(
      /[\u{10FE80}-\u{10FEFF}]/gu,
      (char) => `\\x${(char.codePointAt(0)! - 0x10fe00).toString(16).toUpperCase()}`,
    );
}
