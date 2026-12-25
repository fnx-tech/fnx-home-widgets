import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { buildPages, EXAMPLE_INFO, escapeHtml } from '../rulebook/build-pages.mjs';
import { PAGE_WORDS } from '../rulebook/page-words.mjs';

const root = join(import.meta.dirname, '..');
const readText = (path) => readFileSync(join(root, path), 'utf8');
const rules = JSON.parse(readText('rulebook/rules.json'));
const messages = JSON.parse(readText('rulebook/messages.json'));
const schema = JSON.parse(readText('rulebook/widget.schema.json'));
const helperSource = readText('helper/fnx-widget.js');
const pages = buildPages({ rules, messages, schema, helperSource });
const idsIn = (html) => html.match(/WR-\d{2}/g);

describe('rulebook pages', () => {
  it('carries every rule id of rules.json in both pages, in the same order', () => {
    const ids = rules.rules.map((rule) => rule.id);
    for (const html of [pages.en, pages.ar]) {
      const found = idsIn(html);
      expect([...new Set(found)]).toEqual(ids);
      for (const id of ids) expect(html).toContain(`id="${id}"`);
    }
    expect(idsIn(pages.ar)).toEqual(idsIn(pages.en));
  });

  it('writes the English page left to right and the Arabic page right to left, each in its own words', () => {
    expect(pages.en).toContain('<html lang="en" dir="ltr">');
    expect(pages.ar).toContain('<html lang="ar" dir="rtl">');
    for (const rule of rules.rules) {
      expect(pages.en).toContain(escapeHtml(rule.en.fix));
      expect(pages.ar).toContain(escapeHtml(rule.ar.fix));
    }
    expect(pages.ar).toContain('بطاقة');
  });

  it('has the same words keys in both languages and a description for every info-file field', () => {
    expect(Object.keys(PAGE_WORDS.ar)).toEqual(Object.keys(PAGE_WORDS.en));
    expect(Object.keys(PAGE_WORDS.ar.infoFields)).toEqual(Object.keys(schema.properties));
    expect(Object.keys(PAGE_WORDS.en.infoFields)).toEqual(Object.keys(schema.properties));
    expect(PAGE_WORDS.ar.folderFiles).toHaveLength(PAGE_WORDS.en.folderFiles.length);
  });

  it('shows an info file example that the schema accepts', () => {
    const validate = new Ajv({ allErrors: true }).compile(schema);
    expect(validate(EXAMPLE_INFO), JSON.stringify(validate.errors)).toBe(true);
  });

  it('lays out every message, CSS variable and the helper text from the source files', () => {
    for (const html of [pages.en, pages.ar]) {
      for (const message of messages.messages) expect(html).toContain(escapeHtml(message.type));
      for (const variable of messages.cssVariables) expect(html).toContain(escapeHtml(variable.name));
      expect(html).toContain(escapeHtml(helperSource));
      expect(html).toContain('500,000');
    }
  });

  it('links the test page and the other language, and uses no physical left or right margins', () => {
    expect(pages.en).toContain('href="ar.html"');
    expect(pages.ar).toContain('href="en.html"');
    expect(pages.en).toContain('test-page');
    expect(pages.ar).not.toMatch(/margin-left|margin-right|padding-left|padding-right/);
  });
});

describe('rulebook pages, the react field', () => {
  it('lists react in the fields table and adds the paragraph, in both languages', () => {
    for (const language of ['en', 'ar']) {
      const html = pages[language];
      expect(html).toContain('<code>react</code>');
      expect(html).toContain(escapeHtml(PAGE_WORDS[language].infoFields.react));
      expect(html).toContain(escapeHtml(PAGE_WORDS[language].infoReact));
      expect(PAGE_WORDS[language].infoReact).toContain('"react": true');
    }
    expect(pages.ar).toContain('بطاقة');
    expect(PAGE_WORDS.en.infoReact).toContain('React 19.3');
    expect(PAGE_WORDS.ar.infoReact).toContain('React 19.3');
  });

  it('does not mark react as required', () => {
    expect(schema.required).not.toContain('react');
  });
});
