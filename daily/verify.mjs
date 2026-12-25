import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isId, isVersion } from '../scripts/lib/lists.mjs';

export const STORE_FILE = 'store.json';
const FILE_PATH = /^([a-z0-9-]{1,40})\/([0-9.]+)\.(js|svg)$/;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Every file store.json lists, as { path, sha256 }. The icon has no fingerprint in store.json, so its sha256 is null. */
export function listedFiles(store) {
  const files = new Map();
  const add = (path, hash) => {
    if (!files.has(path) || hash) files.set(path, hash);
  };
  for (const widget of store.widgets ?? []) {
    for (const entry of [widget.beta, widget.stable, ...(widget.versions ?? [])]) {
      if (!entry) continue;
      add(entry.file, entry.sha256 ?? null);
      add(entry.icon, null);
    }
  }
  return [...files].map(([path, hash]) => ({ path, sha256: hash }));
}

function treeFiles(dir, base = '') {
  const found = [];
  for (const entry of readdirSync(join(dir, base), { withFileTypes: true })) {
    if (entry.name === '.git' && base === '') continue;
    const path = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...treeFiles(dir, path));
    else found.push(path);
  }
  return found;
}

/**
 * Checks a checkout of the `store` branch against its store.json before anything is sent.
 * Returns { ok, problems, files, unlisted }. `files` are the listed files that passed; `unlisted` are files on the branch that
 * store.json does not name, which are never sent. Any problem means the whole run must stop.
 * - `maxBytes`: a listed file larger than this is a problem, because store.json would still offer it.
 */
export function verifyStore(storeDir, { maxBytes }) {
  const problems = [];
  let store;
  try {
    store = JSON.parse(readFileSync(join(storeDir, STORE_FILE), 'utf8'));
  } catch {
    return { ok: false, problems: [`${STORE_FILE} is missing or is not valid JSON.`], files: [], unlisted: [] };
  }

  const listed = listedFiles(store);
  const files = [];
  for (const { path, sha256: expected } of listed) {
    const match = typeof path === 'string' ? FILE_PATH.exec(path) : null;
    if (!match || !isId(match[1]) || !isVersion(match[2])) {
      problems.push(`${STORE_FILE} lists a path that is not <id>/<version>.js or .svg: ${JSON.stringify(path)}.`);
      continue;
    }
    let stat;
    try {
      stat = lstatSync(join(storeDir, path));
    } catch {
      problems.push(`${path} is listed in ${STORE_FILE} but is missing.`);
      continue;
    }
    if (!stat.isFile()) {
      problems.push(`${path} is not a regular file.`);
      continue;
    }
    if (stat.size > maxBytes) {
      problems.push(`${path} is over the ${maxBytes} byte cap but is listed in ${STORE_FILE}.`);
      continue;
    }
    if (expected !== null && sha256(readFileSync(join(storeDir, path))) !== expected) {
      problems.push(`${path} does not match the sha256 in ${STORE_FILE}.`);
      continue;
    }
    files.push(path);
  }

  const known = new Set([...listed.map((file) => file.path), STORE_FILE]);
  const unlisted = treeFiles(storeDir)
    .filter((path) => !known.has(path))
    .sort();
  return { ok: problems.length === 0, problems, files: files.sort(), unlisted };
}
