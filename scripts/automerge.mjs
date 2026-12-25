import { parseArgs } from 'node:util';
import { editComment, setSection } from './lib/commentedit.mjs';
import { decideMerge, noteFor } from './lib/mergerule.mjs';

const API = 'https://api.github.com';
const STORE_WORKFLOW = 'store.yml';

/**
 * Merges one pull request when the rule allows it, writes the outcome into the pull request's comment and starts the store workflow.
 * The merge names the judged head commit, so GitHub refuses it when anything was pushed after the checks.
 * Returns { merged, reasons }.
 */
export async function automerge({ repo, number, token, ok, onlyOwnPointer, draft, headSha, fetchImpl = fetch }) {
  const headers = {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'content-type': 'application/json',
  };
  const note = (text) => editComment({ repo, number, token, fetchImpl, change: (body) => setSection(body, 'merge', text) });

  const decision = decideMerge({ ok, onlyOwnPointer, draft, headSha });
  if (!decision.merge) {
    await note(noteFor({ reasons: decision.reasons }));
    return { merged: false, reasons: decision.reasons };
  }

  const res = await fetchImpl(`${API}/repos/${repo}/pulls/${number}/merge`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ sha: headSha, merge_method: 'squash' }),
  });
  if (res.status === 409 || res.status === 405) {
    const reasons = [res.status === 409 ? 'head-moved' : 'not-mergeable'];
    await note(noteFor({ reasons }));
    return { merged: false, reasons };
  }
  if (!res.ok) throw new Error(`Merging failed (${res.status}).`);

  await note(noteFor({ merged: true }));
  // A merge made with the workflow token starts no push workflow, so the store workflow is started by hand.
  const started = await fetchImpl(`${API}/repos/${repo}/actions/workflows/${STORE_WORKFLOW}/dispatches`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ref: 'main' }),
  });
  if (!started.ok) throw new Error(`Starting the store workflow failed (${started.status}).`);
  return { merged: true, reasons: [] };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({ options: { repo: { type: 'string' }, pr: { type: 'string' } } });
  if (!values.repo || !/^\d+$/.test(values.pr ?? '') || !process.env.GITHUB_TOKEN) {
    console.error('Usage: GITHUB_TOKEN=... OK=... ONLY_OWN_POINTER=... DRAFT=... HEAD_SHA=... node scripts/automerge.mjs --repo owner/name --pr <number>');
    process.exit(2);
  }
  const result = await automerge({
    repo: values.repo,
    number: values.pr,
    token: process.env.GITHUB_TOKEN,
    ok: process.env.OK,
    onlyOwnPointer: process.env.ONLY_OWN_POINTER,
    draft: process.env.DRAFT,
    headSha: process.env.HEAD_SHA,
  });
  console.log(result.merged ? 'Merged.' : `Not merged: ${result.reasons.join(', ')}.`);
}
