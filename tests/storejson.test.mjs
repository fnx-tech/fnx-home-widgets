import { describe, expect, it } from 'vitest';
import { buildStoreJson, serializeStoreJson } from '../scripts/lib/storejson.mjs';

const widget = (name, extra = {}) => ({
  id: 'clock',
  name: { en: name, ar: `${name}-ar` },
  author: 'Alice',
  sizes: [{ w: 2, h: 2 }],
  outside: [{ address: 'https://time.example', reason: { en: 'the time', ar: 'الوقت' }, when: 'on open' }],
  storage: 'none',
  version: '1.0.0',
  entry: 'index.js',
  ...extra,
});
const record = (sha256, name) => ({ sha256, widget: widget(name) });

const pointers = { clock: { repo: 'alice/clock', commit: 'a'.repeat(40) } };
const built = { clock: { '1.0.0': record('h1', 'Clock one'), '2.0.0': record('h2', 'Clock two') } };

describe('store.json writer', () => {
  it('a widget Stable at 1.0.0 and Beta at 2.0.0 lists both, and a withdrawn version appears only in the withdraw list', () => {
    const store = buildStoreJson({
      pointers,
      built: { clock: { ...built.clock, '2.1.0': record('h3', 'Clock three') } },
      stable: { clock: '1.0.0' },
      withdraw: [{ id: 'clock', version: '2.1.0', reason: 'broken' }],
    });
    const [entry] = store.widgets;
    expect(entry.beta).toMatchObject({
      version: '2.0.0',
      sha256: 'h2',
      file: 'clock/2.0.0.js',
      icon: 'clock/2.0.0.svg',
      name: { en: 'Clock two', ar: 'Clock two-ar' },
    });
    expect(entry.stable).toMatchObject({ version: '1.0.0', sha256: 'h1', author: 'Alice', sizes: [{ w: 2, h: 2 }] });
    expect(entry.stable.outside).toEqual([{ address: 'https://time.example', reason: { en: 'the time', ar: 'الوقت' }, when: 'on open' }]);
    expect(entry.versions.map((v) => v.version)).toEqual(['1.0.0', '2.0.0']);
    expect(JSON.stringify(store.widgets)).not.toContain('2.1.0');
    expect(store.withdraw).toEqual([{ id: 'clock', version: '2.1.0', reason: 'broken' }]);
  });

  it('keeps every built version with its fingerprint, oldest first, ordered as numbers', () => {
    const many = { clock: { '1.10.0': record('c', 'x'), '1.2.0': record('b', 'x'), '1.9.0': record('a', 'x') } };
    const store = buildStoreJson({ pointers, built: many, stable: {}, withdraw: [] });
    expect(store.widgets[0].versions.map((v) => [v.version, v.sha256])).toEqual([
      ['1.2.0', 'b'],
      ['1.9.0', 'a'],
      ['1.10.0', 'c'],
    ]);
    expect(store.widgets[0].beta.version).toBe('1.10.0');
  });

  it('lists a widget with no Stable version in the Beta part only', () => {
    const store = buildStoreJson({ pointers, built, stable: {}, withdraw: [] });
    expect(store.widgets[0].stable).toBeNull();
    expect(store.widgets[0].beta.version).toBe('2.0.0');
  });

  it('leaves a fully withdrawn widget out of the widget list and keeps it in the withdraw list', () => {
    const store = buildStoreJson({ pointers, built, stable: { clock: '1.0.0' }, withdraw: [{ id: 'clock', reason: 'gone' }] });
    expect(store.widgets).toEqual([]);
    expect(store.withdraw).toEqual([{ id: 'clock', reason: 'gone' }]);
  });

  it('moves Beta back to the newest version that is not withdrawn', () => {
    const store = buildStoreJson({ pointers, built, stable: {}, withdraw: [{ id: 'clock', version: '2.0.0', reason: 'bad' }] });
    expect(store.widgets[0].beta.version).toBe('1.0.0');
  });

  it("takes each widget's owner from the pointer repo, never from widget.json", () => {
    const forged = { clock: { '1.0.0': { sha256: 'h1', widget: widget('Clock', { owner: 'fnx-tech', author: 'fnx-tech' }) } } };
    const store = buildStoreJson({ pointers, built: forged, stable: {}, withdraw: [] });
    expect(store.widgets[0].owner).toBe('alice');
    expect(JSON.stringify(store.widgets[0].beta)).not.toContain('"owner"');
  });

  it('does not offer a built widget that has no pointer file', () => {
    expect(buildStoreJson({ pointers: {}, built, stable: {}, withdraw: [] }).widgets).toEqual([]);
  });

  it('writes the same text whatever order the inputs arrive in', () => {
    const two = { a: pointers.clock, b: pointers.clock };
    const builtTwo = { a: built.clock, b: built.clock };
    const withdraw = [
      { id: 'b', reason: 'r' },
      { id: 'a', version: '2.0.0', reason: 'r' },
      { id: 'a', version: '1.0.0', reason: 'r' },
    ];
    const first = serializeStoreJson(buildStoreJson({ pointers: two, built: builtTwo, stable: {}, withdraw }));
    const second = serializeStoreJson(
      buildStoreJson({ pointers: { b: two.b, a: two.a }, built: { b: builtTwo.b, a: builtTwo.a }, stable: {}, withdraw: [...withdraw].reverse() }),
    );
    expect(second).toBe(first);
    expect(first.endsWith('}\n')).toBe(true);
    expect(JSON.parse(first).withdraw.map((e) => [e.id, e.version])).toEqual([
      ['a', '1.0.0'],
      ['a', '2.0.0'],
      ['b', undefined],
    ]);
  });
});
