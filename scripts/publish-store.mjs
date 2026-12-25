import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runChecks } from '../checker/checker.mjs';
import { readEmbedded } from '../checker/embedded.mjs';
import { iconProblem } from '../checker/icon.mjs';
import { loadRulebook } from '../checker/load.mjs';
import { judge as judgeBuilt } from './judge.mjs';
import { checkLists, isId, isVersion } from './lib/lists.mjs';
import { checkPointer } from './lib/pointer.mjs';
import { buildStoreJson, serializeStoreJson } from './lib/storejson.mjs';
import { takenIds } from './lib/taken-ids.mjs';

export const RECORD_FILE = 'built.json';
export const STORE_FILE = 'store.json';

// Fixed names and size caps for everything read from a build artifact, which is untrusted data. The raw cap of the built file is the rulebook's, the same one the daily upload applies.
const CAPS = {
  'result.json': 4096,
  'verified.json': 4096,
  'widget.json': 65536,
  'widget.js': loadRulebook().rules.limits.rawFileBytes,
  'icon.svg': 262144,
  'words/en.json': 262144,
  'words/ar.json': 262144,
};

/** The folder the verify job uploads for one planned widget; publishing reads nothing else from the artifacts. */
export const checkedFolder = (id) => `checked-${id}`;

/** The id of the verify job's artifact from its output `checked-id`; anything but plain digits gives an empty string, so an odd output never reaches the download step. */
export function verifiedIds(outputs) {
  const value = String(outputs?.['checked-id'] ?? '');
  return /^[0-9]{1,20}$/.test(value) ? value : '';
}

/** The most widgets one chain of runs may list as tried. */
export const MAX_TRIED = 100;

/** The ids of the `tried` input of a chained run: comma separated, each a plain id, at most MAX_TRIED. Returns null for anything else. */
export function parseTried(text) {
  if (text === undefined || text === null || text === '') return [];
  const ids = String(text).split(',');
  if (ids.length > MAX_TRIED || !ids.every((id) => isId(id))) return null;
  return [...new Set(ids)];
}

// Only these rules decide whether a merged widget is published; the rest need the pull request or a browser run.
const PUBLISH_RULES = ['WR-01', 'WR-02', 'WR-03', 'WR-06', 'WR-07'];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sortedKeys = (object) =>
  Object.fromEntries(
    Object.keys(object)
      .sort()
      .map((key) => [key, object[key]]),
  );

function readJsonFile(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Reads one regular file of at most `cap` bytes, or returns null for a missing file, a link, a folder or an oversized file. */
function readCapped(dir, name) {
  const file = join(dir, name);
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > CAPS[name]) return null;
    return readFileSync(file);
  } catch {
    return null;
  }
}

