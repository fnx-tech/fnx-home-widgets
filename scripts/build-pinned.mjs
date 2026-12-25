import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildOne } from './lib/buildone.mjs';
import { fetchPinned } from './lib/fetchpinned.mjs';
import { copyLockFiles, inspectLockfile, installPackages } from './lib/lockfile.mjs';

/**
 * Fetches, installs and builds one pinned commit; the only files written under `out` are the built file, the carried files, result.json and `lock/`
 * (package.json and the lock files as they were fetched, copied before any author code runs, for the audit in the next job).
 * Runs only in a job with empty permissions and no secrets. result.json holds fixed text only.
 */
export async function buildPinned({ repo, commit, folder, work, out }) {
  const finish = (result) => {
    mkdirSync(out, { recursive: true });
    writeFileSync(
      join(out, 'result.json'),
      `${JSON.stringify({ ok: result.ok, code: result.code ?? 'built', message: result.message ?? 'Built.' }, null, 2)}\n`,
    );
    return result;
  };

  const fetched = await fetchPinned({ repo, commit, folder, dest: join(work, 'src') });
  if (!fetched.ok) return finish(fetched);
  copyLockFiles(fetched.dir, join(out, 'lock'));
  const lock = inspectLockfile(fetched.dir);
  if (!lock.ok) return finish(lock);
  if (lock.packages) {
    const installed = await installPackages(fetched.dir, lock.kind);
    if (!installed.ok) return finish(installed);
  }
  const built = await buildOne({ dir: fetched.dir, out, kind: lock.kind });
  return finish(built);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      repo: { type: 'string' },
      commit: { type: 'string' },
      folder: { type: 'string', default: '' },
      work: { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (!values.repo || !values.commit || !values.work || !values.out) {
    console.error('Usage: node scripts/build-pinned.mjs --repo owner/name --commit <40 hex> [--folder path] --work <empty folder> --out <folder>');
    process.exit(2);
  }
  const work = resolve(values.work);
  const result = await buildPinned({ repo: values.repo, commit: values.commit, folder: values.folder, work, out: resolve(values.out) });
  process.exit(result.ok ? 0 : 1);
}
