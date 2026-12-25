import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadRulebook } from '../checker/load.mjs';
import { FINDING_WORDS } from '../checker/messages.mjs';
import { BUILD_MESSAGES } from './lib/buildone.mjs';
import { RULES_CHECK_IDS } from './lib/checks/rules.mjs';
import { checkSize } from './lib/checks/size.mjs';
import { MARKER, renderComment } from './lib/comment.mjs';
import { FETCH_MESSAGES } from './lib/fetchpinned.mjs';
import { LOCK_MESSAGES } from './lib/lockfile.mjs';

/** The English text of every code the build job can report. */
export const BUILD_TEXTS = { ...FETCH_MESSAGES, ...LOCK_MESSAGES, ...BUILD_MESSAGES };

/** Caps on what is read from the build job's artifact: the artifact is data from a stranger's build. */
export const CAPS = { file: 20 * 1024 * 1024, json: 1024 * 1024, downloads: 50, total: 60 * 1024 * 1024 };

const LEVELS = ['fail', 'note', 'skipped'];
const COMMIT = /^[0-9a-f]{40}$/;

const CHECKS = [
  { id: 'rules', rules: RULES_CHECK_IDS, skip: ['license-not-mit'] },
  { id: 'arabic', rules: ['WR-03'] },
  { id: 'version', rules: ['WR-11'] },
  { id: 'license', rules: ['WR-04'], only: ['license-not-mit'] },
];

/** Reads one regular file under `dir` by a fixed name; null when it is missing, a link, or over `cap`. */
function readCapped(dir, name, cap) {
  const path = join(dir, name);
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > cap) return null;
    return readFileSync(path);
  } catch {
    return null;
  }
}

function readJson(dir, name) {
  const bytes = readCapped(dir, name, CAPS.json);
  if (!bytes) return null;
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function cleanDetail(detail) {
  if (!isObject(detail)) return {};
  const clean = {};
  for (const [name, value] of Object.entries(detail).slice(0, 10)) {
    if (typeof value === 'number' || typeof value === 'string') clean[name] = typeof value === 'string' ? value.slice(0, 300) : value;
  }
  return clean;
}

/** Keeps only findings of the check's own rules and known codes; the shape is rebuilt, never passed on. */
function cleanFindings(list, { rules, only, skip = [] }) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((finding) => isObject(finding) && rules.includes(finding.rule) && Object.hasOwn(FINDING_WORDS, finding.code) && LEVELS.includes(finding.level))
    .filter((finding) => (only ? only.includes(finding.code) : true) && !skip.includes(finding.code))
    .slice(0, 100)
    .map((finding) => ({ rule: finding.rule, level: finding.level, code: finding.code, detail: cleanDetail(finding.detail) }));
}

const names = (list) => (Array.isArray(list) ? list.filter((name) => typeof name === 'string').slice(0, 50) : []);

function cleanAudit(raw) {
  if (!isObject(raw)) return null;
  const critical = (Array.isArray(raw.critical) ? raw.critical : [])
    .filter(isObject)
    .slice(0, 50)
    .map((row) => ({
      package: typeof row.package === 'string' ? row.package.slice(0, 214) : '',
      advisories: (Array.isArray(row.advisories) ? row.advisories : []).filter(Number.isInteger).slice(0, 20),
    }));
  const listed = isObject(raw.listed) ? { high: names(raw.listed.high), moderate: names(raw.listed.moderate), low: names(raw.listed.low) } : {};
  return { couldNotCheck: raw.couldNotCheck === true, critical, listed };
}

/** The lines of downloads.json paired with their files downloads/0, downloads/1, ...; each file is read by index, never by a name from the artifact. */
function readDownloads(dir) {
  const list = readJson(dir, 'downloads.json');
  if (!Array.isArray(list)) return { ok: true, downloads: [] };
  if (list.length > CAPS.downloads) return { ok: false, downloads: [] };
  const downloads = [];
  let total = 0;
  for (let index = 0; index < list.length; index++) {
    const bytes = readCapped(dir, join('downloads', String(index)), CAPS.file);
    const address = isObject(list[index]) && typeof list[index].address === 'string' ? list[index].address.slice(0, 2000) : '';
    if (!bytes) return { ok: false, downloads: [] };
    total += bytes.length;
    if (total > CAPS.total) return { ok: false, downloads: [] };
    downloads.push({ address, bytes: new Uint8Array(bytes) });
  }
  return { ok: true, downloads };
}

const statusOf = (findings) => (findings.some((finding) => finding.level === 'fail' || finding.level === 'skipped') ? 'fail' : 'pass');

