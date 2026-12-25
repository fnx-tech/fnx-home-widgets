import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { buildStoreJson } from '../scripts/lib/storejson.mjs';

const root = join(import.meta.dirname, '..');
const readJson = (...parts) => JSON.parse(readFileSync(join(root, ...parts), 'utf8'));

const sha = (char) => char.repeat(64);
const widget = (name) => ({
  id: 'clock',
  name: { en: name, ar: `${name}-ar` },
  author: 'Alice',
  sizes: [{ w: 2, h: 2 }],
  outside: [{ address: 'https://time.example', reason: { en: 'the time', ar: 'الوقت' }, when: 'on open' }],
  storage: 'none',
  version: '1.0.0',
  entry: 'index.js',
});
const input = () => ({
  pointers: { clock: { repo: 'alice/clock', commit: 'a'.repeat(40) } },
  built: { clock: { '1.0.0': { sha256: sha('a'), widget: widget('One') }, '2.0.0': { sha256: sha('b'), widget: widget('Two') } } },
  stable: { clock: '1.0.0' },
  withdraw: [{ id: 'clock', version: '0.9.0', reason: 'broken' }],
  collections: [{ id: 'uot-cs', name: { en: 'UoT CS', ar: 'علوم الحاسوب' }, widgets: ['clock', 'not-listed'] }],
});

describe('store.json description', () => {
  const validate = new Ajv({ strict: true }).compile(readJson('rulebook', 'store.schema.json'));

  it('accepts what the writer produces, with a Stable version, without one, and with nothing built', () => {
    const withStable = buildStoreJson(input());
    expect(validate(withStable), JSON.stringify(validate.errors)).toBe(true);
    const noStable = buildStoreJson({ ...input(), stable: {} });
    expect(validate(noStable), JSON.stringify(validate.errors)).toBe(true);
    expect(validate(buildStoreJson({ ...input(), built: {} }))).toBe(true);
  });

  it('carries the collections as given, ids the store does not list included', () => {
    expect(buildStoreJson(input()).collections).toEqual(input().collections);
    expect(buildStoreJson({ ...input(), collections: undefined }).collections).toEqual([]);
  });

  it('rejects a missing field, an unknown field, a bad fingerprint and a withdraw entry without a reason', () => {
    const good = () => structuredClone(buildStoreJson(input()));
    const noCollections = good();
    delete noCollections.collections;
    expect(validate(noCollections)).toBe(false);
    expect(validate({ ...good(), extra: 1 })).toBe(false);
    const badHash = good();
    badHash.widgets[0].beta.sha256 = 'abc';
    expect(validate(badHash)).toBe(false);
    const noReason = good();
    delete noReason.withdraw[0].reason;
    expect(validate(noReason)).toBe(false);
    const noOwner = good();
    delete noOwner.widgets[0].owner;
    expect(validate(noOwner)).toBe(false);
    const oneLanguageReason = good();
    delete oneLanguageReason.widgets[0].beta.outside[0].reason.ar;
    expect(validate(oneLanguageReason)).toBe(false);
    const noBeta = good();
    delete noBeta.widgets[0].beta;
    expect(validate(noBeta)).toBe(false);
  });
});

describe('collections.json', () => {
  it('is a list of collections with an id, both names and widget ids', () => {
    const list = readJson('collections.json');
    expect(Array.isArray(list)).toBe(true);
    for (const collection of list) {
      expect(collection.id).toMatch(/^[a-z0-9-]{1,40}$/);
      expect(collection.name.en.length).toBeGreaterThan(0);
      expect(collection.name.ar.length).toBeGreaterThan(0);
      for (const id of collection.widgets) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
    }
    expect(new Set(list.map((collection) => collection.id)).size).toBe(list.length);
  });
});

describe('reserved-ids.json', () => {
  const cards = join(root, '..', 'fnx-home', 'app', 'src', 'cards');

  it('is a sorted list of ids with no repeat', () => {
    const ids = readJson('reserved-ids.json');
    expect(ids).toEqual([...new Set(ids)].sort());
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
  });

  it.skipIf(!existsSync(cards))('lists the card folders of fnx-home (skipped when ../fnx-home is absent)', () => {
    const folders = readdirSync(cards, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^[a-z0-9-]{1,40}$/.test(entry.name))
      .map((entry) => entry.name)
      .sort();
    expect(readJson('reserved-ids.json')).toEqual(folders);
  });
});
