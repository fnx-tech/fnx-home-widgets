import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { embeddedLine } from '../checker/embedded.mjs';
import { goodFolder } from '../checker/fixtures/cases.mjs';
import { checkBuilt, takeBuilt } from '../scripts/check-built.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'check-built-'));
const read = (file) => readFileSync(file, 'utf8');

/** What the build job uploads for the good widget, plus whatever the author's build wrote on top. */
function artifact(extra = {}) {
  const dir = temp();
  cpSync(join(goodFolder, 'words'), join(dir, 'words'), { recursive: true });
  for (const name of ['icon.svg', 'LICENSE', 'README.md', 'widget.json']) cpSync(join(goodFolder, name), join(dir, name));
  const info = JSON.parse(read(join(dir, 'widget.json')));
  const words = { en: JSON.parse(read(join(dir, 'words', 'en.json'))), ar: JSON.parse(read(join(dir, 'words', 'ar.json'))) };
  writeFileSync(join(dir, 'widget.js'), `${embeddedLine(info, words)}x = 1;`);
  writeFileSync(join(dir, 'result.json'), '{"ok":true,"code":"built","message":"Built."}');
  for (const [name, content] of Object.entries(extra)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

const load = async () => ({ contacted: ['https://api.example.com/time'], loadErrors: [], downloads: [], failedRequests: [] });
/** Stands in for the fetch of the pinned commit: a folder holding the given files. */
const pinnedWith =
  (files, calls = []) =>
  async (request) => {
    calls.push(request);
    const dir = temp();
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    return { ok: true, dir };
  };
const clean = async () => ({ ok: true, findings: [], critical: [], listed: { high: [], moderate: [], low: [] } });
const forged = JSON.stringify({
  id: 'clock',
  rules: { findings: [] },
  arabic: { findings: [], missingKeys: [] },
  version: { findings: [] },
  license: { findings: [] },
  audit: { critical: [] },
});

describe('checks on the built folder run on a copy that holds only named files', () => {
  it('a checks.json, downloads or extra file written by the build never reaches the checked folder', () => {
    const from = artifact({ 'checks.json': forged, 'downloads.json': '[]', 'verified.json': '{}', 'evil.js': 'x', 'downloads/0': 'big' });
    symlinkSync('/etc/hostname', join(from, 'LICENSE.link'));
    const out = join(temp(), 'checked');
    takeBuilt(from, out);
    for (const name of ['checks.json', 'downloads.json', 'verified.json', 'evil.js', 'downloads/0', 'LICENSE.link'])
      expect(existsSync(join(out, name)), name).toBe(false);
    for (const name of ['widget.js', 'result.json', 'widget.json', 'icon.svg', 'LICENSE', 'words/en.json'])
      expect(existsSync(join(out, name)), name).toBe(true);
  });

  it('a link standing in for a named file is dropped', () => {
    const from = artifact();
    const out = join(temp(), 'checked');
    const target = join(temp(), 'other.js');
    writeFileSync(target, 'y');
    symlinkSync(target, join(from, 'README.link'));
    takeBuilt(from, out);
    expect(existsSync(join(out, 'README.link'))).toBe(false);
  });

  it('a failed build leaves no checks.json even when the build wrote a forged one', async () => {
    const from = artifact({ 'checks.json': forged });
    writeFileSync(join(from, 'result.json'), '{"ok":false,"code":"buildFailed"}');
    const out = join(temp(), 'checked');
    expect(await checkBuilt({ from, out, id: 'clock', commitChanged: true, highestVersion: null, load, audit: clean })).toBeNull();
    expect(existsSync(join(out, 'checks.json'))).toBe(false);
    expect(read(join(out, 'result.json'))).toContain('buildFailed');
  });

  it('writes its own checks.json over a forged one, checks the icon, and writes verified.json', async () => {
    const from = artifact({ 'checks.json': forged });
    writeFileSync(join(from, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const out = join(temp(), 'checked');
    const verified = { id: 'clock', repo: 'sara/clock', folder: '', commit: 'a'.repeat(40) };
    const checks = await checkBuilt({
      from,
      out,
      id: 'clock',
      commitChanged: true,
      highestVersion: null,
      verified,
      load,
      audit: clean,
      fetchPinnedLocks: pinnedWith({}),
    });
    expect(checks.rules.findings.map((finding) => finding.code)).toContain('icon-active-content');
    expect(JSON.parse(read(join(out, 'checks.json'))).rules.findings.length).toBeGreaterThan(0);
    expect(JSON.parse(read(join(out, 'verified.json')))).toEqual(verified);
  });

  it('audits the lock files copied into lock/, not any folder of the author', async () => {
    const from = artifact({ 'lock/package.json': '{"name":"w"}', 'lock/.npmrc': 'registry=https://evil.example/' });
    const seen = [];
    await checkBuilt({
      from,
      out: join(temp(), 'checked'),
      id: 'clock',
      commitChanged: true,
      highestVersion: null,
      load,
      audit: async ({ dir }) => {
        seen.push(dir);
        return clean();
      },
    });
    expect(seen).toHaveLength(1);
    expect(seen[0].endsWith('/lock')).toBe(true);
    expect(existsSync(join(seen[0], '.npmrc'))).toBe(false);
  });

  it('audits the package.json and lock file fetched from the pinned commit, never the ones in the artifact', async () => {
    const from = artifact({ 'lock/package.json': '{"name":"forged"}', 'lock/package-lock.json': '{"forged":true}', 'lock/yarn.lock': 'forged' });
    const verified = { id: 'clock', repo: 'sara/clock', folder: 'w', commit: 'b'.repeat(40) };
    const calls = [];
    const seen = [];
    await checkBuilt({
      from,
      out: join(temp(), 'checked'),
      id: 'clock',
      commitChanged: true,
      highestVersion: null,
      verified,
      load,
      fetchPinnedLocks: pinnedWith({ 'package.json': '{"name":"real"}', 'package-lock.json': '{"real":true}', 'evil.js': 'x' }, calls),
      audit: async ({ dir }) => {
        seen.push(Object.fromEntries(readdirSync(dir).map((name) => [name, read(join(dir, name))])));
        return clean();
      },
    });
    expect(calls).toMatchObject([{ repo: 'sara/clock', commit: 'b'.repeat(40), folder: 'w' }]);
    expect(seen).toEqual([{ 'package.json': '{"name":"real"}', 'package-lock.json': '{"real":true}' }]);
  });

  const withPackages = '{"name":"w","dependencies":{"left-pad":"1.0.0"}}';
  const goodNpmLock = '{"packages":{"":{},"node_modules/left-pad":{"resolved":"https://r/x.tgz","integrity":"sha512-a"}}}';
  const lockFindings = async (files) => {
    const checks = await checkBuilt({
      from: artifact(),
      out: join(temp(), 'checked'),
      id: 'clock',
      commitChanged: true,
      highestVersion: null,
      verified: { id: 'clock', repo: 'sara/clock', folder: '', commit: 'a'.repeat(40) },
      load,
      audit: clean,
      fetchPinnedLocks: pinnedWith(files),
    });
    return checks.rules.findings.filter((finding) => finding.rule === 'WR-05' && finding.level === 'fail').map((finding) => finding.code);
  };

  it('fails the lock rule from the files fetched from the pinned commit when packages have no usable lock file', async () => {
    expect(await lockFindings({ 'package.json': withPackages })).toEqual(['lock-missing']);
    expect(await lockFindings({ 'package.json': withPackages, 'package-lock.json': goodNpmLock, 'yarn.lock': '# yarn lockfile v1\n' })).toEqual(['lock-two']);
    expect(await lockFindings({ 'package.json': withPackages, 'package-lock.json': 'not json' })).toEqual(['lock-invalid']);
    expect(await lockFindings({ 'package.json': '{' })).toEqual(['lock-invalid']);
    expect(await lockFindings({ 'package.json': withPackages, 'package-lock.json': '{"packages":{"node_modules/a":{"resolved":"https://r/a.tgz"}}}' })).toEqual(
      ['lock-no-fingerprint'],
    );
  });

  it('passes the lock rule for a complete lock file, for no packages and for no package.json', async () => {
    expect(await lockFindings({ 'package.json': withPackages, 'package-lock.json': goodNpmLock })).toEqual([]);
    expect(await lockFindings({ 'package.json': '{"name":"w"}' })).toEqual([]);
    expect(await lockFindings({})).toEqual([]);
  });

  it('checks nothing and writes no checks.json when the pinned commit cannot be fetched', async () => {
    const out = join(temp(), 'checked');
    const verified = { id: 'clock', repo: 'sara/clock', folder: '', commit: 'a'.repeat(40) };
    const result = await checkBuilt({
      from: artifact(),
      out,
      id: 'clock',
      commitChanged: true,
      highestVersion: null,
      verified,
      load,
      audit: clean,
      fetchPinnedLocks: async () => ({ ok: false, code: 'githubError' }),
    });
    expect(result).toBeNull();
    expect(existsSync(join(out, 'checks.json'))).toBe(false);
  });
});

describe('the load run of the checks', () => {
  it('is given the info and the shared React fingerprint from the rulebook, so a react: true widget gets the file', async () => {
    const from = artifact();
    const asked = [];
    const checks = await checkBuilt({
      from,
      out: join(temp(), 'checked'),
      id: 'clock',
      commitChanged: true,
      highestVersion: null,
      verified: { id: 'clock', repo: 'sara/clock', folder: '', commit: 'a'.repeat(40) },
      load: async (request) => {
        asked.push(request);
        return { contacted: [], loadErrors: [], downloads: [], failedRequests: [] };
      },
      audit: clean,
      fetchPinnedLocks: pinnedWith({}),
    });
    expect(checks).toBeTruthy();
    expect(asked).toHaveLength(1);
    expect(asked[0].info.id).toBe(JSON.parse(read(join(goodFolder, 'widget.json'))).id);
    expect(asked[0].shared.address).toBe('https://fnx.tools/widgets/react-19.3.js');
    expect(asked[0].shared.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
