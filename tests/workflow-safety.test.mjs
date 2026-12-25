import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = join(import.meta.dirname, '..');
const workflowsDir = join(root, '.github', 'workflows');
const fixturesDir = join(import.meta.dirname, 'fixtures', 'workflows');

// The only jobs allowed to hold a write permission. Changed only by the owner.
const TRUSTED_WRITE_JOBS = ['publish', 'preview', 'merge', 'withdraw', 'label'];

const PINNED = /^[^\s@]+@[0-9a-f]{40}$/;
const PR_CODE = /github\.event\.pull_request\.(head|merge_commit_sha)|github\.head_ref|refs\/pull\//;
const NPM_INSTALL = /\bnpm\s+(install|i|ci)\b/;

const hasWrite = (permissions) => {
  if (permissions === 'write-all') return true;
  if (permissions && typeof permissions === 'object') return Object.values(permissions).includes('write');
  return false;
};

const isTrusted = (jobId) => TRUSTED_WRITE_JOBS.some((name) => jobId === name || jobId.startsWith(`${name}-`));

const eventNames = (on) => {
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on;
  if (on && typeof on === 'object') return Object.keys(on);
  return [];
};

const npmSegments = (run) =>
  run
    .replace(/\\\r?\n/g, ' ')
    .split(/\r?\n|&&|\|\||;|\|/)
    .filter((segment) => NPM_INSTALL.test(segment));

/** Returns the list of safety problems in one workflow's text, each as { code, where }. */
function checkWorkflow(text) {
  const problems = [];
  const add = (code, where) => problems.push({ code, where });
  const doc = parse(text) ?? {};

  if (/\$\{\{[^}]*\bsecrets\b/.test(text)) add('secrets', 'file');

  const events = eventNames(doc.on);
  if (events.includes('pull_request')) add('pull-request-event', 'on');

  if (doc.permissions === undefined) add('no-permissions', 'top level');
  else if (hasWrite(doc.permissions)) add('write-permission', 'top level');

  for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
    const where = `job ${jobId}`;
    if (typeof job.uses === 'string' && !PINNED.test(job.uses)) add('unpinned', where);
    if (job.uses === undefined && job['timeout-minutes'] === undefined) add('no-timeout', where);

    if (hasWrite(job.permissions) && !isTrusted(jobId)) add('write-permission', where);

    const isBuild = jobId.startsWith('build') || String(job.name ?? '').startsWith('build');
    if (isBuild) {
      const empty = job.permissions && typeof job.permissions === 'object' && Object.keys(job.permissions).length === 0;
      if (!empty) add('build-permissions', where);
    }

    for (const step of job.steps ?? []) {
      if (typeof step.uses === 'string') {
        if (!PINNED.test(step.uses)) add('unpinned', where);
        if (step.uses.startsWith('actions/checkout@') && events.includes('pull_request_target')) {
          const inputs = step.with ?? {};
          if (PR_CODE.test(String(inputs.ref ?? ''))) add('head-checkout', where);
          const repository = inputs.repository === undefined ? null : String(inputs.repository).trim();
          if (repository !== null && !/^\$\{\{\s*github\.repository\s*\}\}$/.test(repository)) add('head-checkout', where);
        }
      }
      if (typeof step.run === 'string') {
        if (npmSegments(step.run).some((segment) => !segment.includes('--ignore-scripts'))) add('npm-scripts', where);
        if (events.includes('pull_request_target')) {
          if (/\.\.\//.test(step.run)) add('outside-run', where);
          if (/\bgit\s+(checkout|fetch|clone|switch|merge|pull)\b/.test(step.run) && PR_CODE.test(step.run)) add('head-checkout', where);
        }
      }
    }
  }
  return problems;
}

const planted = {
  secrets: 'secrets',
  'head-checkout': 'head-checkout',
  'head-checkout-repo': 'head-checkout',
  'outside-run': 'outside-run',
  'no-permissions': 'no-permissions',
  'write-permission': 'write-permission',
  'build-permissions': 'build-permissions',
  unpinned: 'unpinned',
  'pull-request-event': 'pull-request-event',
  'no-timeout': 'no-timeout',
  'npm-scripts': 'npm-scripts',
};

describe('workflow safety rules', () => {
  it('reports no problem in the fixture that obeys every rule', () => {
    expect(checkWorkflow(readFileSync(join(fixturesDir, 'good.yml'), 'utf8'))).toEqual([]);
  });

  for (const [fixture, code] of Object.entries(planted)) {
    it(`reports exactly "${code}" for the planted fault ${fixture}`, () => {
      const problems = checkWorkflow(readFileSync(join(fixturesDir, `${fixture}.yml`), 'utf8'));
      expect([...new Set(problems.map((problem) => problem.code))]).toEqual([code]);
    });
  }

  it('reports a write permission at the top of the file', () => {
    const text = 'on:\n  pull_request_target:\npermissions: write-all\njobs:\n  read:\n    timeout-minutes: 5\n    steps:\n      - run: echo hi\n';
    expect(checkWorkflow(text).map((problem) => problem.code)).toContain('write-permission');
  });

  it('lets a trusted job hold a write permission and no other job', () => {
    const job = (id) =>
      `on:\n  pull_request_target:\npermissions:\n  contents: read\njobs:\n  ${id}:\n    timeout-minutes: 5\n    permissions:\n      contents: write\n    steps:\n      - run: echo hi\n`;
    expect(checkWorkflow(job('publish'))).toEqual([]);
    expect(checkWorkflow(job('publish-store'))).toEqual([]);
    expect(checkWorkflow(job('publisher')).map((problem) => problem.code)).toEqual(['write-permission']);
  });

  it('every real workflow in .github/workflows reports no problem', () => {
    if (!existsSync(workflowsDir)) return;
    const files = readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name));
    for (const name of files) {
      const problems = checkWorkflow(readFileSync(join(workflowsDir, name), 'utf8'));
      expect({ name, problems }).toEqual({ name, problems: [] });
    }
  });
});
