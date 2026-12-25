import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FETCH_MESSAGES, fetchPinned } from '../scripts/lib/fetchpinned.mjs';

const commit = 'a'.repeat(40);
const missingCommit = 'b'.repeat(40);

function archive(withLink = false) {
  const root = mkdtempSync(join(tmpdir(), 'arch-'));
  const top = join(root, `owner-name-${commit}`);
  mkdirSync(join(top, 'sub'), { recursive: true });
  writeFileSync(join(top, 'widget.json'), '{}');
  writeFileSync(join(top, 'sub', 'widget.json'), '{"in":"sub"}');
  if (withLink) symlinkSync('/etc', join(top, 'link'));
  const file = join(root, 'a.tar.gz');
  execFileSync('tar', ['-czf', file, '-C', root, `owner-name-${commit}`]);
  return file;
}

let server;
let base;
const files = {};
const fresh = () => join(mkdtempSync(join(tmpdir(), 'fetch-')), 'src');

beforeAll(async () => {
  files.good = readFileSync(archive());
  files.linked = readFileSync(archive(true));
  server = createServer((req, res) => {
    const url = req.url;
    if (url === `/owner/name/tar.gz/${commit}`) res.end(files.good);
    else if (url === `/owner/linked/tar.gz/${commit}`) res.end(files.linked);
    else if (url === `/owner/broken/tar.gz/${commit}`) res.end('not an archive');
    else if (url === `/owner/down/tar.gz/${commit}`) {
      res.statusCode = 500;
      res.end();
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

const opts = (extra) => ({ repo: 'owner/name', commit, dest: fresh(), archiveUrl: base, apiUrl: `${base}/api`, ...extra });

describe('fetch of a pinned commit', () => {
  it('downloads the commit and returns the folder inside it', async () => {
    const top = await fetchPinned(opts());
    expect(top.ok).toBe(true);
    expect(existsSync(join(top.dir, 'widget.json'))).toBe(true);
    const sub = await fetchPinned(opts({ folder: 'sub' }));
    expect(sub.dir.endsWith('/sub')).toBe(true);
  });

  it('a missing commit reports the missing-commit message', async () => {
    const api = createServer((_req, res) => res.end('{}'));
    await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
    const result = await fetchPinned(opts({ commit: missingCommit, apiUrl: `http://127.0.0.1:${api.address().port}` }));
    api.close();
    expect(result).toMatchObject({ ok: false, code: 'commitMissing', message: FETCH_MESSAGES.commitMissing });
  });

  it('a private or missing repo reports the repo message', async () => {
    const result = await fetchPinned(opts({ repo: 'owner/gone', apiUrl: base }));
    expect(result).toMatchObject({ ok: false, code: 'repoMissing', message: FETCH_MESSAGES.repoMissing });
  });

  it('a folder that is not in the repo fails', async () => {
    expect((await fetchPinned(opts({ folder: 'nope' }))).code).toBe('folderMissing');
  });

  it('a folder that is not a plain relative path, a short commit or a bad repo name fails before any request', async () => {
    for (const folder of ['../x', '/etc', 'a\\b', 'a/../../b']) expect((await fetchPinned(opts({ folder }))).code).toBe('badInput');
    expect((await fetchPinned(opts({ commit: 'main' }))).code).toBe('badInput');
    expect((await fetchPinned(opts({ repo: '../name' }))).code).toBe('badInput');
  });

  it('a download over the cap fails, with the cap set low', async () => {
    expect((await fetchPinned(opts({ downloadLimit: 50 }))).code).toBe('tooBig');
    expect((await fetchPinned(opts({ extractedLimit: 10 }))).code).toBe('tooBig');
  });

  it('a body that is not an archive, a GitHub error and a repo with a symlink each have their own message', async () => {
    expect((await fetchPinned(opts({ repo: 'owner/broken' }))).code).toBe('badArchive');
    expect((await fetchPinned(opts({ repo: 'owner/down' }))).code).toBe('githubError');
    expect((await fetchPinned(opts({ repo: 'owner/linked' }))).code).toBe('links');
  });
});
