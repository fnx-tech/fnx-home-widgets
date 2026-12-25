import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { embeddedLine, withoutEmbedded } from '../checker/embedded.mjs';
import { goodFolder } from '../checker/fixtures/cases.mjs';
import { maxFileBytes } from '../daily/upload.mjs';
import { MAX_TRIED, parseTried, planBuilds, planNext, publishStore, readPointers, verifiedIds } from '../scripts/publish-store.mjs';

const commitA = 'a'.repeat(40);
const commitB = 'b'.repeat(40);
const temp = () => mkdtempSync(join(tmpdir(), 'publish-'));
const json = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const read = (file) => readFileSync(file, 'utf8');

/** A `main` checkout with one pointer per [id, commit]. */
function mainFolder(pointers, { stable = {}, withdraw = [] } = {}) {
  const dir = temp();
  mkdirSync(join(dir, 'widgets'));
  for (const [id, commit] of pointers) json(join(dir, 'widgets', `${id}.json`), { repo: `sara/${id}`, commit });
  json(join(dir, 'stable.json'), stable);
  json(join(dir, 'withdraw.json'), withdraw);
  json(join(dir, 'collections.json'), []);
  json(join(dir, 'reserved-ids.json'), []);
  return dir;
}

const passing = {
  rules: { findings: [] },
  arabic: { findings: [], missingKeys: [] },
  version: { findings: [] },
  license: { findings: [] },
  audit: { couldNotCheck: false, critical: [], listed: { high: [], moderate: [], low: [] } },
};

/** One checked artifact folder `checked-<id>` as the verify job leaves it. */
function artifact(
  builtDir,
  id,
  { version = '1.0.0', code = 'x = 1;', result = { ok: true, code: 'built' }, commit = commitA, checks = passing, verified = {} } = {},
) {
  const dir = join(builtDir, `checked-${id}`);
  mkdirSync(dir, { recursive: true });
  cpSync(join(goodFolder, 'words'), join(dir, 'words'), { recursive: true });
  cpSync(join(goodFolder, 'icon.svg'), join(dir, 'icon.svg'));
  const info = JSON.parse(read(join(goodFolder, 'widget.json')));
  const published = { ...info, id, version };
  const words = { en: JSON.parse(read(join(dir, 'words', 'en.json'))), ar: JSON.parse(read(join(dir, 'words', 'ar.json'))) };
  json(join(dir, 'widget.json'), published);
  writeFileSync(join(dir, 'widget.js'), embeddedLine(published, words) + code);
  json(join(dir, 'result.json'), result);
  json(join(dir, 'verified.json'), { id, repo: `sara/${id}`, folder: '', commit, ...verified });
  json(join(dir, 'checks.json'), { id, ...checks });
}

