import { readEmbedded } from './embedded.mjs';
import { iconProblem } from './icon.mjs';
import { isStandardMit } from './license.mjs';
import { FINDING_WORDS, fill } from './messages.mjs';
import { scanCode } from './navigation.mjs';
import { scanBlocked } from './sandbox.mjs';
import { validate } from './validate.mjs';

const LOCK_FILES = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'];
const REPO_FILES = ['icon.svg', 'README.md', 'LICENSE'];
const PACKAGE_LISTS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

export async function gzipSize(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function flatten(object, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(object)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (isObject(value)) flatten(value, name, out);
    else out[name] = value;
  }
  return out;
}

const parseVersion = (text) => String(text).split('.').map(Number);

function versionIsHigher(version, other) {
  const a = parseVersion(version);
  const b = parseVersion(other);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

function isDeclared(contacted, declared) {
  let url;
  try {
    url = new URL(contacted);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  return declared.some((entry) => {
    try {
      const allowed = new URL(entry.address);
      if (allowed.origin !== url.origin) return false;
      return allowed.pathname === '/' || url.pathname.startsWith(allowed.pathname);
    } catch {
      return false;
    }
  });
}

// Only the one exact address counts; the same file name on another host is an ordinary download.
function isSharedReact(address, shared) {
  return typeof shared.address === 'string' && address === shared.address;
}

const fieldFindings = (errors) =>
  errors.map((error) => ({
    code: { missing: 'field-missing', unknown: 'field-unknown', invalid: 'field-invalid' }[error.kind],
    detail: { path: error.path },
  }));

const insideOutside = (error) => error.path.startsWith('outside[');

// Each check returns [{ level?: 'fail' | 'note' | 'skipped', code, detail }]; no level means fail.
const skipLoad = [{ level: 'skipped', code: 'skipped-load' }];

function checkInfo({ input, schema }) {
  if (!isObject(input.info)) return [{ code: 'info-missing' }];
  return fieldFindings(validate(input.info, schema).filter((error) => !insideOutside(error)));
}

const sameJson = (a, b) => {
  const sorted = (value) => {
    if (Array.isArray(value)) return value.map(sorted);
    if (isObject(value))
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, sorted(value[key])]),
      );
    return value;
  };
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
};

// The store reads only the first line of the built file, so it must carry what widget.json and the words files say.
function checkEmbedded({ input }) {
  if (!input.entry) return [];
  const embedded = readEmbedded(new TextDecoder().decode(input.entry.bytes));
  if (!embedded) return [{ code: 'embedded-line-missing' }];
  const parts = [];
  if (isObject(input.info) && !sameJson(input.info, embedded.info)) parts.push('widget.json');
  for (const language of ['en', 'ar']) {
    const file = input.words?.[language];
    if (isObject(file) && !sameJson(file, embedded.words[language])) parts.push(`words/${language}.json`);
  }
  return parts.map((part) => ({ code: 'embedded-line-differs', detail: { file: part } }));
}

function checkEntry({ input, where }) {
  const entry = isObject(input.info) && typeof input.info.entry === 'string' ? input.info.entry : null;
  const names = input.builtFileNames;
  if (Array.isArray(names) && names.length > 1) {
    return [{ code: 'not-single-file', detail: { count: names.length, names: names.join(', ') } }];
  }
  if (entry === null) return [];
  if (!input.entry || (Array.isArray(names) && !names.includes(entry))) return [{ code: 'entry-missing', detail: { entry } }];
  return where === 'store' ? checkEmbedded({ input }) : [];
}

function checkWords({ input }) {
  const found = [];
  const { en, ar } = input.words ?? {};
  if (!isObject(en)) found.push({ code: 'words-file-missing', detail: { file: 'words/en.json' } });
  if (!isObject(ar)) found.push({ code: 'words-file-missing', detail: { file: 'words/ar.json' } });
  if (!isObject(en) || !isObject(ar)) return found;
  const english = flatten(en);
  const arabic = flatten(ar);
  const filled = (value) => typeof value === 'string' && value.trim() !== '';
  for (const key of Object.keys(english)) {
    if (!filled(arabic[key])) found.push({ code: 'words-key-missing-ar', detail: { key } });
  }
  for (const key of Object.keys(arabic)) {
    if (!(key in english)) found.push({ level: 'note', code: 'words-key-extra-ar', detail: { key } });
  }
  return found;
}

