import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readPointers } from './publish-store.mjs';

export const GONE_REASON = "the author's repo or commit is gone";

/**
 * Asks GitHub whether a commit still resolves in its repo.
 * Returns 'alive' (200), 'gone' (404 or 422: the repo is missing or private, or the commit is not in it) or 'error' (anything else, including a network failure and a rate limit).
 */
export async function commitState(repo, commit, { fetchFn = fetch, token = '' } = {}) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetchFn(`https://api.github.com/repos/${repo}/commits/${commit}`, { headers });
  } catch {
    return 'error';
  }
  if (response.status === 200) return 'alive';
  if (response.status === 404 || response.status === 422) return 'gone';
  return 'error';
}

const isWholeWidget = (entry, id) => entry.id === id && entry.version === undefined;

/**
 * Checks every pointer once. A vanished commit adds `{ id, reason }` to the withdraw list unless the whole widget is already on it,
 * and removes the id from the stable list, which may not name a withdrawn widget.
 * Returns { withdraw, stable, gone, errors }: the new lists, the ids newly withdrawn, and the ids whose request failed for another reason (those change nothing).
 */
export async function checkAlive({ pointers, withdraw, stable, state = commitState }) {
  const gone = [];
  const errors = [];
  const nextWithdraw = [...withdraw];
  const nextStable = { ...stable };
  for (const [id, pointer] of Object.entries(pointers)) {
    if (nextWithdraw.some((entry) => isWholeWidget(entry, id))) continue;
    const result = await state(pointer.repo, pointer.commit);
    if (result === 'error') errors.push(id);
    else if (result === 'gone') {
      gone.push(id);
      nextWithdraw.push({ id, reason: GONE_REASON });
      delete nextStable[id];
    }
  }
  return { withdraw: nextWithdraw, stable: nextStable, gone, errors };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({ options: { main: { type: 'string' }, out: { type: 'string' } } });
  if (!values.main || !values.out) {
    console.error('Usage: node scripts/check-alive.mjs --main <main checkout> --out <result.json>');
    process.exit(2);
  }
  const main = resolve(values.main);
  const read = (name, fallback) => (existsSync(join(main, name)) ? JSON.parse(readFileSync(join(main, name), 'utf8')) : fallback);
  const token = process.env.GITHUB_TOKEN ?? '';
  const result = await checkAlive({
    pointers: readPointers(main),
    withdraw: read('withdraw.json', []),
    stable: read('stable.json', {}),
    state: (repo, commit) => commitState(repo, commit, { token }),
  });
  if (result.gone.length > 0) {
    writeFileSync(join(main, 'withdraw.json'), `${JSON.stringify(result.withdraw, null, 2)}\n`);
    writeFileSync(join(main, 'stable.json'), `${JSON.stringify(result.stable, null, 2)}\n`);
  }
  writeFileSync(resolve(values.out), `${JSON.stringify({ gone: result.gone, errors: result.errors })}\n`);
  console.log(`gone: ${result.gone.length}, request failed: ${result.errors.length}`);
  process.exit(result.errors.length > 0 ? 1 : 0);
}
