import { describe, expect, it } from 'vitest';
import { embeddedLine, readEmbedded, withoutEmbedded } from '../checker/embedded.mjs';

const info = { id: 'x', name: { en: 'X', ar: 'س' }, version: '1.0.0' };
const words = { en: { a: 'ends */ here' }, ar: { a: 'نهاية' } };

describe('the first line of the built file', () => {
  it('writes one line that reads back as the same info and words, even when a word contains the comment end', () => {
    const line = embeddedLine(info, words);
    expect(line.endsWith(' */\n')).toBe(true);
    expect(line.slice(0, -1)).not.toContain('\n');
    expect(readEmbedded(`${line}code();`)).toEqual({ info, words });
  });

  it('is absent when the line is not first, not JSON, or not an object', () => {
    expect(readEmbedded(`code();\n${embeddedLine(info, words)}`)).toBeNull();
    expect(readEmbedded('/*! fnx-widget nope */\ncode')).toBeNull();
    expect(readEmbedded('/*! fnx-widget [1] */\ncode')).toBeNull();
  });

  it('leaves a missing language as null and strips only the first line', () => {
    expect(readEmbedded('/*! fnx-widget {"id":"x","words":{"en":{"a":"b"}}} */\ncode')).toEqual({ info: { id: 'x' }, words: { en: { a: 'b' }, ar: null } });
    expect(withoutEmbedded(`${embeddedLine(info, words)}code();`)).toBe('code();');
    expect(withoutEmbedded('code();')).toBe('code();');
  });
});
