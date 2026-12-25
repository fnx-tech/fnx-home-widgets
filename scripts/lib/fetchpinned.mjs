import { spawn } from 'node:child_process';
import { lstatSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

export const DOWNLOAD_LIMIT_BYTES = 50 * 1024 * 1024;
export const EXTRACTED_LIMIT_BYTES = 250 * 1024 * 1024;

export const FETCH_MESSAGES = {
  badInput: 'The pointer has a repo or a commit in the wrong form.',
  commitMissing: 'The commit does not exist in this repo.',
  repoMissing: 'The repo is private or missing.',
  githubError: 'GitHub could not be reached or answered with an error. Push the pull request again later.',
  tooBig: 'The repo download is larger than 50 MB.',
  badArchive: 'The download is not a valid archive.',
  folderMissing: 'The folder named in the pointer is not in the repo.',
  links: 'The repo contains links (symlinks), which are not allowed.',
};

const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const COMMIT = /^[0-9a-f]{40}$/;

class CapError extends Error {}

const fail = (code) => ({ ok: false, code, message: FETCH_MESSAGES[code] });

function cap(limit) {
  let seen = 0;
  return new Transform({
    transform(chunk, _encoding, done) {
      seen += chunk.length;
      if (seen > limit) done(new CapError('over the limit'));
      else done(null, chunk);
    },
  });
}

/** A plain relative path as a list of folder names, or null when it is not one. Empty means the repo's top. */
export function folderParts(folder) {
  if (folder === undefined || folder === null || folder === '') return [];
  if (typeof folder !== 'string' || folder.startsWith('/') || folder.includes('\\') || folder.includes('\0')) return null;
  const parts = folder.split('/').filter((part) => part !== '' && part !== '.');
  return parts.includes('..') ? null : parts;
}

function hasLink(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) return true;
    if (entry.isDirectory() && hasLink(join(dir, entry.name))) return true;
  }
  return false;
}

/**
 * Downloads one commit of a public repo into `dest` (a clean folder) with no login, and returns the folder inside it.
 * The archive is requested by the full commit id; a missing repo is told apart from a missing commit by a second anonymous request.
 * Result: { ok: true, dir } or { ok: false, code, message } with a fixed message.
 */
export async function fetchPinned({
  repo,
  commit,
  folder = '',
  dest,
  archiveUrl = 'https://codeload.github.com',
  apiUrl = 'https://api.github.com',
  downloadLimit = DOWNLOAD_LIMIT_BYTES,
  extractedLimit = EXTRACTED_LIMIT_BYTES,
  fetchImpl = fetch,
}) {
  const parts = folderParts(folder);
  if (typeof repo !== 'string' || !REPO.test(repo) || typeof commit !== 'string' || !COMMIT.test(commit) || parts === null) return fail('badInput');

  let res;
  try {
    res = await fetchImpl(`${archiveUrl}/${repo}/tar.gz/${commit}`, { redirect: 'follow' });
    if (res.status === 404) {
      const probe = await fetchImpl(`${apiUrl}/repos/${repo}`, { headers: { accept: 'application/vnd.github+json' } });
      await probe.arrayBuffer();
      if (probe.status === 404) return fail('repoMissing');
      return probe.status === 200 ? fail('commitMissing') : fail('githubError');
    }
  } catch {
    return fail('githubError');
  }
  if (res.status !== 200 || !res.body) return fail('githubError');
  if (Number(res.headers.get('content-length')) > downloadLimit) return fail('tooBig');

  mkdirSync(dest, { recursive: true });
  const tar = spawn('tar', ['-x', '-f', '-', '-C', dest, '--strip-components=1', '--no-same-owner', '--no-same-permissions'], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  const exited = new Promise((resolve) => {
    tar.on('close', (code) => resolve(code));
    tar.on('error', () => resolve(-1));
  });
  try {
    await pipeline(Readable.fromWeb(res.body), cap(downloadLimit), createGunzip(), cap(extractedLimit), tar.stdin);
  } catch (error) {
    // tar stops reading at the archive's end marker, so the pipe into it can close before the last bytes are written; its exit code decides.
    const closedEarly = error?.code === 'ERR_STREAM_PREMATURE_CLOSE' || error?.code === 'EPIPE';
    if (!closedEarly) tar.kill();
    const code = await exited;
    if (!closedEarly || code !== 0) return fail(error instanceof CapError ? 'tooBig' : 'badArchive');
  }
  if ((await exited) !== 0) return fail('badArchive');

  if (hasLink(dest)) return fail('links');
  const dir = join(dest, ...parts);
  let isDir = false;
  try {
    isDir = lstatSync(dir).isDirectory() && statSync(dir).isDirectory();
  } catch {
    isDir = false;
  }
  return isDir ? { ok: true, dir } : fail('folderMissing');
}
