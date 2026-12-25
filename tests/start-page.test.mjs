import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPages, buildStartPages, escapeHtml, START_LINKS } from '../rulebook/build-pages.mjs';
import { PAGE_WORDS } from '../rulebook/page-words.mjs';
import { buildSite, SITE_FILES, syncSite } from '../scripts/publish-site.mjs';

const root = join(import.meta.dirname, '..');
const site = mkdtempSync(join(tmpdir(), 'start-'));
buildSite({ root, out: site });
const read = (path) => readFileSync(path, 'utf8');
const htmlFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? htmlFiles(join(dir, entry.name)) : entry.name.endsWith('.html') ? [join(dir, entry.name)] : [],
  );
// Every address a page fetches or links to: href, src, srcset and url(...) in its styles.
const addressesIn = (html) => [...html.matchAll(/(?:href|src|srcset)="([^"]*)"|url\(([^)]*)\)/g)].map((match) => match[1] ?? match[2]);

describe('the start page', () => {
  const pages = buildStartPages();

  it('is published at the root of the site in English and Arabic, and a sync copies both', () => {
    expect(SITE_FILES).toEqual(expect.arrayContaining(['index.html', 'ar.html']));
    expect(read(join(site, 'index.html'))).toBe(pages['index.html']);
    expect(read(join(site, 'ar.html'))).toBe(pages['ar.html']);
    const branch = mkdtempSync(join(tmpdir(), 'pages-'));
    syncSite({ site, pages: branch });
    expect(existsSync(join(branch, 'index.html'))).toBe(true);
    expect(existsSync(join(branch, 'ar.html'))).toBe(true);
  });

  it('links the rulebook, the test page, the store repository, the starter, the examples and the guide, in both languages', () => {
    for (const [file, lang] of [
      ['index.html', 'en'],
      ['ar.html', 'ar'],
    ]) {
      const html = pages[file];
      for (const address of [
        `rulebook/pages/${lang}.html`,
        'test-page/index.html',
        START_LINKS.repo,
        START_LINKS.starter,
        START_LINKS.examples,
        START_LINKS.guide,
      ]) {
        expect(html, `${file} ${address}`).toContain(`href="${address}"`);
      }
    }
  });

  it('is written left to right in English and right to left in Arabic, each linking the other, each in its own words', () => {
    expect(pages['index.html']).toContain('<html lang="en" dir="ltr">');
    expect(pages['ar.html']).toContain('<html lang="ar" dir="rtl">');
    expect(pages['index.html']).toContain('href="ar.html"');
    expect(pages['ar.html']).toContain('href="index.html"');
    for (const lang of ['en', 'ar']) {
      const html = pages[lang === 'en' ? 'index.html' : 'ar.html'];
      expect(html).toContain(escapeHtml(PAGE_WORDS[lang].startTitle));
      expect(html).toContain(escapeHtml(PAGE_WORDS[lang].startIntro));
      for (const [title, text] of PAGE_WORDS[lang].pathSteps) {
        expect(html).toContain(escapeHtml(title));
        expect(html).toContain(escapeHtml(text));
      }
    }
    expect(PAGE_WORDS.ar.pathSteps).toHaveLength(PAGE_WORDS.en.pathSteps.length);
    expect(Object.keys(PAGE_WORDS.ar.startLinks)).toEqual(Object.keys(PAGE_WORDS.en.startLinks));
    expect(pages['ar.html']).not.toMatch(/margin-left|margin-right|padding-left|padding-right/);
  });
});

describe('the site pages', () => {
  it('every local link, picture and font of every page resolves to a file in the site', () => {
    const missing = [];
    for (const file of htmlFiles(site)) {
      for (const address of addressesIn(read(file))) {
        if (/^(https:|#|data:)/.test(address)) continue;
        const path = address.split(/[?#]/)[0];
        if (!existsSync(join(dirname(file), path))) missing.push(`${file.slice(site.length)} -> ${address}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('loads no picture, font, style or script from another address', () => {
    for (const file of htmlFiles(site)) {
      const html = read(file);
      expect(html, file).not.toMatch(/(?:src|srcset)="(?:https?:)?\/\//);
      expect(html, file).not.toMatch(/url\((?:["']?)(?:https?:)?\/\//);
      expect(html, file).not.toMatch(/<link[^>]+rel="stylesheet"/);
    }
  });

  it('gives every picture alt text in the page language, with a width and height', () => {
    for (const file of htmlFiles(site)) {
      for (const [tag] of read(file).matchAll(/<img [^>]*>/g)) {
        expect(tag, file).toMatch(/ alt="[^"]+"/);
        expect(tag, file).toMatch(/ width="\d+" height="\d+"/);
      }
    }
    const arabic = buildPages({
      rules: JSON.parse(read(join(root, 'rulebook', 'rules.json'))),
      messages: JSON.parse(read(join(root, 'rulebook', 'messages.json'))),
      schema: JSON.parse(read(join(root, 'rulebook', 'widget.schema.json'))),
      helperSource: read(join(root, 'helper', 'fnx-widget.js')),
    }).ar;
    expect(arabic).toContain(`alt="${escapeHtml(PAGE_WORDS.ar.shotAlt)}"`);
  });

  it('keeps the rulebook pages in the repo the same as the builder writes them', () => {
    const pages = buildPages({
      rules: JSON.parse(read(join(root, 'rulebook', 'rules.json'))),
      messages: JSON.parse(read(join(root, 'rulebook', 'messages.json'))),
      schema: JSON.parse(read(join(root, 'rulebook', 'widget.schema.json'))),
      helperSource: read(join(root, 'helper', 'fnx-widget.js')),
    });
    expect(read(join(root, 'rulebook', 'pages', 'en.html'))).toBe(pages.en);
    expect(read(join(root, 'rulebook', 'pages', 'ar.html'))).toBe(pages.ar);
  });
});