describe('publishing to the store branch', () => {
  it('a second publish of an already built id and version writes nothing, and an old version stays after a new one is built', async () => {
    const main = mainFolder([['clock', commitA]]);
    const store = temp();
    const built = temp();
    artifact(built, 'clock', { version: '1.0.0', code: 'one();' });

    const first = await publishStore({ mainDir: main, storeDir: store, builtDir: built });
    expect(first.changed).toBe(true);
    expect(first.written).toEqual([{ id: 'clock', version: '1.0.0', files: true, sha256: expect.any(String) }]);
    expect(withoutEmbedded(read(join(store, 'clock', '1.0.0.js')))).toBe('one();');
    expect(existsSync(join(store, 'clock', '1.0.0.svg'))).toBe(true);

    const second = await publishStore({ mainDir: main, storeDir: store, builtDir: built });
    expect(second.changed).toBe(false);
    expect(second.written).toEqual([]);

    json(join(main, 'widgets', 'clock.json'), { repo: 'sara/clock', commit: commitB });
    const newer = temp();
    artifact(newer, 'clock', { version: '1.1.0', code: 'two();', commit: commitB });
    const third = await publishStore({ mainDir: main, storeDir: store, builtDir: newer });
    expect(third.written).toEqual([{ id: 'clock', version: '1.1.0', files: true, sha256: expect.any(String) }]);
    expect(withoutEmbedded(read(join(store, 'clock', '1.0.0.js')))).toBe('one();');
    expect(withoutEmbedded(read(join(store, 'clock', '1.1.0.js')))).toBe('two();');
    const listed = JSON.parse(read(join(store, 'store.json'))).widgets[0];
    expect(listed.versions.map((entry) => entry.version)).toEqual(['1.0.0', '1.1.0']);
    expect(listed.beta.version).toBe('1.1.0');
    expect(listed.owner).toBe('sara');
  });

  it('a changed stable list rewrites store.json without a build', async () => {
    const main = mainFolder([['clock', commitA]]);
    const store = temp();
    const built = temp();
    artifact(built, 'clock');
    await publishStore({ mainDir: main, storeDir: store, builtDir: built });
    expect(JSON.parse(read(join(store, 'store.json'))).widgets[0].stable).toBeNull();

    json(join(main, 'stable.json'), { clock: '1.0.0' });
    const result = await publishStore({ mainDir: main, storeDir: store, builtDir: temp() });
    expect(result.changed).toBe(true);
    expect(result.written).toEqual([]);
    expect(JSON.parse(read(join(store, 'store.json'))).widgets[0].stable.version).toBe('1.0.0');
  });

  it('a withdraw entry rewrites store.json and keeps the old files on the branch', async () => {
    const main = mainFolder([['clock', commitA]]);
    const store = temp();
    const built = temp();
    artifact(built, 'clock');
    await publishStore({ mainDir: main, storeDir: store, builtDir: built });

    json(join(main, 'withdraw.json'), [{ id: 'clock', reason: 'gone' }]);
    await publishStore({ mainDir: main, storeDir: store, builtDir: temp() });
    const text = JSON.parse(read(join(store, 'store.json')));
    expect(text.widgets).toEqual([]);
    expect(text.withdraw).toEqual([{ id: 'clock', reason: 'gone' }]);
    expect(existsSync(join(store, 'clock', '1.0.0.js'))).toBe(true);
  });

  it('refuses an author reusing a version with different bytes and leaves the first file as it was', async () => {
    const main = mainFolder([['clock', commitA]]);
    const store = temp();
    const built = temp();
    artifact(built, 'clock', { code: 'one();' });
    await publishStore({ mainDir: main, storeDir: store, builtDir: built });

    json(join(main, 'widgets', 'clock.json'), { repo: 'sara/clock', commit: commitB });
    const reused = temp();
    artifact(reused, 'clock', { code: 'other();', commit: commitB });
    const result = await publishStore({ mainDir: main, storeDir: store, builtDir: reused });
    expect(result.refused).toEqual([{ id: 'clock', version: '1.0.0', reason: 'version-reused' }]);
    expect(withoutEmbedded(read(join(store, 'clock', '1.0.0.js')))).toBe('one();');
  });

  it('skips a failed build and a widget that breaks a rule, and publishes the others', async () => {
    const main = mainFolder([
      ['clock', commitA],
      ['broken', commitA],
      ['gone', commitA],
    ]);
    const store = temp();
    const built = temp();
    artifact(built, 'clock');
    artifact(built, 'broken');
    const info = JSON.parse(read(join(built, 'checked-broken', 'widget.json')));
    json(join(built, 'checked-broken', 'widget.json'), { ...info, sizes: 'big' });
    artifact(built, 'gone', { result: { ok: false, code: 'commitMissing', message: 'x' } });

    const result = await publishStore({ mainDir: main, storeDir: store, builtDir: built });
    expect(result.written.map((entry) => entry.id)).toEqual(['clock']);
    expect(result.skipped).toEqual([
      { id: 'broken', reason: 'rules', rules: expect.arrayContaining(['WR-01']) },
      { id: 'gone', reason: 'build-failed', code: 'commitMissing' },
    ]);
    expect(existsSync(join(store, 'broken'))).toBe(false);
  });

  it('refuses to write store.json when the lists disagree with the branch', async () => {
    const main = mainFolder([['clock', commitA]], { stable: { clock: '9.9.9' } });
    const store = temp();
    const result = await publishStore({ mainDir: main, storeDir: store, builtDir: temp() });
    expect(result.problems.map((problem) => problem.code)).toContain('stable-not-built');
    expect(existsSync(join(store, 'store.json'))).toBe(false);
  });

  it('plans a build only for a pinned commit with no built version', async () => {
    const main = mainFolder([
      ['clock', commitA],
      ['tools', commitA],
    ]);
    const record = { clock: { '1.0.0': { commits: [commitA], sha256: 'x', widget: {} } } };
    expect(planBuilds(readPointers(main), record)).toEqual([{ id: 'tools', repo: 'sara/tools', commit: commitA, folder: '' }]);
  });

  it('plans a build again when only the repo or the folder of a pointer changed', () => {
    const main = mainFolder([['clock', commitA]]);
    const sources = (source) => ({ clock: { '1.0.0': { commits: [commitA], sources: [source], sha256: 'x', widget: {} } } });
    const pointers = readPointers(main);
    expect(planBuilds(pointers, sources({ repo: 'sara/clock', folder: '', commit: commitA }))).toEqual([]);
    expect(planBuilds(pointers, sources({ repo: 'mallory/clock', folder: '', commit: commitA }))).toHaveLength(1);
    expect(planBuilds(pointers, sources({ repo: 'sara/clock', folder: 'other', commit: commitA }))).toHaveLength(1);
  });

  it('publishes only the artifacts its plan asked for: another commit, another id or an id inside the file that differs is skipped', async () => {
    const main = mainFolder([
      ['clock', commitA],
      ['tools', commitA],
      ['notes', commitA],
    ]);
    const store = temp();
    const built = temp();
    artifact(built, 'clock', { commit: commitB });
    artifact(built, 'tools', { verified: { repo: 'mallory/tools' } });
    artifact(built, 'notes');
    const info = JSON.parse(read(join(built, 'checked-notes', 'widget.json')));
    json(join(built, 'checked-notes', 'widget.json'), { ...info, id: 'other' });
    mkdirSync(join(built, 'checked-stranger'));
    const result = await publishStore({ mainDir: main, storeDir: store, builtDir: built });
    expect(result.written).toEqual([]);
    expect(result.skipped).toEqual([
      { id: 'clock', reason: 'not-planned' },
      { id: 'notes', reason: 'id-mismatch' },
      { id: 'tools', reason: 'not-planned' },
    ]);
    expect(existsSync(join(store, 'stranger'))).toBe(false);
  });

  it('skips a widget whose store build fails a check or has an unsafe icon, and logs which', async () => {
    const main = mainFolder([
      ['clock', commitA],
      ['tools', commitA],
      ['notes', commitA],
    ]);
    const store = temp();
    const built = temp();
    artifact(built, 'clock', { checks: { ...passing, rules: { findings: [{ rule: 'WR-08', level: 'fail', code: 'load-error', detail: {} }] } } });
    artifact(built, 'tools', { checks: { ...passing, audit: { couldNotCheck: false, critical: [{ package: 'x', advisories: [1] }], listed: {} } } });
    artifact(built, 'notes');
    writeFileSync(join(built, 'checked-notes', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const result = await publishStore({ mainDir: main, storeDir: store, builtDir: built });
    expect(result.written).toEqual([]);
    expect(result.skipped).toEqual([
      { id: 'clock', reason: 'checks', failed: ['rules'] },
      { id: 'notes', reason: 'icon-unsafe' },
      { id: 'tools', reason: 'checks', failed: ['audit'] },
    ]);
    expect(existsSync(join(store, 'notes', '1.0.0.svg'))).toBe(false);
  });

  it('refuses a built file over the one raw cap that the daily upload also uses', async () => {
    const main = mainFolder([['clock', commitA]]);
    const built = temp();
    artifact(built, 'clock', { code: 'x'.repeat(maxFileBytes() + 1) });
    const result = await publishStore({ mainDir: main, storeDir: temp(), builtDir: built });
    expect(result.written).toEqual([]);
    expect(result.skipped[0]).toMatchObject({ id: 'clock', reason: 'files-missing' });
    expect(maxFileBytes()).toBe(5242880);
  });
});

describe('the id of the verified artifact', () => {
  it('takes only the checked-id output and only plain digits', () => {
    expect(verifiedIds({ 'checked-id': '123' })).toBe('123');
    expect(verifiedIds({ 'checked-id': '' })).toBe('');
    expect(verifiedIds({ 'checked-id': '12; rm' })).toBe('');
    expect(verifiedIds({ 'checked-clock': '123', 'built-id': '9' })).toBe('');
    expect(verifiedIds(undefined)).toBe('');
  });
});

describe('one widget per run', () => {
  const ids = ['clock', 'notes', 'tools'];
  const main = () => mainFolder(ids.map((id) => [id, commitA]));
  const plan = (...args) => planNext(readPointers(main()), ...args);

  it('picks the first widget that needs a build, says more wait, and hands on the tried list', () => {
    expect(plan({})).toMatchObject({ next: { id: 'clock' }, more: true, tried: ['clock'] });
    expect(plan({}, ['clock'])).toMatchObject({ next: { id: 'notes' }, more: true, tried: ['clock', 'notes'] });
    expect(plan({}, ['clock', 'notes'])).toMatchObject({ next: { id: 'tools' }, more: false, tried: ['clock', 'notes', 'tools'] });
    expect(plan({}, ids)).toEqual({ next: null, more: false, tried: ids });
  });

  it('skips a widget already built and a widget already tried, so a failing one never loops', () => {
    const record = { clock: { '1.0.0': { commits: [commitA], sha256: 'x', widget: {} } } };
    expect(plan(record, ['notes'])).toMatchObject({ next: { id: 'tools' }, more: false });
  });

  it('accepts a tried list only of plain ids, at most the bound', () => {
    expect(parseTried('')).toEqual([]);
    expect(parseTried(undefined)).toEqual([]);
    expect(parseTried('clock,notes')).toEqual(['clock', 'notes']);
    for (const bad of ['Clock', 'a,,b', 'a b', 'a;b', ',a', '../x', 'a\nb']) expect(parseTried(bad), bad).toBeNull();
    const many = Array.from({ length: MAX_TRIED + 1 }, (_, index) => `w${index}`).join(',');
    expect(parseTried(many)).toBeNull();
    expect(parseTried(many.split(',').slice(0, MAX_TRIED).join(','))).toHaveLength(MAX_TRIED);
  });

  it('the plan command prints plain output lines and refuses a bad tried list', () => {
    const script = join(import.meta.dirname, '..', 'scripts', 'publish-store.mjs');
    const folder = main();
    const ok = spawnSync('node', [script, 'plan', '--main', folder, '--tried', 'clock'], { encoding: 'utf8' });
    expect(ok.stdout.trim().split('\n')).toEqual(['id=notes', 'repo=sara/notes', `commit=${commitA}`, 'folder=', 'more=true', 'tried=clock,notes']);
    const done = spawnSync('node', [script, 'plan', '--main', folder, '--tried', ids.join(',')], { encoding: 'utf8' });
    expect(done.stdout.trim().split('\n')[0]).toBe('id=');
    const bad = spawnSync('node', [script, 'plan', '--main', folder, '--tried', 'Bad;id'], { encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toBe('');
  });
});