/**
 * Turns the trusted read result and the untrusted artifact folder into the verdict.
 * The compressed size and the fingerprint are computed here from the artifact's bytes; no number the build job wrote is used.
 * Result: { ok, noPointer, draft, headSha, onlyOwnPointer, pointer, build, checks, size, sha256 }; the comment is rendered from it.
 */
export async function judge({ read, builtDir, book = loadRulebook() }) {
  const headSha = COMMIT.test(String(read.headSha)) ? read.headSha : null;
  const verdict = {
    ok: false,
    noPointer: false,
    draft: read.draft === true,
    headSha,
    onlyOwnPointer: false,
    pointer: null,
    build: null,
    checks: [],
    size: null,
    sha256: null,
  };

  if (!read.pointerResult) return { ...verdict, ok: true, noPointer: true };
  const pointer = read.pointerResult;
  verdict.pointer = { ok: pointer.ok === true, failures: pointer.failures ?? [], needsPerson: pointer.needsPerson ?? [] };
  if (!verdict.pointer.ok) return verdict;

  const result = builtDir && existsSync(builtDir) ? readJson(builtDir, 'result.json') : null;
  verdict.build = {
    ok: isObject(result) && result.ok === true,
    code: isObject(result) && /^[A-Za-z]{1,30}$/.test(String(result.code)) ? result.code : 'unknown',
  };
  if (!verdict.build.ok) return verdict;

  const raw = readJson(builtDir, 'checks.json') ?? {};
  for (const check of CHECKS) {
    const present = Array.isArray(raw[check.id]?.findings);
    const findings = cleanFindings(raw[check.id]?.findings, check);
    const entry = { id: check.id, status: present ? statusOf(findings) : 'fail', findings, notReported: !present };
    if (check.id === 'arabic') {
      entry.arabic = { missingKeys: names(raw.arabic?.missingKeys) };
    }
    verdict.checks.push(entry);
  }
  const audit = cleanAudit(raw.audit);
  verdict.checks.push({
    id: 'audit',
    status: audit && !audit.couldNotCheck && audit.critical.length === 0 ? 'pass' : 'fail',
    findings: [],
    audit,
    notReported: audit === null,
  });

  const entryBytes = readCapped(builtDir, 'widget.js', CAPS.file);
  const downloads = readDownloads(builtDir);
  if (entryBytes && downloads.ok) {
    verdict.sha256 = createHash('sha256').update(entryBytes).digest('hex');
    const size = await checkSize({ entry: { bytes: new Uint8Array(entryBytes) }, downloads: downloads.downloads }, book);
    verdict.size = { ok: size.ok, bytes: size.bytes, limit: size.limit };
  }

  verdict.ok = verdict.checks.every((check) => check.status === 'pass') && verdict.size?.ok === true;
  verdict.onlyOwnPointer = verdict.ok && pointer.onlyOwnPointer === true;
  return verdict;
}

const API = 'https://api.github.com';

/** Writes the comment: edits the one this workflow wrote earlier (found by its marker, written by the Actions bot), otherwise creates it. */
export async function upsertComment({ repo, number, token, body, fetchImpl = fetch }) {
  const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  let existing = null;
  for (let page = 1; page <= 10 && !existing; page++) {
    const res = await fetchImpl(`${API}/repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`Listing comments failed (${res.status}).`);
    const comments = await res.json();
    existing = comments.find((comment) => comment.user?.login === 'github-actions[bot]' && String(comment.body).includes(MARKER)) ?? null;
    if (comments.length < 100) break;
  }
  const url = existing ? `${API}/repos/${repo}/issues/comments/${existing.id}` : `${API}/repos/${repo}/issues/${number}/comments`;
  const res = await fetchImpl(url, {
    method: existing ? 'PATCH' : 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error(`Writing the comment failed (${res.status}).`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: { read: { type: 'string' }, built: { type: 'string' }, repo: { type: 'string' }, pr: { type: 'string' } },
  });
  if (!values.read || !values.repo || !values.pr) {
    console.error('Usage: node scripts/judge.mjs --read <read.json> --built <artifact folder> --repo owner/name --pr <number>');
    process.exit(2);
  }
  const read = JSON.parse(readFileSync(values.read, 'utf8'));
  const verdict = await judge({ read, builtDir: values.built });
  const body = renderComment(verdict, { buildMessages: BUILD_TEXTS });
  if (process.env.GITHUB_TOKEN) await upsertComment({ repo: values.repo, number: values.pr, token: process.env.GITHUB_TOKEN, body });
  else process.stdout.write(body);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `ok=${verdict.ok}\nonly-own-pointer=${verdict.onlyOwnPointer}\nhead-sha=${verdict.headSha ?? ''}\ndraft=${verdict.draft}\n`,
    );
  }
  process.exit(verdict.ok ? 0 : 1);
}