function checkRepoFiles({ input }) {
  if (!Array.isArray(input.repoFiles)) return [{ level: 'skipped', code: 'skipped-pr' }];
  const found = REPO_FILES.filter((file) => !input.repoFiles.includes(file)).map((file) => ({ code: 'repo-file-missing', detail: { file } }));
  if (input.repoFiles.includes('LICENSE')) {
    if (!isStandardMit(input.licenseText ?? '')) found.push({ code: 'license-not-mit' });
  }
  if (input.iconBytes) {
    const problem = iconProblem(input.iconBytes);
    if (problem) found.push(problem);
  }
  return found;
}

function checkLock({ input }) {
  if (!Array.isArray(input.repoFiles)) return [{ level: 'skipped', code: 'skipped-pr' }];
  if (input.lockProblem) return [{ code: input.lockProblem }];
  const manifest = input.packageJson;
  if (!isObject(manifest)) return [];
  const listsPackages = PACKAGE_LISTS.some((key) => isObject(manifest[key]) && Object.keys(manifest[key]).length > 0);
  if (!listsPackages) return [];
  const lockFiles = input.lockFiles ?? [];
  return LOCK_FILES.some((name) => lockFiles.includes(name)) ? [] : [{ code: 'lock-missing' }];
}

/** How many downloads the load run keeps and measures. */
export const DOWNLOAD_COUNT_LIMIT = 50;

async function checkSize({ input, rules, size }) {
  if (!input.entry) return [];
  const shared = rules.sharedReact;
  let total = await gzipSize(input.entry.bytes);
  for (const download of input.downloads ?? []) {
    if (!isSharedReact(download.address, shared)) total += await gzipSize(download.bytes);
  }
  const counted = new Set((input.downloads ?? []).map((download) => download.address));
  const skipped = (address) => counted.has(address) || isSharedReact(address, shared);
  for (const resource of input.resources ?? []) {
    if (!skipped(resource.address)) total += resource.bytes;
  }
  const unknown = [...new Set(input.sizeUnknown ?? [])].filter((address) => !skipped(address));
  size.bytes = total;
  size.limit = rules.limits.sizeBytes;
  const found = total > size.limit ? [{ code: 'size-over', detail: { bytes: total, limit: size.limit } }] : [];
  const dropped = input.downloadsDropped;
  if (dropped?.tooMany > 0) found.push({ code: 'downloads-too-many', detail: { count: dropped.tooMany, limit: DOWNLOAD_COUNT_LIMIT } });
  for (const address of dropped?.tooBig ?? []) found.push({ code: 'download-too-big', detail: { address } });
  if (unknown.length > 0) found.push({ level: 'note', code: 'size-unknown', detail: { count: unknown.length, addresses: unknown.join(', ') } });
  return found;
}

function checkOutside({ input, schema }) {
  const found = [];
  const info = isObject(input.info) ? input.info : null;
  if (info) {
    found.push(...fieldFindings(validate(info, schema).filter(insideOutside)));
    const declared = Array.isArray(info.outside) ? info.outside.filter(isObject) : [];
    if (info.storage === 'own' && declared.length === 0) found.push({ code: 'storage-own-no-address' });
    if (Array.isArray(input.contacted)) {
      for (const address of input.contacted) {
        if (!isDeclared(address, declared)) found.push({ code: 'address-undeclared', detail: { address } });
      }
    } else {
      found.push({ level: 'skipped', code: 'skipped-load' });
    }
    if (declared.length === 0 && input.entry) {
      const { navigates, prefetches } = scanCode(input.entry.bytes);
      if (navigates.length > 0) found.push({ code: 'code-navigates', detail: { found: navigates.join(', ') } });
      if (prefetches) found.push({ code: 'code-prefetch' });
    }
    if (input.entry) {
      const blocked = scanBlocked(input.entry.bytes);
      if (blocked.length > 0) found.push({ code: 'code-blocked', detail: { found: blocked.join(', ') } });
    }
    if (input.frameNavigated === true) found.push({ code: 'frame-navigated' });
    if (input.webrtcUsed === true) found.push({ code: 'webrtc-used' });
    if (input.nestedFrameUsed === true) found.push({ code: 'nested-frame' });
    // A failed request to a declared address is most likely the service refusing `Origin: null`; an undeclared address is reported above.
    for (const address of input.failedRequests ?? []) {
      if (isDeclared(address, declared)) found.push({ rule: 'WR-16', level: 'note', code: 'origin-refused', detail: { address } });
    }
  }
  return found;
}

