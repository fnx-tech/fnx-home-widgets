import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadRulebook } from '../checker/load.mjs';
import { BUILT_FILE, CARRIED_FILES } from './lib/buildone.mjs';
import { checkArabic } from './lib/checks/arabic.mjs';
import { auditWidget } from './lib/checks/audit.mjs';
import { checkLicense } from './lib/checks/license.mjs';
import { checkRules, runRules } from './lib/checks/rules.mjs';
import { fetchPinned } from './lib/fetchpinned.mjs';
import { loadRun } from './lib/loadrun.mjs';
import { copyLockFiles, inspectLockfile, LOCK_DATA_FILES } from './lib/lockfile.mjs';

const LOCK_FINDING = {
  noLockfile: 'lock-missing',
  twoLockfiles: 'lock-two',
  packageJsonInvalid: 'lock-invalid',
  lockfileInvalid: 'lock-invalid',
  noFingerprints: 'lock-no-fingerprint',
};

const tryRead = (path) => {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
};

const tryJson = (path) => {
  const bytes = tryRead(path);
  if (!bytes) return null;
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
};

const plain = (findings) => findings.map(({ rule, level, code, detail }) => ({ rule, level, code, detail }));

/** The only files taken from the build job's artifact, by fixed name; everything else in it (a forged checks.json, downloads, links) is dropped. */
export const TAKEN_FILES = [BUILT_FILE, 'result.json', ...CARRIED_FILES, ...LOCK_DATA_FILES.map((name) => `lock/${name}`)];

const TAKEN_CAP = 20 * 1024 * 1024;

/** Copies the allowed files of the build job's artifact `from` into a new folder `to`, regular files only, each within the cap. */
export function takeBuilt(from, to) {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  for (const name of TAKEN_FILES) {
    const source = join(from, name);
    try {
      const stat = lstatSync(source);
      if (!stat.isFile() || stat.size > TAKEN_CAP) continue;
    } catch {
      continue;
    }
    mkdirSync(dirname(join(to, name)), { recursive: true });
    copyFileSync(source, join(to, name));
  }
}

/**
 * Runs every check that needs the built folder and writes checks.json, downloads.json and downloads/<n> into `out`.
 * `from` is the build job's artifact, treated as data: only the files named in TAKEN_FILES are copied into `out`, so nothing the build wrote can stand in for a result.
 * This runs in a job that never runs author code. `verified`, when given, is written as verified.json: the id, repo, folder and commit the plan asked for.
 * With `verified`, package.json and the lock files for the lock checks and the audit are fetched from that pinned commit here and replace whatever the artifact carried in lock/, because a build that ran author code could have rewritten those; when the fetch fails nothing is checked and null is returned.
 * The judge and the publish step trust nothing here except as data: they recompute the size and the fingerprint from widget.js and the downloads.
 */
