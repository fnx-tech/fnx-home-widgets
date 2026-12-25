import { MAX_TRIED, parseTried } from './publish-store.mjs';

const API = 'https://api.github.com';

/**
 * Starts the store workflow on main again for the widgets still waiting, handing on the ids already tried in this chain.
 * A dispatch made with the workflow token starts a run, where a push or a merge made with it starts none.
 */
export async function startStore({ repo, token, tried, fetchImpl = fetch }) {
  const ids = parseTried(tried);
  if (ids === null || ids.length === 0) throw new Error(`The tried list must be 1 to ${MAX_TRIED} widget ids separated by commas.`);
  const res = await fetchImpl(`${API}/repos/${repo}/actions/workflows/store.yml/dispatches`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main', inputs: { tried: ids.join(',') } }),
  });
  if (!res.ok) throw new Error(`Starting the store workflow again failed (${res.status}).`);
  return ids;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.env.REPO || !process.env.GITHUB_TOKEN) {
    console.error('Usage: REPO=owner/name GITHUB_TOKEN=... TRIED=<id,id> node scripts/start-store.mjs');
    process.exit(2);
  }
  const ids = await startStore({ repo: process.env.REPO, token: process.env.GITHUB_TOKEN, tried: process.env.TRIED });
  console.log(`Started the store workflow again after ${ids.join(', ')}.`);
}
