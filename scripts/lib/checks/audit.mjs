import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { yarnFlavor } from '../lockfile.mjs';
import { runRules } from './rules.mjs';

export const AUDIT_MESSAGES = {
  couldNotCheck:
    'Could not check the packages for known problems (the registry could not be reached or answered something unreadable). Push the pull request again.',
};

const SEVERITIES = ['critical', 'high', 'moderate', 'low'];

function fromNpm(report) {
  const vulnerabilities = report.vulnerabilities ?? {};
  const advisoriesOf = (name, seen = new Set()) => {
    if (seen.has(name)) return [];
    seen.add(name);
    const found = [];
    for (const via of vulnerabilities[name]?.via ?? []) {
      if (typeof via === 'string') found.push(...advisoriesOf(via, seen));
      else if (Number.isInteger(via.source)) found.push(via.source);
    }
    return found;
  };
  return Object.entries(vulnerabilities).map(([name, entry]) => ({ package: name, severity: entry.severity, advisories: [...new Set(advisoriesOf(name))] }));
}

function fromAdvisories(report) {
  return Object.values(report.advisories ?? {}).map((advisory) => ({
    package: advisory.module_name,
    severity: advisory.severity,
    advisories: Number.isInteger(advisory.id) ? [advisory.id] : [],
  }));
}

function fromYarn(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const row = JSON.parse(line);
    if (row === null || typeof row !== 'object') throw new Error('not an audit line');
    if (row.children) {
      const id = Number(row.children.ID);
      rows.push({ package: row.value, severity: row.children.Severity, advisories: Number.isInteger(id) ? [id] : [] });
    } else if (row.type === 'auditAdvisory') {
      const found = row.data.advisory;
      rows.push({ package: found.module_name, severity: found.severity, advisories: Number.isInteger(found.id) ? [found.id] : [] });
    } else if (typeof row.type !== 'string' || !row.type.startsWith('audit')) {
      throw new Error('not an audit line');
    }
  }
  return rows;
}

/**
 * Reads a saved `audit --json` output into [{ package, severity, advisories }], or null when it is not an audit result.
 * kind 'npm' reads npm's report, 'pnpm' the advisories report, 'yarn' the line-by-line report of `yarn npm audit --json`.
 * A line of classic `yarn audit --json` is read too.
 */
export function parseAudit(text, kind = 'npm') {
  try {
    if (kind === 'yarn') return fromYarn(text);
    const report = JSON.parse(text);
    if (report === null || typeof report !== 'object' || report.error) return null;
    if (kind === 'pnpm') return report.advisories || report.metadata ? fromAdvisories(report) : null;
    return report.vulnerabilities ? fromNpm(report) : null;
  } catch {
    return null;
  }
}

/**
 * Audit: fails only on critical problems. `text` is the audit output, or null when the audit did not run.
 * Result: { ok, findings, critical: [{ package, advisories }], listed: { high, moderate, low } (package names, information only), message? }.
 * An unreadable or missing output fails with the could-not-check message; a silent pass would let a bad package in.
 */
export async function checkAudit(text, kind = 'npm', book) {
  const rows = text === null ? null : parseAudit(text, kind);
  if (rows === null) {
    return { ok: false, findings: [], critical: [], listed: { high: [], moderate: [], low: [] }, message: AUDIT_MESSAGES.couldNotCheck };
  }
  const critical = rows.filter((row) => row.severity === 'critical').map(({ package: name, advisories }) => ({ package: name, advisories }));
  const listed = Object.fromEntries(SEVERITIES.slice(1).map((level) => [level, rows.filter((row) => row.severity === level).map((row) => row.package)]));
  const { ok, findings } = await runRules({ auditCritical: critical.map((row) => row.package) }, ['WR-12'], book);
  return { ok, findings, critical, listed };
}

/** The lock file name of each package manager; the audit folder holds only this file and package.json. */
const AUDIT_LOCK_FILES = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock' };

const REGISTRY = 'https://registry.npmjs.org/';

/** The audit command. `flavor` is yarnFlavor's answer for a yarn lock file. */
export function auditCommand(kind, flavor = 'berry') {
  if (kind === 'pnpm') return { command: 'pnpm', args: ['audit', '--json', '--ignore-pnpmfile'] };
  if (kind === 'yarn') return flavor === 'classic' ? { command: 'yarn', args: ['audit', '--json'] } : { command: 'yarn', args: ['npm', 'audit', '--json'] };
  return { command: 'npm', args: ['audit', '--package-lock-only', '--json'] };
}

/** The environment of an audit: the real registry forced, no user config file read, nothing of ours. `home` is an empty folder. */
export function auditEnv(home) {
  return {
    PATH: process.env.PATH ?? '',
    HOME: home,
    CI: 'true',
    COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
    npm_config_registry: REGISTRY,
    npm_config_userconfig: '/dev/null',
    npm_config_globalconfig: '/dev/null',
    YARN_REGISTRY: REGISTRY,
    YARN_NPM_REGISTRY_SERVER: REGISTRY,
  };
}

/**
 * A fresh folder holding a copy of package.json and the lock file of `kind` from `dir`, and nothing else.
 * The audit runs there so a .npmrc, .yarnrc.yml, .pnpmfile.cjs or script of the author is never read.
 */
export function stageAuditFolder(dir, kind) {
  const staged = mkdtempSync(join(tmpdir(), 'audit-'));
  for (const name of ['package.json', AUDIT_LOCK_FILES[kind] ?? AUDIT_LOCK_FILES.npm]) {
    const source = join(dir, name);
    if (existsSync(source) && lstatSync(source).isFile()) copyFileSync(source, join(staged, name));
  }
  mkdirSync(join(staged, '.home'));
  return staged;
}

/**
 * The output text of a finished audit command, or null when it did not run to an answer.
 * Audit commands exit non-zero when they find problems, so only a non-zero exit with nothing on stdout counts as a failure
 * (yarn prints a network error to stderr and leaves stdout empty; a clean yarn audit is also empty but exits 0).
 */
export function auditOutput(output, code, signal) {
  if (signal) return null;
  if (output.trim() === '' && code !== 0) return null;
  return output;
}

/** Runs the audit command in `cwd` (a staged folder) and returns its output text, or null on a timeout, a failure with no output, or when it could not start. */
export function runAuditCommand(kind, { cwd, timeoutMs = 2 * 60 * 1000 }) {
  let flavor = 'berry';
  if (kind === 'yarn') {
    try {
      flavor = yarnFlavor(readFileSync(join(cwd, 'yarn.lock'), 'utf8')) ?? 'berry';
    } catch {
      flavor = 'berry';
    }
  }
  const { command, args } = auditCommand(kind, flavor);
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: auditEnv(join(cwd, '.home')), stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve(auditOutput(output, code, signal));
    });
  });
}

/** Audits the lock file in `dir`, in a clean folder; `kind` and `packages` are what the lock file rule returned, and a widget with no packages passes at once. `run` is replaceable for tests. */
export async function auditWidget({ dir, kind, packages = true, run = runAuditCommand, book }) {
  if (kind === null || !packages) return checkAudit('{"vulnerabilities":{}}', 'npm', book);
  const staged = stageAuditFolder(dir, kind);
  try {
    return checkAudit(await run(kind, { cwd: staged }), kind, book);
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}
