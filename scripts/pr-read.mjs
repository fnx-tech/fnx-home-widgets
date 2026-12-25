import { appendFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { highestPublishedVersion } from './lib/checks/version.mjs';
import { checkPointer } from './lib/pointer.mjs';
import { sampleIds as readSampleIds, takenIds } from './lib/taken-ids.mjs';

const API = 'https://api.github.com';
const MAX_FILE_PAGES = 3;

class ReadError extends Error {}

/** Wraps the GitHub API for one repo; every call is a read. `fetchImpl` is replaceable for tests. */
function client({ token, fetchImpl }) {
  const headers = { authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' };
  const call = async (path, accept = 'application/vnd.github+json') => {
    const res = await fetchImpl(`${API}${path}`, { headers: { ...headers, accept } });
    return res;
  };
  const json = async (path, { allow404 = false } = {}) => {
    const res = await call(path);
    if (res.status === 404 && allow404) return { value: null, link: null };
    if (!res.ok) throw new ReadError(`GitHub answered ${res.status} for a read.`);
    return { value: await res.json(), link: res.headers.get('link') };
  };
  const raw = async (path, { allow404 = false } = {}) => {
    const res = await call(path, 'application/vnd.github.raw+json');
    if (res.status === 404 && allow404) return null;
    if (!res.ok) throw new ReadError(`GitHub answered ${res.status} for a read.`);
    return res.text();
  };
  return { json, raw };
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** A JSON file read through the API; null when it is missing or is not valid JSON. */
async function readJsonFile(api, path) {
  const text = await api.raw(path, { allow404: true });
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');

/** The author of the pull request that first added `path` on the base branch: the oldest commit touching it, then its pull request. Null when unknown. */
async function firstAuthorOf(api, { repo, path, ref }) {
  const query = `path=${encodeURIComponent(path)}&sha=${encodeURIComponent(ref)}`;
  const first = await api.json(`/repos/${repo}/commits?${query}&per_page=1`);
  const last = /[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(first.link ?? '');
  const oldest = last ? (await api.json(`/repos/${repo}/commits?${query}&per_page=1&page=${last[1]}`)).value[0] : first.value[0];
  if (!oldest) return null;
  const pulls = await api.json(`/repos/${repo}/commits/${oldest.sha}/pulls`, { allow404: true });
  return pulls.value?.[0]?.user?.login ?? oldest.author?.login ?? null;
}

/**
 * Reads one pull request through the API only and checks its pointer file.
 * Result (the file the later jobs read): { number, author, headSha, draft, path, id, pointer, pointerResult, commitChanged, highestVersion }.
 * `pointerResult` is null when the pull request changes no file in widgets/.
 */
export async function readPullRequest({ repo, number, token, reservedIds, sampleIds = [], fetchImpl = fetch }) {
  const api = client({ token, fetchImpl });
  const pull = (await api.json(`/repos/${repo}/pulls/${number}`)).value;
  const author = pull.user.login;
  const headSha = pull.head.sha;
  const headRepo = pull.head.repo?.full_name;
  const baseRef = pull.base.ref;
  if (!headRepo) throw new ReadError('The pull request has no head repository to read.');

  const changedFiles = [];
  for (let page = 1; page <= MAX_FILE_PAGES; page++) {
    const files = (await api.json(`/repos/${repo}/pulls/${number}/files?per_page=100&page=${page}`)).value;
    changedFiles.push(...files.map((file) => ({ filename: file.filename, status: file.status })));
    if (files.length < 100) break;
  }

  const base = {
    number,
    author,
    headSha,
    draft: pull.draft === true,
    path: null,
    id: null,
    pointer: null,
    pointerResult: null,
    commitChanged: false,
    highestVersion: null,
  };
  const pointers = changedFiles.filter((file) => file.filename.startsWith('widgets/'));
  if (pointers.length === 0) return base;

  const path = pointers[0].filename;
  const removed = pointers[0].status === 'removed';
  const text = removed ? null : await api.raw(`/repos/${headRepo}/contents/${encodePath(path)}?ref=${headSha}`);
  const onBase = await api.raw(`/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(baseRef)}`, { allow404: true });
  const existing = onBase === null ? null : { firstAuthor: await firstAuthorOf(api, { repo, path, ref: baseRef }) };
  const orgs = (await api.json(`/users/${encodeURIComponent(author)}/orgs?per_page=100`)).value.map((org) => org.login);

  const built = await readJsonFile(api, `/repos/${repo}/contents/built.json?ref=store`);
  const everPublished = onBase === null && isObject(built) && Object.hasOwn(built, path.slice('widgets/'.length, -'.json'.length));
  const pointerResult = checkPointer({ path, text, author, changedFiles, existing, everPublished, publicOrgs: orgs, reservedIds, sampleIds });
  if (pointers.length > 1) {
    pointerResult.failures.push({ code: 'many-pointers' });
    pointerResult.ok = false;
    pointerResult.onlyOwnPointer = false;
  }

  const parsed = pointerResult.ok ? JSON.parse(text) : null;
  const id = path.slice('widgets/'.length, -'.json'.length);
  let commitChanged = true;
  if (onBase !== null) {
    try {
      const before = JSON.parse(onBase);
      commitChanged = parsed ? before.commit !== parsed.commit || before.repo !== parsed.repo || (before.folder ?? '') !== (parsed.folder ?? '') : true;
    } catch {
      commitChanged = true;
    }
  }

  let highestVersion = null;
  if (pointerResult.ok) {
    const store = await readJsonFile(api, `/repos/${repo}/contents/store.json?ref=store`);
    const withdraw = await readJsonFile(api, `/repos/${repo}/contents/withdraw.json?ref=${encodeURIComponent(baseRef)}`);
    highestVersion = highestPublishedVersion({ store, built, withdraw: Array.isArray(withdraw) ? withdraw : [] }, id);
  }

  return {
    ...base,
    path,
    id,
    pointer: parsed ? { repo: parsed.repo, commit: parsed.commit, folder: parsed.folder ?? '' } : null,
    pointerResult,
    commitChanged,
    highestVersion,
  };
}

/** Lines for $GITHUB_OUTPUT. Only values that passed the pointer check are written, so a value can never hold a newline or an expression. */
export function outputLines(result) {
  const ok = result.pointerResult?.ok === true && result.pointer !== null;
  const lines = [`build=${ok}`];
  if (ok) {
    lines.push(
      `repo=${result.pointer.repo}`,
      `commit=${result.pointer.commit}`,
      `folder=${result.pointer.folder}`,
      `id=${result.id}`,
      `commit-changed=${result.commitChanged}`,
      `highest-version=${result.highestVersion ?? ''}`,
    );
  }
  return lines;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: { repo: { type: 'string' }, pr: { type: 'string' }, out: { type: 'string' }, root: { type: 'string', default: '.' } },
  });
  if (!values.repo || !values.pr || !values.out || !process.env.GITHUB_TOKEN) {
    console.error('Usage: GITHUB_TOKEN=... node scripts/pr-read.mjs --repo owner/name --pr <number> --out <read.json> [--root <repo folder>]');
    process.exit(2);
  }
  const reservedIds = takenIds(values.root);
  const result = await readPullRequest({
    repo: values.repo,
    number: Number(values.pr),
    token: process.env.GITHUB_TOKEN,
    reservedIds,
    sampleIds: readSampleIds(values.root),
  });
  writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${outputLines(result).join('\n')}\n`);
}
