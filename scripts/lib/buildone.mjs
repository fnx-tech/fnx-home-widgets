import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { embeddedLine, withoutEmbedded } from '../../checker/embedded.mjs';
import { folderParts } from './fetchpinned.mjs';
import { runCommand } from './lockfile.mjs';

export const BUILD_MESSAGES = {
  widgetJsonMissing: 'widget.json is missing from the widget folder.',
  widgetJsonInvalid: 'widget.json is not valid JSON.',
  entryInvalid: 'The entry in widget.json is not a plain relative path to a file.',
  buildFailed: 'The build failed.',
  buildTimeout: 'The build took longer than the time cap.',
  entryMissing: 'The entry file named in widget.json does not exist after the build.',
  entryEmpty: 'The entry file is empty.',
  notOneFile: 'The build must give one file.',
};

/** The one built file always leaves under this name, so later jobs read fixed names only. Its first line is the info line (widget.json plus both words files) that the homepage reads. */
export const BUILT_FILE = 'widget.js';

/** Files carried beside the built file; the rule checks of the next task read them. Anything else the build wrote is dropped. */
export const CARRIED_FILES = ['widget.json', 'icon.svg', 'words/en.json', 'words/ar.json', 'README.md', 'LICENSE'];

const fail = (code) => ({ ok: false, code, message: BUILD_MESSAGES[code] });

function readJson(file) {
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) };
  } catch {
    return { value: null };
  }
}

/**
 * Makes the widget in `dir` into its one built file under `out`.
 * With a package.json that has a build script the script runs and the named entry is its output; otherwise the entry must already be the single file.
 * `kind` is the package manager chosen by the lock file ('npm', 'pnpm', 'yarn' or null for npm). `run` is replaceable for tests.
 * Result: { ok: true, file, carried } or { ok: false, code, message } with a fixed message; nothing the build printed is passed on.
 */
export async function buildOne({ dir, out, kind = null, run = runCommand, timeoutMs = 5 * 60 * 1000 }) {
  const infoFile = join(dir, 'widget.json');
  if (!existsSync(infoFile)) return fail('widgetJsonMissing');
  const { value: info } = readJson(infoFile);
  if (info === null || typeof info !== 'object') return fail('widgetJsonInvalid');
  const parts = typeof info.entry === 'string' && info.entry !== '' ? folderParts(info.entry) : null;
  if (!parts || parts.length === 0) return fail('entryInvalid');

  const { value: pkg } = existsSync(join(dir, 'package.json')) ? readJson(join(dir, 'package.json')) : { value: null };
  if (pkg && typeof pkg.scripts?.build === 'string') {
    const manager = kind ?? 'npm';
    const result = await run(manager, ['run', 'build'], { cwd: dir, timeoutMs });
    if (result.timedOut) return fail('buildTimeout');
    if (result.code !== 0) return fail('buildFailed');
  }

  const entry = join(dir, ...parts);
  if (!existsSync(entry)) return fail('entryMissing');
  const stat = lstatSync(entry);
  if (stat.isDirectory()) return fail('notOneFile');
  if (!stat.isFile()) return fail('entryInvalid');
  if (stat.size === 0) return fail('entryEmpty');

  mkdirSync(out, { recursive: true });
  const words = { en: readJson(join(dir, 'words', 'en.json')).value, ar: readJson(join(dir, 'words', 'ar.json')).value };
  const built = withoutEmbedded(readFileSync(entry, 'utf8'));
  writeFileSync(join(out, BUILT_FILE), embeddedLine(info, words) + built, 'utf8');
  const carried = [];
  for (const name of CARRIED_FILES) {
    const source = join(dir, ...folderParts(name));
    if (!existsSync(source) || !lstatSync(source).isFile()) continue;
    mkdirSync(dirname(join(out, name)), { recursive: true });
    copyFileSync(source, join(out, name));
    carried.push(name);
  }
  return { ok: true, file: BUILT_FILE, carried };
}