function checkLoad({ input }) {
  if (!Array.isArray(input.loadErrors)) return skipLoad;
  return input.loadErrors.map((error) => ({ code: 'load-error', detail: { error } }));
}

function checkMessages({ input, messages }) {
  if (!Array.isArray(input.messagesSent) || !messages) return skipLoad;
  const allowed = messages.messages.filter((message) => message.direction === 'widget-to-frame').map((message) => message.type);
  return input.messagesSent.filter((type) => !allowed.includes(type)).map((type) => ({ code: 'message-unlisted', detail: { type } }));
}

function checkVersion({ input }) {
  if (!input.commitChanged || !input.highestVersion || !isObject(input.info) || typeof input.info.version !== 'string') return [];
  if (versionIsHigher(input.info.version, input.highestVersion)) return [];
  return [{ code: 'version-not-raised', detail: { version: input.info.version, highest: input.highestVersion } }];
}

function checkAudit({ input }) {
  if (!Array.isArray(input.auditCritical)) return skipLoad;
  return input.auditCritical.map((name) => ({ code: 'audit-critical', detail: { package: name } }));
}

/** The rules a program checks. Rules not listed are information, advice, or the Stable reviewer's list. */
export const CHECKS = [
  { rule: 'WR-01', where: ['test-page', 'store'], run: checkInfo },
  { rule: 'WR-02', where: ['test-page', 'store'], run: checkEntry },
  { rule: 'WR-03', where: ['test-page', 'store'], run: checkWords },
  { rule: 'WR-04', where: ['store'], run: checkRepoFiles },
  { rule: 'WR-05', where: ['store'], run: checkLock },
  { rule: 'WR-06', where: ['test-page', 'store'], run: checkSize },
  { rule: 'WR-07', where: ['test-page', 'store'], run: checkOutside },
  { rule: 'WR-08', where: ['test-page', 'store'], run: checkLoad },
  { rule: 'WR-11', where: ['store'], run: checkVersion },
  { rule: 'WR-12', where: ['store'], run: checkAudit },
  { rule: 'WR-13', where: ['test-page'], run: checkMessages },
];

function toFinding(rule, raw, byId) {
  const level = raw.level ?? 'fail';
  const words = FINDING_WORDS[raw.code];
  const own = (raw.rule && byId.get(raw.rule)) || rule;
  return {
    rule: own.id,
    level,
    code: raw.code,
    detail: raw.detail ?? {},
    title: { en: own.en.title, ar: own.ar.title },
    message: { en: fill(words.en, raw.detail), ar: fill(words.ar, raw.detail) },
    fix: level === 'fail' ? { en: own.en.fix, ar: own.ar.fix } : null,
  };
}

/**
 * Runs every check for one widget.
 * input: { info, words: { en, ar }, entry: { name, bytes } | null, builtFileNames, downloads: [{ address, bytes }],
 *   resources: [{ address, bytes }] (sizes the browser reported, already compressed), sizeUnknown: [address], failedRequests: [address],
 *   iconBytes (the icon.svg bytes, when read), contacted, loadErrors, frameNavigated (true when the frame loaded a second time), webrtcUsed (true when the widget called a WebRTC constructor), nestedFrameUsed (true when the widget tried to make a frame, object or embed), downloadsDropped ({ tooMany: number, tooBig: [address] }: responses the load run could not measure), messagesSent, repoFiles, licenseText, packageJson, lockFiles, lockProblem (the finding code of a lock file fault found by reading the files, else null), commitChanged, highestVersion, auditCritical }.
 * An absent list (null or undefined) means "not measured here": the check says so instead of passing.
 * options: { rules, schema, messages, where: 'test-page' | 'store' }.
 * Returns { findings, size: { bytes, limit }, ok } where ok is true when nothing fails.
 */
export async function runChecks(input, { rules, schema, messages, where = 'store' }) {
  const byId = new Map(rules.rules.map((rule) => [rule.id, rule]));
  const size = { bytes: null, limit: rules.limits.sizeBytes };
  const findings = [];
  for (const check of CHECKS) {
    const rule = byId.get(check.rule);
    if (!check.where.includes(where)) {
      if (where === 'test-page') findings.push(toFinding(rule, { level: 'skipped', code: 'skipped-pr' }, byId));
      continue;
    }
    const raws = await check.run({ input, rules, schema, messages, size, where });
    for (const raw of raws) findings.push(toFinding(rule, raw, byId));
  }
  return { findings, size, ok: findings.every((finding) => finding.level !== 'fail') };
}