export async function checkBuilt({
  from,
  out,
  id,
  commitChanged,
  highestVersion,
  verified = null,
  book = loadRulebook(),
  load = loadRun,
  audit = auditWidget,
  fetchPinnedLocks = fetchPinned,
}) {
  takeBuilt(from, out);
  if (verified) writeFileSync(join(out, 'verified.json'), `${JSON.stringify(verified)}\n`);
  const result = tryJson(join(out, 'result.json'));
  if (!result?.ok) return null;

  if (verified) {
    rmSync(join(out, 'lock'), { recursive: true, force: true });
    const scratch = mkdtempSync(join(tmpdir(), 'pinned-locks-'));
    try {
      const fetched = await fetchPinnedLocks({ repo: verified.repo, commit: verified.commit, folder: verified.folder, dest: join(scratch, 'src') });
      if (!fetched.ok) return null;
      copyLockFiles(fetched.dir, join(out, 'lock'));
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  const info = tryJson(join(out, 'widget.json'));
  const words = { en: tryJson(join(out, 'words', 'en.json')), ar: tryJson(join(out, 'words', 'ar.json')) };
  const entryBytes = tryRead(join(out, BUILT_FILE));
  if (!entryBytes) return null;
  const license = tryRead(join(out, 'LICENSE'));
  const icon = tryRead(join(out, 'icon.svg'));
  const repoFiles = readdirSync(out, { withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => item.name);

  const lockDir = join(out, 'lock');
  const lock = existsSync(lockDir) ? inspectLockfile(lockDir) : { ok: true, kind: null, packages: false };

  const types = Object.fromEntries(book.messages.messages.map((message) => [message.name, message.type]));
  const loaded = await load({ code: entryBytes.toString('utf8'), outside: info?.outside, info, shared: book.rules.sharedReact, types });

  mkdirSync(join(out, 'downloads'), { recursive: true });
  for (const [index, download] of loaded.downloads.entries()) writeFileSync(join(out, 'downloads', String(index)), download.bytes);
  writeFileSync(join(out, 'downloads.json'), `${JSON.stringify(loaded.downloads.map((download) => ({ address: download.address })))}\n`);

  const input = {
    info,
    words,
    entry: { name: typeof info?.entry === 'string' ? info.entry : 'widget.js', bytes: new Uint8Array(entryBytes) },
    builtFileNames: null,
    repoFiles,
    iconBytes: icon ? new Uint8Array(icon) : null,
    licenseText: license ? license.toString('utf8') : '',
    packageJson: null,
    lockFiles: [],
    lockProblem: lock.ok ? null : (LOCK_FINDING[lock.code] ?? 'lock-invalid'),
    contacted: loaded.contacted,
    loadErrors: loaded.loadErrors,
    downloads: loaded.downloads,
    failedRequests: loaded.failedRequests ?? [],
    frameNavigated: loaded.frameNavigated === true,
    webrtcUsed: loaded.webrtcUsed === true,
    nestedFrameUsed: loaded.nestedFrameUsed === true,
    downloadsDropped: loaded.downloadsDropped ?? null,
  };

  const rules = await checkRules(input, book);
  const arabic = await checkArabic(words, book);
  const version = await runRules({ info, commitChanged, highestVersion }, ['WR-11'], book);
  const licence = await checkLicense(input.licenseText, book);

  const audited = await audit({ dir: lockDir, kind: lock.ok ? lock.kind : null, packages: lock.ok ? lock.packages : false, book });

  const checks = {
    id,
    rules: { findings: plain(rules.findings) },
    arabic: { findings: plain(arabic.findings), missingKeys: arabic.missingKeys },
    version: { findings: plain(version.findings) },
    license: { findings: plain(licence.findings) },
    audit: { couldNotCheck: audited.message !== undefined, critical: audited.critical, listed: audited.listed },
  };
  writeFileSync(join(out, 'checks.json'), `${JSON.stringify(checks, null, 2)}\n`);
  return checks;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      from: { type: 'string' },
      out: { type: 'string' },
      id: { type: 'string' },
      repo: { type: 'string' },
      commit: { type: 'string' },
      folder: { type: 'string', default: '' },
      'commit-changed': { type: 'string', default: 'true' },
      'highest-version': { type: 'string', default: '' },
    },
  });
  if (!values.from || !values.out || !values.id) {
    console.error(
      'Usage: node scripts/check-built.mjs --from <build artifact> --out <new folder> --id <id> [--repo owner/name --commit <40 hex> --folder path] [--commit-changed true|false] [--highest-version x.y.z]',
    );
    process.exit(2);
  }
  await checkBuilt({
    from: resolve(values.from),
    out: resolve(values.out),
    id: values.id,
    commitChanged: values['commit-changed'] === 'true',
    highestVersion: values['highest-version'] || null,
    verified: values.repo && values.commit ? { id: values.id, repo: values.repo, folder: values.folder, commit: values.commit } : null,
  });
}
