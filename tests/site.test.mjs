import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { publishPreview } from '../scripts/preview.mjs';
import { buildSite, PAGES_ORIGIN, SITE_FOLDERS, syncSite } from '../scripts/publish-site.mjs';
import { linkFromSearch } from '../test-page/logic.mjs';

const root = join(import.meta.dirname, '..');
const temp = () => mkdtempSync(join(tmpdir(), 'site-'));
const read = (path) => readFileSync(path, 'utf8');
const site = temp();
buildSite({ root, out: site });

describe('the Pages site', () => {
  it('holds the rulebook pages, the helper copy-text and the test page at their stable paths, and nothing under preview/', () => {
    for (const path of [
      'test-page/index.html',
      'rulebook/pages/en.html',
      'rulebook/pages/ar.html',
      'rulebook/rules.json',
      'helper/fnx-widget.js',
      'helper/react-19.3.js',
      'helper/README.md',
      '.nojekyll',
    ]) {
      expect(existsSync(join(site, path)), path).toBe(true);
    }
    expect(existsSync(join(site, 'preview'))).toBe(false);
    expect(readdirSync(site).sort()).toEqual(['.nojekyll', 'ar.html', 'checker', 'helper', 'index.html', 'rulebook', 'test-page']);
  });

  it('the checker files the test page imports are in the site, and the command line and fixtures are not', () => {
    const files = readdirSync(join(site, 'checker'));
    for (const name of ['checker.mjs', 'embedded.mjs', 'license.mjs', 'messages.mjs', 'validate.mjs']) expect(files).toContain(name);
    expect(files).not.toContain('cli.mjs');
    expect(files).not.toContain('fixtures');
  });

  it('every relative import in the site resolves to a file in the site', () => {
    const missing = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith('.mjs')) {
          for (const match of read(path).matchAll(/from '(\.[^']+)'/g)) if (!existsSync(join(dir, match[1]))) missing.push(`${path} -> ${match[1]}`);
        }
      }
    };
    walk(site);
    expect(missing).toEqual([]);
  });

  it('a preview never wipes the test page and a site sync never wipes a preview', () => {
    const pages = temp();
    syncSite({ site, pages });
    const built = temp();
    writeFileSync(join(built, 'widget.js'), 'x();');
    writeFileSync(join(built, 'result.json'), '{"ok":true}');
    publishPreview({ builtDir: built, pagesDir: pages, number: '4', limit: 500000 });
    expect(existsSync(join(pages, 'test-page', 'index.html'))).toBe(true);

    writeFileSync(join(pages, 'test-page', 'stale.txt'), 'old');
    syncSite({ site, pages });
    expect(existsSync(join(pages, 'test-page', 'stale.txt'))).toBe(false);
    expect(read(join(pages, 'preview', '4', 'widget.js'))).toBe('x();');
    for (const folder of SITE_FOLDERS) expect(existsSync(join(pages, folder))).toBe(true);
  });

  it('the site job and the preview job each write only their own paths in the workflow', () => {
    const pagesWorkflow = parse(read(join(root, '.github', 'workflows', 'pages.yml')));
    expect(Object.keys(pagesWorkflow.jobs)).toEqual(['build-site', 'publish-site']);
    expect(pagesWorkflow.jobs['build-site'].permissions).toEqual({});
    expect(pagesWorkflow.jobs['publish-site'].permissions).toEqual({ contents: 'write' });
    expect(read(join(root, '.github', 'workflows', 'pages.yml'))).not.toMatch(/preview/);
  });

  it('the Pages address is written once and no CNAME is published', () => {
    expect(PAGES_ORIGIN).toBe('https://fnx-tech.github.io/fnx-home-widgets');
    expect(existsSync(join(site, 'CNAME'))).toBe(false);
  });

  it('the test page reads the link from ?link= and ignores a missing or empty one', () => {
    expect(linkFromSearch('?link=https%3A%2F%2Fx.test%2Fw.js')).toBe('https://x.test/w.js');
    expect(linkFromSearch('')).toBeNull();
    expect(linkFromSearch('?link=')).toBeNull();
    expect(linkFromSearch('?other=1')).toBeNull();
  });
});
