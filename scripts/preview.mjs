import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { iconProblem } from '../checker/icon.mjs';
import { loadRulebook } from '../checker/load.mjs';
import { editComment, setSection } from './lib/commentedit.mjs';
import { PAGES_ORIGIN } from './publish-site.mjs';

/** The only two files a preview copies, by fixed name. */
export const PREVIEW_FILES = ['widget.js', 'icon.svg'];

const NUMBER = /^[1-9][0-9]{0,8}$/;

export const previewFolder = (number) => `preview/${number}`;

/** The address of the built file, and the test page address that opens it. */
export const fileUrl = (number, origin = PAGES_ORIGIN) => `${origin}/${previewFolder(number)}/widget.js`;
export const testPageUrl = (number, origin = PAGES_ORIGIN) => `${origin}/test-page/index.html?link=${encodeURIComponent(fileUrl(number, origin))}`;

/**
 * The pull request number: from the checks' own read job file (`fromRead`), checked against the event's number when the event carries one.
 * Throws when it is not a plain positive number or the two disagree.
 */
export function resolveNumber({ fromRead, fromEvent = '' }) {
  const number = String(fromRead ?? '');
  if (!NUMBER.test(number)) throw new Error('The pull request number is not valid.');
  if (String(fromEvent ?? '') !== '' && String(fromEvent) !== number) throw new Error('The pull request number differs from the event.');
  return number;
}

const regularFileUnder = (path, cap) => {
  try {
    const stat = lstatSync(path);
    return stat.isFile() && stat.size <= cap;
  } catch {
    return false;
  }
};

const buildSucceeded = (builtDir) => {
  try {
    const path = join(builtDir, 'result.json');
    if (!regularFileUnder(path, 4096)) return false;
    return JSON.parse(readFileSync(path, 'utf8'))?.ok === true;
  } catch {
    return false;
  }
};

/**
 * Copies the built file and the icon into `<pages>/preview/<number>/`, replacing that folder only.
 * `limit` is the raw file cap of the rulebook (limits.rawFileBytes). Nothing is copied unless the build succeeded (result.json says ok) and `widget.js` is a regular file within the cap; failing checks do not stop a preview, which is for testing.
 * The icon is skipped when missing, a link, over the cap or not a plain picture, because the page host serves it to the browser.
 * Returns { published, reason }.
 */
export function publishPreview({ builtDir, pagesDir, number, limit }) {
  const cap = limit;
  if (!builtDir || !buildSucceeded(builtDir)) return { published: false, reason: 'build-failed' };
  if (!regularFileUnder(join(builtDir, 'widget.js'), cap)) return { published: false, reason: 'no-file' };
  const target = join(pagesDir, previewFolder(number));
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  for (const name of PREVIEW_FILES) {
    if (!regularFileUnder(join(builtDir, name), cap)) continue;
    if (name === 'icon.svg' && iconProblem(readFileSync(join(builtDir, name))) !== null) continue;
    copyFileSync(join(builtDir, name), join(target, name));
  }
  return { published: true, reason: null };
}

/** Deletes the preview folder of one pull request. */
export function removePreview({ pagesDir, number }) {
  rmSync(join(pagesDir, previewFolder(number)), { recursive: true, force: true });
}

/** Puts the preview link into the checks' comment, edited in place. */
export const writePreviewComment = ({ repo, number, token, fetchImpl }) =>
  editComment({ repo, number, token, fetchImpl, change: (body) => setSection(body, 'preview', `Preview / معاينة: ${testPageUrl(number)}`) });

if (import.meta.url === `file://${process.argv[1]}`) {
  const [command] = process.argv.slice(2);
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      read: { type: 'string' },
      built: { type: 'string' },
      pages: { type: 'string' },
      number: { type: 'string' },
      'event-number': { type: 'string', default: '' },
      repo: { type: 'string' },
    },
  });
  if (command === 'publish' && values.read && values.pages) {
    const number = resolveNumber({ fromRead: JSON.parse(readFileSync(values.read, 'utf8')).number, fromEvent: values['event-number'] });
    const built = values.built && existsSync(values.built) ? values.built : null;
    const limit = loadRulebook().rules.limits.rawFileBytes;
    const result = publishPreview({ builtDir: built, pagesDir: values.pages, number, limit });
    console.log(result.published ? `Preview ${previewFolder(number)} written.` : 'No built file, no preview.');
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `published=${result.published}\nnumber=${number}\n`);
  } else if (command === 'remove' && values.number && values.pages) {
    removePreview({ pagesDir: values.pages, number: resolveNumber({ fromRead: values.number }) });
  } else if (command === 'comment' && values.repo && values.number && process.env.GITHUB_TOKEN) {
    await writePreviewComment({ repo: values.repo, number: resolveNumber({ fromRead: values.number }), token: process.env.GITHUB_TOKEN });
  } else {
    console.error(
      'Usage: node scripts/preview.mjs publish --read <read.json> --built <folder> --pages <gh-pages folder> [--event-number N]\n' +
        '       node scripts/preview.mjs remove --number N --pages <gh-pages folder>\n' +
        '       GITHUB_TOKEN=... node scripts/preview.mjs comment --repo owner/name --number N',
    );
    process.exit(2);
  }
}
