import { describe, expect, it } from 'vitest';
import { checkPointer, MESSAGES, NEEDS_PERSON } from '../scripts/lib/pointer.mjs';

const COMMIT = 'a'.repeat(40);
const good = { repo: 'alice/clock', commit: COMMIT };
const path = 'widgets/clock.json';

const run = (over = {}) => {
  const text = over.text === undefined ? JSON.stringify(good) : over.text;
  return checkPointer({
    path,
    text,
    author: 'alice',
    changedFiles: [{ filename: path, status: 'added' }],
    ...over,
  });
};
const codes = (result) => result.failures.map((failure) => failure.code);

describe('pointer check', () => {
  it('passes a pointer of the author with only that file changed', () => {
    const result = run();
    expect(result).toEqual({ ok: true, failures: [], needsPerson: [], onlyOwnPointer: true });
  });

  it('accepts a folder and compares the owner ignoring letter case', () => {
    const result = run({ text: JSON.stringify({ ...good, repo: 'Alice/clock', folder: 'packages/clock' }) });
    expect(result.ok).toBe(true);
  });

  it('fails a file that is not widgets/<id>.json with the path message', () => {
    for (const bad of ['widgets/sub/clock.json', 'other/clock.json', 'widgets/clock.txt', '.github/workflows/x.yml']) {
      const result = run({ path: bad, changedFiles: [{ filename: bad, status: 'added' }] });
      expect(codes(result)).toEqual(['bad-path']);
      expect(result.failures[0].message).toBe(MESSAGES['bad-path']);
      expect(result.onlyOwnPointer).toBe(false);
    }
  });

  it('fails an id with characters outside lowercase letters, digits and hyphens', () => {
    for (const bad of ['Clock', 'my_clock', 'clock.v2', 'ساعة']) {
      expect(codes(run({ path: `widgets/${bad}.json` }))).toEqual(['bad-id']);
    }
  });

  it('fails an id longer than 40 letters and accepts exactly 40', () => {
    expect(codes(run({ path: `widgets/${'a'.repeat(41)}.json` }))).toEqual(['id-too-long']);
    expect(codes(run({ path: `widgets/${'a'.repeat(40)}.json` }))).toEqual([]);
  });

  it('fails text that is not JSON with the not-json message', () => {
    expect(codes(run({ text: '{ repo:' }))).toEqual(['not-json']);
  });

  it('fails JSON that is not one object', () => {
    for (const text of ['[]', 'null', '"x"', '3']) expect(codes(run({ text }))).toEqual(['not-object']);
  });

  it('fails a field other than repo, commit and folder', () => {
    expect(codes(run({ text: JSON.stringify({ ...good, branch: 'main' }) }))).toEqual(['unknown-field']);
  });

  it('fails a missing repo and a missing commit with their own messages', () => {
    expect(codes(run({ text: JSON.stringify({ commit: COMMIT }) }))).toEqual(['missing-repo']);
    expect(codes(run({ text: JSON.stringify({ repo: 'alice/clock' }) }))).toEqual(['missing-commit']);
  });

  it('fails a commit that is not exactly 40 hex letters', () => {
    for (const commit of ['main', 'v1.0.0', 'a'.repeat(39), 'a'.repeat(41), 'g'.repeat(40), 'A'.repeat(40), 5]) {
      expect(codes(run({ text: JSON.stringify({ ...good, commit }) }))).toEqual(['bad-commit']);
    }
  });

  it('fails a repo that is not owner/name', () => {
    for (const repo of ['clock', 'alice/clock/extra', 'https://github.com/alice/clock', 'alice/', '/clock', 'alice/cl ock', 7]) {
      expect(codes(run({ text: JSON.stringify({ ...good, repo }) }))).toEqual(['bad-repo']);
    }
  });

  it('fails a pointer whose repo belongs to another account with the owner message', () => {
    const result = run({ text: JSON.stringify({ ...good, repo: 'mallory/clock' }) });
    expect(codes(result)).toEqual(['wrong-owner']);
    expect(result.failures[0].message).toBe(MESSAGES['wrong-owner']);
  });

  it('allows an organisation repo when the author is a public member, ignoring case', () => {
    const text = JSON.stringify({ ...good, repo: 'Class-2026/clock' });
    expect(codes(run({ text }))).toEqual(['wrong-owner']);
    expect(codes(run({ text, publicOrgs: ['class-2026'] }))).toEqual([]);
  });

  it('fails a folder that is not a plain relative path', () => {
    for (const folder of ['../x', 'a/../b', '/abs', 'a\\b', '', './x', 'a//b', 'a/', 3]) {
      expect(codes(run({ text: JSON.stringify({ ...good, folder }) }))).toEqual(['bad-folder']);
    }
  });

  it('refuses an id equal to a built-in card id', () => {
    const result = run({ reservedIds: ['clock'] });
    expect(codes(result)).toEqual(['reserved-id']);
    expect(result.failures[0].message).toBe(MESSAGES['reserved-id']);
  });

  it('answers the id of the starter or an example with its own message, not the built-in cards one', () => {
    const result = run({ reservedIds: ['clock'], sampleIds: ['clock'] });
    expect(codes(result)).toEqual(['sample-id']);
    expect(result.failures[0].message).toBe('This is the id of the starter or of an example. Choose your own id in widget.json.');
  });

  it('reports several failures at once with one message each', () => {
    const result = run({ text: JSON.stringify({ repo: 'mallory/clock', commit: 'main', extra: 1 }) });
    expect(codes(result).sort()).toEqual(['bad-commit', 'unknown-field', 'wrong-owner']);
  });

  it('lets the first author change an existing pointer', () => {
    const result = run({ existing: { firstAuthor: 'Alice' }, changedFiles: [{ filename: path, status: 'modified' }] });
    expect(result.ok).toBe(true);
    expect(result.needsPerson).toEqual([]);
    expect(result.onlyOwnPointer).toBe(true);
  });

  it('sends a change by someone who did not first add the pointer to a person, not as an error', () => {
    const result = run({ existing: { firstAuthor: 'bob' }, changedFiles: [{ filename: path, status: 'modified' }] });
    expect(result.ok).toBe(true);
    expect(result.needsPerson).toEqual([{ code: 'not-first-author', message: NEEDS_PERSON['not-first-author'] }]);
    expect(result.onlyOwnPointer).toBe(false);
  });

  it('sends an existing pointer whose first author is unknown to a person', () => {
    const result = run({ existing: { firstAuthor: null } });
    expect(result.needsPerson.map((entry) => entry.code)).toEqual(['first-author-unknown']);
    expect(result.onlyOwnPointer).toBe(false);
  });

  it('sends a new pointer for an id the store once built to a person', () => {
    const result = run({ everPublished: true, changedFiles: [{ filename: path, status: 'added' }] });
    expect(result.ok).toBe(true);
    expect(result.needsPerson.map((entry) => entry.code)).toEqual(['previously-published']);
    expect(result.onlyOwnPointer).toBe(false);
  });

  it('sends a deleted pointer to a person and never marks it own', () => {
    const result = run({ text: null, changedFiles: [{ filename: path, status: 'removed' }] });
    expect(result.ok).toBe(true);
    expect(result.needsPerson.map((entry) => entry.code)).toEqual(['deleted-pointer']);
    expect(result.onlyOwnPointer).toBe(false);
  });

  it('is not onlyOwnPointer when the pull request changes a second file', () => {
    for (const other of ['widgets/other.json', '.github/workflows/pr-checks.yml', 'stable.json', 'withdraw.json', 'CODEOWNERS']) {
      const result = run({
        changedFiles: [
          { filename: path, status: 'added' },
          { filename: other, status: 'modified' },
        ],
      });
      expect(result.onlyOwnPointer).toBe(false);
    }
  });

  it('is not onlyOwnPointer when the changed file is another one or was renamed', () => {
    expect(run({ changedFiles: [{ filename: 'widgets/other.json', status: 'added' }] }).onlyOwnPointer).toBe(false);
    expect(run({ changedFiles: [{ filename: path, status: 'renamed' }] }).onlyOwnPointer).toBe(false);
    expect(run({ changedFiles: [] }).onlyOwnPointer).toBe(false);
  });

  it('is not onlyOwnPointer when the pointer fails a check', () => {
    expect(run({ text: JSON.stringify({ ...good, repo: 'mallory/clock' }) }).onlyOwnPointer).toBe(false);
  });
});
