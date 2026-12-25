import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runDaily } from '../daily/upload.mjs';
import { verifyStore } from '../daily/verify.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');
const folders = [];

function makeStore(files = { 'clock/1.0.0.js': 'code one', 'clock/1.0.0.svg': '<svg/>', 'tools/2.0.0.js': 'code two', 'tools/2.0.0.svg': '<svg/>' }) {
  const dir = mkdtempSync(join(tmpdir(), 'daily-test-'));
  folders.push(dir);
  const widgets = [];
  for (const id of ['clock', 'tools']) {
    const version = id === 'clock' ? '1.0.0' : '2.0.0';
    const entry = { version, file: `${id}/${version}.js`, icon: `${id}/${version}.svg`, sha256: sha(files[`${id}/${version}.js`] ?? '') };
    widgets.push({ id, beta: entry, stable: null, versions: [{ version, file: entry.file, icon: entry.icon, sha256: entry.sha256 }] });
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  writeFileSync(join(dir, 'store.json'), JSON.stringify({ storeVersion: 1, widgets, withdraw: [], collections: [] }));
  return dir;
}

function listTree(dir, base = '') {
  return readdirSync(join(dir, base), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listTree(dir, `${base}${e.name}/`) : [`${base}${e.name}`]));
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('daily verify and upload', () => {
  it('one file whose sha256 differs from store.json stops the run before any upload; a store.json is uploaded last', async () => {
    const bad = makeStore();
    writeFileSync(join(bad, 'tools/2.0.0.js'), 'changed after the fact');
    const calls = [];
    await expect(runDaily({ storeDir: bad, uploadFolder: async (dir) => calls.push(listTree(dir)), maxBytes: 1000, log: () => {} })).rejects.toThrow(
      /tools\/2\.0\.0\.js does not match/,
    );
    expect(calls).toEqual([]);

    const good = makeStore();
    const sent = [];
    await runDaily({ storeDir: good, uploadFolder: async (dir) => sent.push(listTree(dir).sort()), maxBytes: 1000, log: () => {} });
    expect(sent).toEqual([['clock/1.0.0.js', 'clock/1.0.0.svg', 'tools/2.0.0.js', 'tools/2.0.0.svg'], ['store.json']]);
  });

  it('a failed first upload leaves store.json unsent', async () => {
    const dir = makeStore();
    const calls = [];
    const uploadFolder = async (staged) => {
      calls.push(listTree(staged));
      throw new Error('FTPS down');
    };
    await expect(runDaily({ storeDir: dir, uploadFolder, maxBytes: 1000, log: () => {} })).rejects.toThrow('FTPS down');
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain('store.json');
  });

  it('a listed file that is missing stops the whole run', () => {
    const dir = makeStore();
    rmSync(join(dir, 'clock/1.0.0.svg'));
    const result = verifyStore(dir, { maxBytes: 1000 });
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual(['clock/1.0.0.svg is listed in store.json but is missing.']);
  });

  it('a listed file larger than the cap stops the whole run and nothing is sent', async () => {
    const big = makeStore({ 'clock/1.0.0.js': 'x'.repeat(50), 'clock/1.0.0.svg': '<svg/>', 'tools/2.0.0.js': 'code two', 'tools/2.0.0.svg': '<svg/>' });
    const check = verifyStore(big, { maxBytes: 40 });
    expect(check.ok).toBe(false);
    expect(check.problems).toEqual(['clock/1.0.0.js is over the 40 byte cap but is listed in store.json.']);
    const sent = [];
    await expect(runDaily({ storeDir: big, uploadFolder: async (dir) => sent.push(dir), maxBytes: 40, log: () => {} })).rejects.toThrow(/over the 40 byte cap/);
    expect(sent).toEqual([]);
  });

  it('a file that is a link is refused', () => {
    const linked = makeStore();
    rmSync(join(linked, 'tools/2.0.0.svg'));
    writeFileSync(join(linked, 'elsewhere.txt'), 'x');
    symlinkSync(join(linked, 'elsewhere.txt'), join(linked, 'tools/2.0.0.svg'));
    expect(verifyStore(linked, { maxBytes: 1000 }).problems).toEqual(['tools/2.0.0.svg is not a regular file.']);
  });

  it('files the list does not name are reported and never staged', async () => {
    const dir = makeStore();
    writeFileSync(join(dir, 'built.json'), '{}');
    writeFileSync(join(dir, 'clock/9.9.9.js'), 'stray');
    const result = verifyStore(dir, { maxBytes: 1000 });
    expect(result.ok).toBe(true);
    expect(result.unlisted).toEqual(['built.json', 'clock/9.9.9.js']);
    const sent = [];
    await runDaily({ storeDir: dir, uploadFolder: async (d) => sent.push(listTree(d)), maxBytes: 1000, log: () => {} });
    expect(sent.flat()).not.toContain('built.json');
    expect(sent.flat()).not.toContain('clock/9.9.9.js');
  });

  it('a path that leaves the widget folders is refused', () => {
    const dir = makeStore();
    const store = JSON.parse(readFileSync(join(dir, 'store.json'), 'utf8'));
    store.widgets[0].versions[0].file = '../../etc/passwd';
    writeFileSync(join(dir, 'store.json'), JSON.stringify(store));
    expect(verifyStore(dir, { maxBytes: 1000 }).ok).toBe(false);
    expect(existsSync(join(dir, '../../etc/passwd.js'))).toBe(false);
  });

  it('with only store.json to send, only one upload runs', async () => {
    const dir = makeStore({});
    const store = JSON.parse(readFileSync(join(dir, 'store.json'), 'utf8'));
    writeFileSync(join(dir, 'store.json'), JSON.stringify({ ...store, widgets: [] }));
    const sent = [];
    await runDaily({ storeDir: dir, uploadFolder: async (d) => sent.push(listTree(d)), maxBytes: 1000, log: () => {} });
    expect(sent).toEqual([['store.json']]);
  });
});
