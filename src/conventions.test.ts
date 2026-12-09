import { describe, expect, it } from 'vitest';
import { conventions, hasType, suggestedScope, withType } from './conventions';
import type { Commit } from './types';

const commit = (subject: string, parents = ['a'.repeat(40)]): Commit => ({
  oid: subject,
  parents,
  author: 'Cat',
  email: 'cat@example.com',
  date: '2026-01-01T00:00:00Z',
  subject,
});

describe('commit conventions', () => {
  it('reads types and scopes when most commits follow them', () => {
    const found = conventions([
      commit('feat(sandbox): add issues'),
      commit('fix(sandbox): keep pulls'),
      commit('fix: crash on start'),
      commit('fix: slow start'),
      commit('docs: explain builds'),
      commit('feat(graph)!: new lanes'),
      commit('Merge branch main', ['a'.repeat(40), 'b'.repeat(40)]),
      commit('fix typo'),
    ]);
    expect(found?.types.slice(0, 3)).toEqual(['fix', 'feat', 'docs']);
    expect(found?.types).toContain('chore');
    expect(found?.scopes).toEqual(['sandbox', 'graph']);
  });
  it('stays quiet for histories that do not use them', () => {
    expect(conventions([commit('Add login'), commit('fix: x'), commit('Tidy up')])).toBeNull();
    expect(conventions([commit('fix: a'), commit('fix: b')])).toBeNull();
  });
  it('puts a type in front of the summary, replacing one there', () => {
    expect(withType('add issues', 'feat', null)).toBe('feat: add issues');
    expect(withType('fix(ui): add issues', 'feat', 'sandbox')).toBe('feat(sandbox): add issues');
    expect(hasType('feat(ui)!: x')).toBe(true);
    expect(hasType('Fix: x')).toBe(false);
  });
  it('suggests a scope only when every chosen file sits in it', () => {
    const scopes = ['graph', 'sandbox'];
    expect(suggestedScope(scopes, ['src/sandbox/repo.ts', 'src/sandbox/github.ts'])).toBe(
      'sandbox',
    );
    expect(suggestedScope(scopes, ['src/sandbox/repo.ts', 'src/App.tsx'])).toBeNull();
    expect(suggestedScope(scopes, ['src/graph.ts'])).toBe('graph');
    expect(suggestedScope(scopes, [])).toBeNull();
  });
});
