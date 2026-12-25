import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readEmbedded } from '../checker/embedded.mjs';
import { BUILD_MESSAGES, buildOne } from '../scripts/lib/buildone.mjs';

const fixtures = join(import.meta.dirname, 'fixtures', 'widgets');
const temp = () => mkdtempSync(join(tmpdir(), 'build-'));

function copyFixture(name) {
  const dir = temp();
  cpSync(join(fixtures, name), dir, { recursive: true });
  return dir;
}

function widget(info, files = {}) {
  const dir = temp();
  writeFileSync(join(dir, 'widget.json'), JSON.stringify(info));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

describe('build of a pinned widget into one file', () => {
  it('a fixture with a build script yields exactly its one named file; a build that exits non-zero reports the build-failed message', async () => {
    const out = temp();
    const result = await buildOne({ dir: copyFixture('with-build'), out });
    expect(result).toMatchObject({ ok: true, file: 'widget.js' });
    expect(readFileSync(join(out, 'widget.js'), 'utf8')).toContain('built');
    expect(existsSync(join(out, 'extra.js'))).toBe(false);
    expect(existsSync(join(out, 'dist'))).toBe(false);
    expect(readdirSync(out).sort()).toEqual(['LICENSE', 'widget.js', 'widget.json', 'words']);

    const failing = widget({ id: 'x', entry: 'out.js' }, { 'package.json': JSON.stringify({ scripts: { build: 'exit 2' } }) });
    const failed = await buildOne({ dir: failing, out: temp(), run: async () => ({ code: 2, timedOut: false }) });
    expect(failed).toEqual({ ok: false, code: 'buildFailed', message: BUILD_MESSAGES.buildFailed });
  });

  it('a widget with no package.json passes its committed single file through and carries the files the checks read', async () => {
    const out = temp();
    const result = await buildOne({ dir: copyFixture('plain'), out });
    expect(result.ok).toBe(true);
    expect(result.carried).toEqual(['widget.json', 'icon.svg', 'words/en.json', 'words/ar.json', 'README.md', 'LICENSE']);
  });

  it('the built file starts with the info line holding widget.json and both words files, and an old line is replaced', async () => {
    const info = { id: 'x', entry: 'out.js', name: { en: 'X', ar: 'س' } };
    const dir = widget(info, {
      'out.js': '/*! fnx-widget {"id":"old"} */\nrun();',
      'words/en.json': JSON.stringify({ title: 'Hi */ there' }),
      'words/ar.json': JSON.stringify({ title: 'مرحبا' }),
    });
    const out = temp();
    expect((await buildOne({ dir, out })).ok).toBe(true);
    const text = readFileSync(join(out, 'widget.js'), 'utf8');
    expect(text.split('\n')[0].startsWith('/*! fnx-widget ')).toBe(true);
    expect(text.endsWith('\nrun();')).toBe(true);
    expect(text.match(/fnx-widget/g)).toHaveLength(1);
    expect(readEmbedded(text)).toEqual({ info, words: { en: { title: 'Hi */ there' }, ar: { title: 'مرحبا' } } });
  });

  it('a build over the time cap reports its own message', async () => {
    const dir = widget({ id: 'x', entry: 'out.js' }, { 'package.json': JSON.stringify({ scripts: { build: 'x' } }) });
    const result = await buildOne({ dir, out: temp(), run: async () => ({ code: -1, timedOut: true }) });
    expect(result.code).toBe('buildTimeout');
  });

  it('a missing or empty entry file fails', async () => {
    expect((await buildOne({ dir: widget({ id: 'x', entry: 'out.js' }), out: temp() })).code).toBe('entryMissing');
    expect((await buildOne({ dir: widget({ id: 'x', entry: 'out.js' }, { 'out.js': '' }), out: temp() })).code).toBe('entryEmpty');
  });

  it('an entry that is a folder of chunks fails with "the build must give one file"', async () => {
    const dir = widget({ id: 'x', entry: 'dist' }, { 'dist/a.js': 'a', 'dist/b.js': 'b' });
    expect(await buildOne({ dir, out: temp() })).toEqual({ ok: false, code: 'notOneFile', message: 'The build must give one file.' });
  });

  it('a missing, unreadable or unsafe widget.json fails', async () => {
    expect((await buildOne({ dir: temp(), out: temp() })).code).toBe('widgetJsonMissing');
    const bad = temp();
    writeFileSync(join(bad, 'widget.json'), '{');
    expect((await buildOne({ dir: bad, out: temp() })).code).toBe('widgetJsonInvalid');
    for (const entry of ['../x.js', '/etc/passwd', 'a\\b.js', '', 5])
      expect((await buildOne({ dir: widget({ entry }), out: temp() })).code).toBe('entryInvalid');
  });
});
