import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const read = (name) => JSON.parse(readFileSync(join(import.meta.dirname, '..', 'rulebook', name), 'utf8'));
const { rules, places, limits, rulesVersion } = read('rules.json');
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

describe('rules list', () => {
  it('has a rules version and the size limit in bytes', () => {
    expect(Number.isInteger(rulesVersion)).toBe(true);
    expect(limits.sizeBytes).toBe(500000);
  });

  it('gives every rule an id, both languages, an Arabic fix and a place where it is checked', () => {
    expect(rules).toHaveLength(16);
    const ids = rules.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const rule of rules) {
      expect(rule.id).toMatch(/^WR-\d\d$/);
      for (const lang of ['en', 'ar']) {
        expect(hasText(rule[lang]?.title), `${rule.id} ${lang} title`).toBe(true);
        expect(hasText(rule[lang]?.text), `${rule.id} ${lang} text`).toBe(true);
        expect(hasText(rule[lang]?.fix), `${rule.id} ${lang} fix`).toBe(true);
      }
      for (const place of rule.checkedAt) expect(places).toContain(place);
      if (rule.kind === 'check') expect(rule.checkedAt.length, `${rule.id} place`).toBeGreaterThan(0);
    }
  });

  it('puts the size limit on the size rule only', () => {
    const limited = rules.filter((rule) => rule.limit);
    expect(limited.map((rule) => rule.id)).toEqual(['WR-06']);
    expect(limited[0].limit.bytes).toBe(limits.sizeBytes);
  });

  it('marks the sealed-frame rules as information shown on the test page', () => {
    for (const id of ['WR-15', 'WR-16']) {
      const rule = rules.find((r) => r.id === id);
      expect(rule.kind).toBe('information');
      expect(rule.checkedAt).toEqual(['test-page']);
    }
  });
});

describe('info-file description', () => {
  const ajv = new Ajv({ strict: true });
  const validate = ajv.compile(read('widget.schema.json'));
  const good = {
    id: 'clock-plus',
    name: { en: 'Clock', ar: 'ساعة' },
    author: 'Sara',
    sizes: [{ w: 2, h: 1 }],
    outside: [{ address: 'https://api.example.com', reason: { en: 'Reads the time zone', ar: 'يقرأ المنطقة الزمنية' }, when: 'When the widget opens' }],
    storage: 'none',
    version: '1.0.0',
    entry: 'dist/index.js',
  };

  it('accepts a complete info file', () => {
    expect(validate(good), JSON.stringify(validate.errors)).toBe(true);
  });

  it('rejects a missing field, an unknown field, four sizes, a wildcard address and a bad id', () => {
    const { version: _version, ...noVersion } = good;
    expect(validate(noVersion)).toBe(false);
    expect(validate({ ...good, extra: 1 })).toBe(false);
    expect(validate({ ...good, sizes: [1, 2, 3, 4].map((w) => ({ w, h: 1 })) })).toBe(false);
    expect(validate({ ...good, outside: [{ ...good.outside[0], address: 'https://*.example.com' }] })).toBe(false);
    expect(validate({ ...good, outside: [{ address: 'https://api.example.com', reason: 'x' }] })).toBe(false);
    expect(validate({ ...good, outside: [{ ...good.outside[0], reason: 'Reads the time zone' }] })).toBe(false);
    expect(validate({ ...good, outside: [{ ...good.outside[0], reason: { en: 'Reads the time zone' } }] })).toBe(false);
    expect(validate({ ...good, id: 'Clock_Plus' })).toBe(false);
  });
});

describe('built-file description', () => {
  const ajv = new Ajv({ strict: true });
  const validate = ajv.compile(read('built-file.schema.json'));
  const widget = read('widget.schema.json');
  const built = read('built-file.schema.json');
  const info = {
    id: 'clock-plus',
    name: { en: 'Clock', ar: 'ساعة' },
    author: 'Sara',
    sizes: [{ w: 2, h: 1 }],
    outside: [],
    storage: 'none',
    version: '1.0.0',
    entry: 'dist/index.js',
  };

  it('is the info-file description plus the two words files', () => {
    const { words, ...rest } = built.properties;
    expect(rest).toEqual(widget.properties);
    expect(built.required).toEqual([...widget.required, 'words']);
    expect(Object.keys(words.properties)).toEqual(['en', 'ar']);
  });

  it('accepts the info with both words files and refuses a file without them', () => {
    expect(validate({ ...info, words: { en: { a: 'A' }, ar: { a: 'أ' } } })).toBe(true);
    expect(validate(info)).toBe(false);
    expect(validate({ ...info, words: { en: {} } })).toBe(false);
  });
});
