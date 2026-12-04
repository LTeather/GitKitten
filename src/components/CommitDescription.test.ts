import { expect, it } from 'vitest';
import { reflow } from './CommitDescription';

it('joins hard-wrapped lines but keeps paragraphs, list items and indentation', () => {
  expect(
    reflow(
      [
        'Give the history a column whose labels take',
        "their lane's colour.",
        '',
        'Changes:',
        '- one item',
        '  continued detail',
        '- two',
        '',
        '    indented code',
      ].join('\n'),
    ),
  ).toBe(
    [
      "Give the history a column whose labels take their lane's colour.",
      '',
      'Changes:',
      '- one item',
      '  continued detail',
      '- two',
      '',
      '    indented code',
    ].join('\n'),
  );
});
