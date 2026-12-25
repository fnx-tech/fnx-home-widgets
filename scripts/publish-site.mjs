import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { buildPages, buildStartPages } from '../rulebook/build-pages.mjs';

/** Where the Pages site is served. The one place the address is written. */
export const PAGES_ORIGIN = 'https://fnx-tech.github.io/fnx-home-widgets';

/** The folders and files of the site root that this job owns. Everything else on the branch (preview/) is never touched. */
export const SITE_FOLDERS = ['test-page', 'checker', 'rulebook', 'helper'];
export const SITE_FILES = ['.nojekyll', 'index.html', 'ar.html'];

const isModule = (name) => name.endsWith('.mjs');

/** Writes the site into `out`: the start page in both languages, the test page, the checker files it imports, the rulebook (json, both pages, their pictures and fonts) the helper's copy-text and the shared React file. */
export function buildSite({ root, out }) {
  const read = (path) => readFileSync(join(root, path), 'utf8');
  for (const folder of SITE_FOLDERS) mkdirSync(join(out, folder), { recursive: true });

  cpSync(join(root, 'test-page'), join(out, 'test-page'), { recursive: true });

  // The test page imports the checker in the browser; the command line, the fixtures and the node-only loader stay out.
  for (const name of readdirSync(join(root, 'checker'))) {
    if (isModule(name) && !['cli.mjs', 'load.mjs'].includes(name)) cpSync(join(root, 'checker', name), join(out, 'checker', name));
  }

  for (const name of readdirSync(join(root, 'rulebook'))) {
    if (name.endsWith('.json')) cpSync(join(root, 'rulebook', name), join(out, 'rulebook', name));
  }
  // The pages and the test page use the pictures and fonts; the icon module is only for the page builder.
  cpSync(join(root, 'rulebook', 'art'), join(out, 'rulebook', 'art'), { recursive: true, filter: (path) => !isModule(path) });
  cpSync(join(root, 'rulebook', 'fonts'), join(out, 'rulebook', 'fonts'), { recursive: true });
  const pages = buildPages({
    rules: JSON.parse(read('rulebook/rules.json')),
    messages: JSON.parse(read('rulebook/messages.json')),
    schema: JSON.parse(read('rulebook/widget.schema.json')),
    helperSource: read('helper/fnx-widget.js'),
  });
  mkdirSync(join(out, 'rulebook', 'pages'), { recursive: true });
  for (const [language, html] of Object.entries(pages)) writeFileSync(join(out, 'rulebook', 'pages', `${language}.html`), html, 'utf8');

  for (const name of ['fnx-widget.js', 'react-19.3.js', 'README.md']) cpSync(join(root, 'helper', name), join(out, 'helper', name));
  for (const [name, html] of Object.entries(buildStartPages())) writeFileSync(join(out, name), html, 'utf8');
  writeFileSync(join(out, '.nojekyll'), '');
}

/** Replaces only the site's own folders and files in the Pages branch folder; `preview/` and anything else stays. */
export function syncSite({ site, pages }) {
  for (const folder of SITE_FOLDERS) {
    if (!existsSync(join(site, folder))) throw new Error(`The built site has no ${folder}/ folder.`);
  }
  mkdirSync(pages, { recursive: true });
  for (const folder of SITE_FOLDERS) {
    rmSync(join(pages, folder), { recursive: true, force: true });
    cpSync(join(site, folder), join(pages, folder), { recursive: true });
  }
  for (const name of SITE_FILES) cpSync(join(site, name), join(pages, name));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [command] = process.argv.slice(2);
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: { root: { type: 'string', default: '.' }, out: { type: 'string' }, site: { type: 'string' }, pages: { type: 'string' } },
  });
  if (command === 'build' && values.out) buildSite({ root: values.root, out: values.out });
  else if (command === 'sync' && values.site && values.pages) syncSite({ site: values.site, pages: values.pages });
  else {
    console.error('Usage: node scripts/publish-site.mjs build --out <folder> [--root <repo>] | sync --site <built site> --pages <gh-pages folder>');
    process.exit(2);
  }
}