function parseObject(bytes) {
  if (!bytes) return null;
  try {
    const value = JSON.parse(bytes.toString('utf8'));
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/** The widgets that exist on `main` as id -> pointer. A pointer file that fails the pointer check is left out. */
export function readPointers(mainDir) {
  const dir = join(mainDir, 'widgets');
  const reservedIds = takenIds(mainDir);
  const pointers = {};
  if (!existsSync(dir)) return pointers;
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.json')) continue;
    const path = `widgets/${name}`;
    const text = readFileSync(join(dir, name), 'utf8');
    let owner = '';
    try {
      owner = String(JSON.parse(text).repo).split('/')[0];
    } catch {
      continue;
    }
    if (!checkPointer({ path, text, author: owner, reservedIds }).ok) continue;
    pointers[name.slice(0, -'.json'.length)] = JSON.parse(text);
  }
  return pointers;
}

const sameSource = (a, b) => a.repo === b.repo && (a.folder ?? '') === (b.folder ?? '') && a.commit === b.commit;

/** True when a recorded version was built from this repo, folder and commit. A record without `sources` can only be matched by its commits. */
function builtFrom(entry, source) {
  if (Array.isArray(entry.sources)) return entry.sources.some((candidate) => sameSource(candidate, source));
  return (entry.commits ?? []).includes(source.commit);
}

/** The pointers whose pinned repo, folder and commit have no built version in the record. */
export function planBuilds(pointers, record) {
  const todo = [];
  for (const [id, pointer] of Object.entries(pointers)) {
    const source = { repo: pointer.repo, folder: pointer.folder ?? '', commit: pointer.commit };
    if (!Object.values(record[id] ?? {}).some((entry) => builtFrom(entry, source))) todo.push({ id, ...source });
  }
  return todo;
}

/**
 * The one widget this run builds: the first pointer with no built version whose id is not in `tried`.
 * `more` is true when another widget still waits after it; `tried` is the list to hand to the next run.
 */
export function planNext(pointers, record, tried = []) {
  const todo = planBuilds(pointers, record).filter((entry) => !tried.includes(entry.id));
  const [next] = todo;
  return { next: next ?? null, more: todo.length > 1, tried: next ? [...tried, next.id] : tried };
}

async function rulesFailing(info, words, bytes) {
  const input = { info, words, entry: { name: info.entry, bytes: new Uint8Array(bytes) }, builtFileNames: null };
  const result = await runChecks(input, { ...loadRulebook(), where: 'store' });
  return result.findings.filter((finding) => finding.level === 'fail' && PUBLISH_RULES.includes(finding.rule)).map((finding) => finding.rule);
}

const READ_OK = { pointerResult: { ok: true, failures: [], needsPerson: [], onlyOwnPointer: false }, draft: false, headSha: null };

/**
 * Turns the verified build artifacts into files on the `store` branch folder and rewrites store.json.
 *
 * - `mainDir`: a checkout of `main` (pointers, stable.json, withdraw.json, collections.json).
 * - `storeDir`: the `store` branch folder; empty on the first run. Holds built.json (id -> version -> { commits, sources, sha256, widget }), store.json and `<id>/<version>.js|.svg`.
 * - `builtDir`: one folder `checked-<id>` per planned pointer, written by the verify job; only the pointers the plan asks for (no built version for their repo, folder and commit) are read.
 *
 * A widget is skipped and logged, never published, unless its folder names the planned id, repo, folder and commit (verified.json), the id inside the built file matches,
 * the icon is a plain picture and every check of the pull request run (rules, Arabic, licence, audit, size and the load run) passes on this build.
 * A version already recorded is never rewritten: the same fingerprint changes nothing, a different one is refused.
 * Returns { changed, written, skipped, refused, problems }; `problems` is the list problems of checkLists and stops store.json from being written.
 */
export async function publishStore({ mainDir, storeDir, builtDir }) {
  mkdirSync(storeDir, { recursive: true });
  const pointers = readPointers(mainDir);
  const record = readJsonFile(join(storeDir, RECORD_FILE), {});
  const written = [];
  const skipped = [];
  const refused = [];

  for (const planned of planBuilds(pointers, record)) {
    const { id } = planned;
    const dir = join(builtDir, checkedFolder(id));
    const skip = (reason, extra = {}) => skipped.push({ id, reason, ...extra });
    if (!existsSync(dir)) {
      skip('no-artifact');
      continue;
    }

    const verified = parseObject(readCapped(dir, 'verified.json'));
    if (!verified || !sameSource(verified, planned) || verified.id !== id) {
      skip('not-planned');
      continue;
    }
    const result = parseObject(readCapped(dir, 'result.json'));
    if (result?.ok !== true) {
      const code = typeof result?.code === 'string' && /^[A-Za-z]{1,30}$/.test(result.code) ? result.code : 'unknown';
      skip('build-failed', { code });
      continue;
    }
    const bytes = readCapped(dir, 'widget.js');
    const info = parseObject(readCapped(dir, 'widget.json'));
    const icon = readCapped(dir, 'icon.svg');
    if (!bytes || bytes.length === 0 || !info) {
      skip('files-missing');
      continue;
    }
    if (!icon) {
      skip('icon-missing');
      continue;
    }
    if (iconProblem(icon) !== null) {
      skip('icon-unsafe');
      continue;
    }
    if (info.id !== id || readEmbedded(bytes.toString('utf8'))?.info?.id !== id) {
      skip('id-mismatch');
      continue;
    }
    if (!isVersion(info.version)) {
      skip('bad-version');
      continue;
    }
    const words = { en: parseObject(readCapped(dir, 'words/en.json')), ar: parseObject(readCapped(dir, 'words/ar.json')) };
    const failedRules = await rulesFailing(info, words, bytes);
    if (failedRules.length > 0) {
      skip('rules', { rules: failedRules });
      continue;
    }
    const verdict = await judgeBuilt({ read: READ_OK, builtDir: dir });
    if (!verdict.ok) {
      const failed = verdict.checks.filter((check) => check.status !== 'pass').map((check) => check.id);
      if (verdict.size?.ok !== true) failed.push('size');
      skip('checks', { failed });
      continue;
    }

    const version = info.version;
    const fingerprint = sha256(bytes);
    const source = { repo: planned.repo, folder: planned.folder, commit: planned.commit };
    const existing = record[id]?.[version];
    if (existing) {
      if (existing.sha256 !== fingerprint) {
        refused.push({ id, version, reason: 'version-reused' });
      } else if (!builtFrom(existing, source)) {
        existing.commits = [...new Set([...(existing.commits ?? []), source.commit])];
        existing.sources = [...(existing.sources ?? []), source];
        written.push({ id, version, files: false });
      }
      continue;
    }

    mkdirSync(join(storeDir, id), { recursive: true });
    writeFileSync(join(storeDir, id, `${version}.js`), bytes);
    writeFileSync(join(storeDir, id, `${version}.svg`), icon);
    record[id] = { ...(record[id] ?? {}), [version]: { commits: [source.commit], sources: [source], sha256: fingerprint, widget: info } };
    written.push({ id, version, files: true, sha256: fingerprint });
  }

  const stable = readJsonFile(join(mainDir, 'stable.json'), {});
  const withdraw = readJsonFile(join(mainDir, 'withdraw.json'), []);
  const collections = readJsonFile(join(mainDir, 'collections.json'), []);
  const problems = checkLists({ stable, withdraw, pointerIds: Object.keys(pointers), built: record });
  if (problems.length > 0) return { changed: false, written: [], skipped, refused, problems };

  const sortedRecord = sortedKeys(Object.fromEntries(Object.entries(record).map(([id, versions]) => [id, sortedKeys(versions)])));
  const recordText = `${JSON.stringify(sortedRecord, null, 2)}\n`;
  const storeText = serializeStoreJson(buildStoreJson({ pointers, built: record, stable, withdraw, collections }));
  const previous = (name) => (existsSync(join(storeDir, name)) ? readFileSync(join(storeDir, name), 'utf8') : null);
  const recordChanged = previous(RECORD_FILE) !== recordText;
  const storeChanged = previous(STORE_FILE) !== storeText;
  if (recordChanged) writeFileSync(join(storeDir, RECORD_FILE), recordText);
  if (storeChanged) writeFileSync(join(storeDir, STORE_FILE), storeText);
  return { changed: recordChanged || storeChanged, written, skipped, refused, problems: [] };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { main: { type: 'string' }, store: { type: 'string' }, built: { type: 'string' }, record: { type: 'string' }, tried: { type: 'string' } },
  });
  const [mode] = positionals;
  if (mode === 'plan' && values.main) {
    const record = values.record ? readJsonFile(resolve(values.record), {}) : {};
    const tried = parseTried(values.tried);
    if (tried === null) {
      console.error(`The tried list must be at most ${MAX_TRIED} widget ids separated by commas.`);
      process.exit(1);
    }
    const plan = planNext(readPointers(resolve(values.main)), record, tried);
    const next = plan.next && isId(plan.next.id) ? plan.next : null;
    console.log(`id=${next?.id ?? ''}`);
    console.log(`repo=${next?.repo ?? ''}`);
    console.log(`commit=${next?.commit ?? ''}`);
    console.log(`folder=${next?.folder ?? ''}`);
    console.log(`more=${next ? plan.more : false}`);
    console.log(`tried=${plan.tried.join(',')}`);
  } else if (mode === 'ids') {
    console.log(`ids=${verifiedIds(JSON.parse(process.env.OUTPUTS || '{}'))}`);
  } else if (mode === 'publish' && values.main && values.store && values.built) {
    const result = await publishStore({ mainDir: resolve(values.main), storeDir: resolve(values.store), builtDir: resolve(values.built) });
    for (const entry of result.written) console.log(`written ${entry.id} ${entry.version}${entry.sha256 ? ` sha256 ${entry.sha256}` : ''}`);
    for (const entry of result.skipped)
      console.log(
        `skipped ${entry.id}: ${entry.reason}${entry.code ? ` (${entry.code})` : ''}${entry.rules ? ` (${entry.rules.join(' ')})` : ''}${entry.failed ? ` (${entry.failed.join(' ')})` : ''}`,
      );
    for (const entry of result.refused) console.log(`refused ${entry.id} ${entry.version}: ${entry.reason}`);
    for (const problem of result.problems) console.log(`list problem ${problem.code}${problem.id ? ` ${problem.id}` : ''}: ${problem.message}`);
    console.log(`changed=${result.changed}`);
    process.exit(result.problems.length > 0 ? 1 : 0);
  } else {
    console.error(
      'Usage: node scripts/publish-store.mjs plan --main <main checkout> [--record <built.json>] [--tried <id,id>]\n       OUTPUTS=<json of the verify job output> node scripts/publish-store.mjs ids\n       node scripts/publish-store.mjs publish --main <main checkout> --store <store folder> --built <artifacts folder>',
    );
    process.exit(2);
  }
}
