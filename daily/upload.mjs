// The daily upload of the `store` branch to the widgets address. Usage: node daily/upload.mjs [--store <folder>] [--log <file>] [--tools <fnx-tools folder>] [--dry-run]
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STORE_FILE, verifyStore } from './verify.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const STORE_REMOTE = 'https://github.com/fnx-tech/fnx-home-widgets.git';

/** The folder of the fnx-tools upload tool: `--tools <folder>`, else the `FNX_TOOLS_DIR` environment variable. There is no default; throws a message saying so when neither is given. */
export function resolveToolsDir(args = [], env = process.env) {
  const index = args.indexOf('--tools');
  const dir = index >= 0 ? args[index + 1] : env.FNX_TOOLS_DIR;
  if (!dir) throw new Error('The folder of the fnx-tools upload tool is not set. Pass --tools <folder> or set FNX_TOOLS_DIR.');
  return resolve(dir);
}
const DEFAULT_STORE_DIR = join(homedir(), '.local', 'share', 'fnx-widgets', 'store');
const DEFAULT_LOG = join(homedir(), '.local', 'state', 'fnx-widgets', 'daily.log');

/** The raw (uncompressed) cap on one widget file, read from rulebook/rules.json; the publish step uses the same number. */
export const maxFileBytes = () => JSON.parse(readFileSync(join(HERE, '..', 'rulebook', 'rules.json'), 'utf8')).limits.rawFileBytes;

function stage(storeDir, paths) {
  const dir = mkdtempSync(join(tmpdir(), 'fnx-widgets-stage-'));
  for (const path of paths) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    copyFileSync(join(storeDir, path), join(dir, path));
  }
  return dir;
}

/**
 * Verifies the store checkout, then sends it in two uploads: every listed widget file first, store.json alone last.
 * Nothing is sent when the check finds any problem (a listed file over the size cap included), and store.json is not sent when the first upload fails.
 * - `uploadFolder(dir)`: sends one folder to the widgets host without deleting anything on it; it throws on any failure.
 */
export async function runDaily({ storeDir, uploadFolder, maxBytes = maxFileBytes(), log = console.log }) {
  const check = verifyStore(storeDir, { maxBytes });
  if (!check.ok) throw new Error(`Refusing the whole run:\n${check.problems.join('\n')}`);
  for (const path of check.unlisted) log(`Not sent (store.json does not list it): ${path}`);

  const sent = { files: 0, storeJson: false };
  if (check.files.length > 0) {
    const dir = stage(storeDir, check.files);
    try {
      await uploadFolder(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    sent.files = check.files.length;
  }
  const listDir = stage(storeDir, [STORE_FILE]);
  try {
    await uploadFolder(listDir);
  } finally {
    rmSync(listDir, { recursive: true, force: true });
  }
  sent.storeJson = true;
  return sent;
}

/** The upload tool of fnx-tools, target `widgets`. Its login comes from .ftps.env there and is never printed here. */
async function toolsUpload({ toolsDir, dryRun, log }) {
  const { runTarget } = await import(pathToFileURL(join(toolsDir, 'scripts', 'upload.mjs')).href);
  return (dir) => runTarget('widgets', { from: dir, yes: true, dryRun, log });
}

function fetchStore(storeDir) {
  if (existsSync(join(storeDir, '.git'))) {
    execFileSync('git', ['-C', storeDir, 'fetch', '--depth=1', 'origin', 'store'], { stdio: 'inherit' });
    execFileSync('git', ['-C', storeDir, 'reset', '--hard', 'FETCH_HEAD'], { stdio: 'inherit' });
  } else {
    mkdirSync(dirname(storeDir), { recursive: true });
    execFileSync('git', ['clone', '--depth=1', '--branch', 'store', STORE_REMOTE, storeDir], { stdio: 'inherit' });
  }
}

async function main(args) {
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const storeDir = resolve(option('--store', DEFAULT_STORE_DIR));
  const logFile = resolve(option('--log', DEFAULT_LOG));
  const dryRun = args.includes('--dry-run');
  mkdirSync(dirname(logFile), { recursive: true });
  const lines = [];
  const log = (line) => {
    lines.push(line);
    console.log(line);
  };
  let status = 0;
  try {
    const toolsDir = resolveToolsDir(args);
    fetchStore(storeDir);
    await runDaily({ storeDir, uploadFolder: await toolsUpload({ toolsDir, dryRun, log }), log });
    log('Daily upload finished.');
  } catch (error) {
    status = 1;
    log(error.message);
  }
  appendFileSync(logFile, `${new Date().toISOString()} exit ${status}\n${lines.slice(-20).join('\n')}\n`);
  process.exit(status);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
