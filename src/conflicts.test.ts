import { describe, expect, it } from 'vitest';
import { applyChoices, conflictCount, hasMarkers, parseConflicts } from './conflicts';

const file = [
  'one\n',
  '<<<<<<< HEAD\n',
  'main\n',
  '=======\n',
  'feature\n',
  '>>>>>>> feature\n',
  'middle\n',
  '<<<<<<< HEAD\n',
  '=======\n',
  'added\n',
  '>>>>>>> feature\n',
  'end',
].join('');

describe('conflict markers', () => {
  it('parses blocks, labels and surrounding text', () => {
    const segments = parseConflicts(file)!;
    expect(conflictCount(segments)).toBe(2);
    expect(segments[0]).toEqual({ kind: 'text', text: 'one\n' });
    expect(segments[1]).toMatchObject({
      kind: 'conflict',
      ours: 'main\n',
      theirs: 'feature\n',
      base: null,
      oursLabel: 'HEAD',
      theirsLabel: 'feature',
    });
    expect(segments[3]).toMatchObject({ ours: '', theirs: 'added\n' });
    expect(segments.at(-1)).toEqual({ kind: 'text', text: 'end' });
  });

  it('applies choices and keeps unresolved blocks verbatim', () => {
    const segments = parseConflicts(file)!;
    expect(applyChoices(segments, ['theirs', 'both'])).toBe('one\nfeature\nmiddle\nadded\nend');
    expect(applyChoices(segments, ['both', 'ours'])).toBe('one\nmain\nfeature\nmiddle\nend');
    const partial = applyChoices(segments, ['ours', undefined]);
    expect(partial).toBe('one\nmain\nmiddle\n<<<<<<< HEAD\n=======\nadded\n>>>>>>> feature\nend');
    expect(hasMarkers(partial)).toBe(true);
    expect(hasMarkers(applyChoices(segments, ['ours', 'ours']))).toBe(false);
    expect(applyChoices(segments, [undefined, undefined])).toBe(file);
  });

  it('keeps CRLF endings and reads diff3 base sections', () => {
    const crlf = '<<<<<<< ours\r\na\r\n||||||| base\r\nb\r\n=======\r\nc\r\n>>>>>>> theirs\r\n';
    const [block] = parseConflicts(crlf)!;
    expect(block).toMatchObject({
      ours: 'a\r\n',
      base: 'b\r\n',
      theirs: 'c\r\n',
      oursLabel: 'ours',
      theirsLabel: 'theirs',
    });
    expect(applyChoices([block], ['both'])).toBe('a\r\nc\r\n');
  });

  it('rejects unterminated, nested or stray markers', () => {
    expect(parseConflicts('<<<<<<< HEAD\na\n=======\nb\n')).toBeNull();
    expect(parseConflicts('<<<<<<< a\n<<<<<<< b\n=======\n>>>>>>> b\n>>>>>>> a\n')).toBeNull();
    expect(parseConflicts('text\n=======\n')).toBeNull();
    expect(parseConflicts('no conflicts\n')).toEqual([{ kind: 'text', text: 'no conflicts\n' }]);
    // Longer runs, such as Markdown rules, are not markers.
    expect(hasMarkers('========\n<<<<<<<<\n')).toBe(false);
  });
});
