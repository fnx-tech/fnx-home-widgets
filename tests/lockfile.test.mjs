import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copyLockFiles, inspectLockfile, installCommand, installPackages, LOCK_MESSAGES, yarnFlavor } from '../scripts/lib/lockfile.mjs';

function widget(files) {
  const dir = mkdtempSync(join(tmpdir(), 'lock-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  return dir;
}

const withPackages = { name: 'w', dependencies: { left: '1.0.0' } };
const goodLock = {
  lockfileVersion: 3,
  packages: { '': {}, 'node_modules/left': { version: '1.0.0', resolved: 'https://registry.npmjs.org/left/-/left-1.0.0.tgz', integrity: 'sha512-abc' } },
};

describe('lock file rule', () => {
  it('a widget listing packages and no lock file fails with the lock file message; one with a lock file passes', () => {
    const missing = inspectLockfile(widget({ 'package.json': withPackages }));
    expect(missing).toMatchObject({ ok: false, code: 'noLockfile', message: LOCK_MESSAGES.noLockfile });
    expect(inspectLockfile(widget({ 'package.json': withPackages, 'package-lock.json': goodLock }))).toEqual({ ok: true, kind: 'npm', packages: true });
  });

  it('dev dependencies count as packages', () => {
    expect(inspectLockfile(widget({ 'package.json': { devDependencies: { x: '1.0.0' } } })).code).toBe('noLockfile');
  });

  it('a widget with no package.json, or with no packages listed, needs no lock file', () => {
    expect(inspectLockfile(widget({}))).toEqual({ ok: true, kind: null, packages: false });
    expect(inspectLockfile(widget({ 'package.json': { name: 'w', scripts: { build: 'x' }, dependencies: {} } }))).toEqual({
      ok: true,
      kind: null,
      packages: false,
    });
  });

  it('two lock files fail with their own message', () => {
    const dir = widget({ 'package.json': withPackages, 'package-lock.json': goodLock, 'yarn.lock': '# yarn' });
    expect(inspectLockfile(dir).code).toBe('twoLockfiles');
  });

  it('an npm lock file with a package that has no fingerprint fails', () => {
    const lock = {
      lockfileVersion: 3,
      packages: { '': {}, 'node_modules/left': { version: '1.0.0', resolved: 'https://registry.npmjs.org/left/-/left-1.0.0.tgz' } },
    };
    expect(inspectLockfile(widget({ 'package.json': withPackages, 'package-lock.json': lock })).code).toBe('noFingerprints');
    const old = { lockfileVersion: 1, dependencies: { left: { version: '1.0.0', resolved: 'https://registry.npmjs.org/left/-/left-1.0.0.tgz' } } };
    expect(inspectLockfile(widget({ 'package.json': withPackages, 'package-lock.json': old })).code).toBe('noFingerprints');
  });

  it('an npm lock file that is not JSON, or a package.json that is not JSON, fails', () => {
    expect(inspectLockfile(widget({ 'package.json': withPackages, 'package-lock.json': '{' })).code).toBe('lockfileInvalid');
    expect(inspectLockfile(widget({ 'package.json': '{' })).code).toBe('packageJsonInvalid');
  });

  it('the install uses exactly the lock file with package scripts off, for each package manager', () => {
    expect(installCommand('npm')).toMatchObject({ command: 'npm', args: expect.arrayContaining(['ci', '--ignore-scripts']) });
    expect(installCommand('pnpm').args).toEqual(['install', '--frozen-lockfile', '--ignore-scripts']);
    expect(installCommand('yarn', 'berry').args).toEqual(expect.arrayContaining(['install', '--immutable']));
    expect(installCommand('yarn', 'classic').args).toEqual(['install', '--frozen-lockfile', '--ignore-scripts']);
  });

  it('a failed frozen install reports the fixed message, never the tool output; a timeout has its own message', async () => {
    const failed = await installPackages('/x', 'npm', { run: async () => ({ code: 1, timedOut: false }) });
    expect(failed).toEqual({ ok: false, code: 'installFailed', message: LOCK_MESSAGES.installFailed });
    const slow = await installPackages('/x', 'npm', { run: async () => ({ code: -1, timedOut: true }) });
    expect(slow.code).toBe('installTimeout');
    expect(await installPackages('/x', 'npm', { run: async () => ({ code: 0, timedOut: false }) })).toEqual({ ok: true });
  });
});

const lockFixtures = join(import.meta.dirname, 'fixtures', 'locks');
const copyOf = (name) => {
  const dir = mkdtempSync(join(tmpdir(), 'lock-'));
  cpSync(join(lockFixtures, name), dir, { recursive: true });
  return dir;
};
const editLock = (dir, file, change) => writeFileSync(join(dir, file), change(readFileSync(join(dir, file), 'utf8')));

describe('lock files of yarn 1, yarn 2+ and pnpm, written by the real tools', () => {
  it('tells the two yarn lock file kinds apart', () => {
    expect(yarnFlavor(readFileSync(join(lockFixtures, 'yarn-classic', 'yarn.lock'), 'utf8'))).toBe('classic');
    expect(yarnFlavor(readFileSync(join(lockFixtures, 'yarn-berry', 'yarn.lock'), 'utf8'))).toBe('berry');
    expect(yarnFlavor('hello')).toBeNull();
  });

  it('a classic yarn install uses the frozen-lockfile command and a berry one the immutable command', async () => {
    const seen = [];
    const run = async (command, args) => {
      seen.push([command, ...args]);
      return { code: 0, timedOut: false };
    };
    await installPackages(copyOf('yarn-classic'), 'yarn', { run });
    await installPackages(copyOf('yarn-berry'), 'yarn', { run });
    expect(seen).toEqual([
      ['yarn', 'install', '--frozen-lockfile', '--ignore-scripts'],
      ['yarn', 'install', '--immutable', '--mode=skip-build'],
    ]);
  });

  it('the lock files the real tools wrote pass', () => {
    expect(inspectLockfile(copyOf('yarn-classic'))).toEqual({ ok: true, kind: 'yarn', packages: true });
    expect(inspectLockfile(copyOf('yarn-berry'))).toEqual({ ok: true, kind: 'yarn', packages: true });
    expect(inspectLockfile(copyOf('pnpm'))).toEqual({ ok: true, kind: 'pnpm', packages: true });
  });

  it('a yarn 1 package without integrity, a yarn 2+ package without checksum and a pnpm package without integrity all fail', () => {
    const classic = copyOf('yarn-classic');
    editLock(classic, 'yarn.lock', (text) => text.replace(/\n\s+integrity .*/, ''));
    expect(inspectLockfile(classic).code).toBe('noFingerprints');
    const berry = copyOf('yarn-berry');
    editLock(berry, 'yarn.lock', (text) => text.replace(/\n\s+checksum: .*/, ''));
    expect(inspectLockfile(berry).code).toBe('noFingerprints');
    const pnpm = copyOf('pnpm');
    editLock(pnpm, 'pnpm-lock.yaml', (text) => text.replace(/integrity: [^}]*/, 'tarball: https://example.com/x.tgz'));
    expect(inspectLockfile(pnpm).code).toBe('noFingerprints');
  });

  it('a yarn.lock that is neither kind fails as unreadable', () => {
    const dir = copyOf('yarn-classic');
    writeFileSync(join(dir, 'yarn.lock'), 'not a lock file\n');
    expect(inspectLockfile(dir).code).toBe('lockfileInvalid');
  });

  it('peer dependencies count as packages', () => {
    expect(inspectLockfile(widget({ 'package.json': { peerDependencies: { x: '1.0.0' } } })).code).toBe('noLockfile');
  });
});

describe('lock files carried as data', () => {
  it('copies only package.json and the lock files, never an rc file, a script or a link', () => {
    const from = widget({ 'package.json': withPackages, 'package-lock.json': goodLock, '.npmrc': 'registry=x', 'build.js': 'x', '.pnpmfile.cjs': 'x' });
    symlinkSync(join(from, 'build.js'), join(from, 'yarn.lock'));
    const to = join(mkdtempSync(join(tmpdir(), 'lock-to-')), 'lock');
    copyLockFiles(from, to);
    expect(readdirSync(to).sort()).toEqual(['package-lock.json', 'package.json']);
    expect(existsSync(join(to, 'yarn.lock'))).toBe(false);
  });
});
