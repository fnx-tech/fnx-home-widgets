import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditCommand, auditEnv, auditOutput, auditWidget, checkAudit, parseAudit, stageAuditFolder } from '../../scripts/lib/checks/audit.mjs';

const real = (name) => readFileSync(new URL(`../fixtures/audit/${name}`, import.meta.url), 'utf8');
const npmReport = (vulnerabilities) => JSON.stringify({ auditReportVersion: 2, vulnerabilities });
const advisory = (source, severity) => ({ source, name: 'left-pad', title: 'bad', url: 'https://github.com/advisories/GHSA-x', severity });

const critical = npmReport({
  'left-pad': { name: 'left-pad', severity: 'critical', via: [advisory(1234, 'critical')], fixAvailable: false },
  wrapper: { name: 'wrapper', severity: 'critical', via: ['left-pad'], fixAvailable: false },
  lodash: { name: 'lodash', severity: 'high', via: [advisory(55, 'high')] },
});
const onlyHigh = npmReport({
  lodash: { name: 'lodash', severity: 'high', via: [advisory(55, 'high')] },
  minimist: { name: 'minimist', severity: 'moderate', via: [advisory(56, 'moderate')] },
  tiny: { name: 'tiny', severity: 'low', via: [advisory(57, 'low')] },
});

describe('audit check', () => {
  it('a saved audit result with one critical advisory fails and names the package and the advisory number', async () => {
    const result = await checkAudit(critical);
    expect(result.ok).toBe(false);
    expect(result.critical).toEqual([
      { package: 'left-pad', advisories: [1234] },
      { package: 'wrapper', advisories: [1234] },
    ]);
    expect(result.findings.map((finding) => finding.detail.package)).toEqual(['left-pad', 'wrapper']);
    expect(result.listed.high).toEqual(['lodash']);
  });

  it('one with only high, moderate and low advisories passes and lists them', async () => {
    const result = await checkAudit(onlyHigh);
    expect(result.ok).toBe(true);
    expect(result.critical).toEqual([]);
    expect(result.listed).toEqual({ high: ['lodash'], moderate: ['minimist'], low: ['tiny'] });
  });

  it('a clean audit passes', async () => {
    expect((await checkAudit(npmReport({}))).ok).toBe(true);
  });

  it('a registry that cannot be reached, or output that is not an audit, fails as could-not-check', async () => {
    for (const text of [JSON.stringify({ error: { code: 'ENOTFOUND', summary: 'request failed' } }), 'not json', '', null]) {
      const result = await checkAudit(text);
      expect(result.ok, String(text)).toBe(false);
      expect(result.message).toMatch(/Could not check/);
    }
  });

  it('reads the pnpm and yarn reports', async () => {
    const pnpm = JSON.stringify({ advisories: { 9: { id: 9, module_name: 'bad', severity: 'critical' } }, metadata: {} });
    expect(parseAudit(pnpm, 'pnpm')).toEqual([{ package: 'bad', severity: 'critical', advisories: [9] }]);
    const yarn = `${JSON.stringify({ value: 'bad', children: { ID: 77, Severity: 'critical' } })}\n`;
    expect((await checkAudit(yarn, 'yarn')).critical).toEqual([{ package: 'bad', advisories: [77] }]);
    expect((await checkAudit('', 'yarn')).ok).toBe(true);
  });

  it('a widget with no packages passes at once, without running anything', async () => {
    const run = () => {
      throw new Error('must not run');
    };
    expect((await auditWidget({ dir: '.', kind: null, run })).ok).toBe(true);
    expect((await auditWidget({ dir: '.', kind: 'npm', packages: false, run })).ok).toBe(true);
  });

  it('a widget with packages runs the audit for its lock file kind', async () => {
    const calls = [];
    const run = async (kind) => {
      calls.push(kind);
      return critical;
    };
    expect((await auditWidget({ dir: '.', kind: 'npm', run })).ok).toBe(false);
    expect(calls).toEqual(['npm']);
    expect((await auditWidget({ dir: '.', kind: 'npm', run: async () => null })).ok).toBe(false);
  });

  describe('real tool output', () => {
    const minimist = { package: 'minimist', advisories: [1097677] };

    it('pnpm: counts the critical advisory, lists the rest, and a clean report passes', async () => {
      const result = await checkAudit(real('pnpm-critical.json'), 'pnpm');
      expect(result.ok).toBe(false);
      expect(result.critical).toEqual([minimist]);
      expect(result.listed.high).toEqual(['lodash', 'lodash', 'lodash']);
      expect(result.listed.moderate).toEqual(['minimist', 'lodash', 'lodash']);
      expect((await checkAudit(real('pnpm-clean.json'), 'pnpm')).ok).toBe(true);
    });

    it('pnpm: a registry error is could-not-check, not a pass', async () => {
      const result = await checkAudit(real('pnpm-error.json'), 'pnpm');
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/Could not check/);
    });

    it('yarn berry: counts the critical advisory, ignores the rest', async () => {
      const result = await checkAudit(real('yarn-berry-critical.jsonl'), 'yarn');
      expect(result.ok).toBe(false);
      expect(result.critical).toEqual([minimist]);
      expect(result.listed.high).toEqual(['lodash', 'lodash', 'lodash']);
    });

    it('yarn berry: a deprecation notice is not critical, and a clean run (empty output) passes', async () => {
      expect((await checkAudit(real('yarn-berry-deprecation-only.jsonl'), 'yarn')).ok).toBe(true);
      expect((await checkAudit('', 'yarn')).ok).toBe(true);
    });

    it('yarn classic lines are read too', async () => {
      const result = await checkAudit(real('yarn-classic-critical.jsonl'), 'yarn');
      expect(result.critical).toEqual([minimist]);
      expect((await checkAudit(real('yarn-classic-clean.jsonl'), 'yarn')).ok).toBe(true);
    });

    it('yarn: output that is not audit lines is could-not-check', async () => {
      for (const text of ['Unknown Syntax Error', '{"unrelated":true}\n', '[1]\n']) {
        expect((await checkAudit(text, 'yarn')).ok, text).toBe(false);
      }
    });

    it('a command that fails with nothing on stdout (yarn network error) is not a pass; one that finds problems is read', () => {
      expect(auditOutput('', 1, null)).toBeNull();
      expect(auditOutput('  \n', 28, null)).toBeNull();
      expect(auditOutput('', 0, null)).toBe('');
      expect(auditOutput('x', 1, null)).toBe('x');
      expect(auditOutput('x', null, 'SIGKILL')).toBeNull();
    });
  });
});

