import { describe, expect, it } from 'vitest';
import { automerge } from '../scripts/automerge.mjs';
import { MARKER } from '../scripts/lib/comment.mjs';
import { decideMerge, noteFor } from '../scripts/lib/mergerule.mjs';

const HEAD = 'a'.repeat(40);
const good = { ok: 'true', onlyOwnPointer: 'true', draft: 'false', headSha: HEAD };

/** A fake GitHub: records every call; `mergeStatus` is what the merge call answers. */
function fakeGithub({ mergeStatus = 200, dispatchStatus = 204 } = {}) {
  const calls = [];
  const comment = { id: 7, user: { login: 'github-actions[bot]' }, body: `${MARKER}\n## Widget checks\n` };
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ method, url, body: init.body ? JSON.parse(init.body) : null });
    const reply = (status, json = {}) => ({ ok: status < 300, status, json: async () => json });
    if (url.includes('/comments?')) return reply(200, [comment]);
    if (method === 'PATCH') {
      comment.body = JSON.parse(init.body).body;
      return reply(200);
    }
    if (url.endsWith('/merge')) return reply(mergeStatus);
    if (url.endsWith('/dispatches')) return reply(dispatchStatus);
    return reply(404);
  };
  return { calls, comment, fetchImpl };
}

const run = (github, inputs = good) => automerge({ repo: 'fnx-tech/fnx-home-widgets', number: 5, token: 't', fetchImpl: github.fetchImpl, ...inputs });
const merged = (github) => github.calls.filter((call) => call.url.endsWith('/merge'));

describe('merge rule', () => {
  it('a pull request that changes its own pointer and one workflow file is not merged; a draft is not merged; a passing one-pointer pull request is', async () => {
    expect(decideMerge(good)).toEqual({ merge: true, reasons: [] });
    expect(decideMerge({ ...good, onlyOwnPointer: 'false' })).toEqual({ merge: false, reasons: ['not-own-pointer'] });
    expect(decideMerge({ ...good, draft: 'true' })).toEqual({ merge: false, reasons: ['draft'] });
    expect(decideMerge({ ...good, ok: 'false' }).reasons).toEqual(['checks-failed']);

    const own = fakeGithub();
    expect(await run(own)).toEqual({ merged: true, reasons: [] });
    expect(merged(own)).toHaveLength(1);

    const workflowToo = fakeGithub();
    await run(workflowToo, { ...good, onlyOwnPointer: 'false' });
    expect(merged(workflowToo)).toHaveLength(0);

    const draft = fakeGithub();
    await run(draft, { ...good, draft: 'true' });
    expect(merged(draft)).toHaveLength(0);
  });

  it('anything that is not exactly true never merges, so a judge that died early leaves outputs empty and nothing merges', () => {
    expect(decideMerge({}).merge).toBe(false);
    expect(decideMerge({ ...good, ok: '' }).merge).toBe(false);
    expect(decideMerge({ ...good, draft: '' }).merge).toBe(false);
    expect(decideMerge({ ...good, headSha: 'main' }).reasons).toEqual(['no-head']);
  });

  it('the merge names the judged head commit and then starts the store workflow', async () => {
    const github = fakeGithub();
    await run(github);
    expect(merged(github)[0].body).toEqual({ sha: HEAD, merge_method: 'squash' });
    const last = github.calls.filter((call) => call.url.includes('/actions/workflows/store.yml/dispatches'));
    expect(last).toHaveLength(1);
    expect(last[0].body).toEqual({ ref: 'main' });
    expect(github.comment.body).toContain('Merged by itself');
  });

  it('a push after the check (409) or a refused merge (405) writes why and starts nothing', async () => {
    for (const [status, code] of [
      [409, 'head-moved'],
      [405, 'not-mergeable'],
    ]) {
      const github = fakeGithub({ mergeStatus: status });
      expect(await run(github)).toEqual({ merged: false, reasons: [code] });
      expect(github.comment.body).toContain('Waits for a person');
      expect(github.calls.some((call) => call.url.endsWith('/dispatches'))).toBe(false);
    }
  });

  it('a not-merged pull request says each reason in both languages, in the one comment, once per run', async () => {
    const github = fakeGithub();
    await run(github, { ...good, onlyOwnPointer: 'false', draft: 'true' });
    await run(github, { ...good, onlyOwnPointer: 'false', draft: 'true' });
    expect(github.comment.body.startsWith(MARKER)).toBe(true);
    expect(github.comment.body.match(/Waits for a person/g)).toHaveLength(1);
    expect(github.comment.body).toContain('The pull request is a draft.');
    expect(github.comment.body).toContain('طلب الدمج مسودة.');
  });

  it('the note text is a fixed sentence per reason', () => {
    expect(noteFor({ reasons: ['draft'] })).toContain('The pull request is a draft.');
  });
});
