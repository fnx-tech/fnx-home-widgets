import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveToolsDir } from '../daily/upload.mjs';

const folders = [];
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('resolveToolsDir', () => {
  it('prefers --tools over FNX_TOOLS_DIR', () => {
    expect(resolveToolsDir(['--tools', '/a/tools'], { FNX_TOOLS_DIR: '/b/other' })).toBe(resolve('/a/tools'));
  });

  it('uses FNX_TOOLS_DIR when --tools is absent', () => {
    expect(resolveToolsDir([], { FNX_TOOLS_DIR: '/b/other' })).toBe(resolve('/b/other'));
  });

  it('throws a clear error when neither is set', () => {
    expect(() => resolveToolsDir([], {})).toThrow(/Pass --tools <folder> or set FNX_TOOLS_DIR/);
  });
});

describe('skipWithoutSharedBrowser', () => {
  it('prints the skip message and exits 0 when the shared browser file is missing', () => {
    const home = mkdtempSync(join(tmpdir(), 'no-browser-'));
    folders.push(home);
    const module = fileURLToPath(new URL('../scripts/proof/shared-tab.mjs', import.meta.url));
    const code = `import(${JSON.stringify(module)}).then((m) => { m.skipWithoutSharedBrowser(); console.log('NOT-SKIPPED'); });`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('Skipped: these proof scripts are maintainer-only');
    expect(run.stdout).not.toContain('NOT-SKIPPED');
  });
});