describe('audit in a clean folder', () => {
  const hostile = () => {
    const dir = mkdtempSync(join(tmpdir(), 'author-'));
    for (const name of ['package.json', 'package-lock.json', 'yarn.lock', '.npmrc', '.yarnrc.yml', '.pnpmfile.cjs', 'evil.js'])
      writeFileSync(join(dir, name), '{}');
    return dir;
  };

  it('stages only package.json and the one lock file, never an author rc file or pnpmfile', () => {
    const staged = stageAuditFolder(hostile(), 'npm');
    expect(
      readdirSync(staged)
        .filter((name) => name !== '.home')
        .sort(),
    ).toEqual(['package-lock.json', 'package.json']);
    expect(existsSync(join(staged, '.npmrc'))).toBe(false);
    expect(readdirSync(stageAuditFolder(hostile(), 'yarn')).sort()).toEqual(['.home', 'package.json', 'yarn.lock']);
  });

  it('runs the command in the staged folder, not in the author folder', async () => {
    const author = hostile();
    let seen = null;
    await auditWidget({
      dir: author,
      kind: 'npm',
      run: async (_kind, { cwd }) => {
        seen = { cwd, files: readdirSync(cwd).sort() };
        return '{"vulnerabilities":{}}';
      },
    });
    expect(seen.cwd).not.toBe(author);
    expect(seen.files).not.toContain('.npmrc');
  });

  it('forces the registry and reads no user config, and pnpm ignores its pnpmfile', () => {
    const env = auditEnv('/home/x');
    expect(env.npm_config_registry).toBe('https://registry.npmjs.org/');
    expect(env.npm_config_userconfig).toBe('/dev/null');
    expect(env.YARN_NPM_REGISTRY_SERVER).toBe('https://registry.npmjs.org/');
    expect(env.HOME).toBe('/home/x');
    expect(auditCommand('pnpm').args).toContain('--ignore-pnpmfile');
  });

  it('uses the classic yarn command for a yarn 1 lock file and the berry command for the rest', () => {
    expect(auditCommand('yarn', 'classic').args).toEqual(['audit', '--json']);
    expect(auditCommand('yarn', 'berry').args).toEqual(['npm', 'audit', '--json']);
  });
});
