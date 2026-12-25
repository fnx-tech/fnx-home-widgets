import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkLists, compareVersions, isWithdrawn, MESSAGES } from '../scripts/lib/lists.mjs';

const built = { clock: { '1.0.0': 'x', '2.0.0': 'y' } };
const base = { stable: { clock: '1.0.0' }, withdraw: [], pointerIds: ['clock'], built };
const codes = (over) => checkLists({ ...base, ...over }).map((problem) => problem.code);

describe('lists check', () => {
  it('passes the real, empty lists of the repo', () => {
    const root = join(import.meta.dirname, '..');
    const stable = JSON.parse(readFileSync(join(root, 'stable.json'), 'utf8'));
    const withdraw = JSON.parse(readFileSync(join(root, 'withdraw.json'), 'utf8'));
    expect(checkLists({ stable, withdraw, pointerIds: [], built: {} })).toEqual([]);
  });

  it('passes a Stable version the store built', () => {
    expect(codes({})).toEqual([]);
  });

  it('Stable naming a version the store never built fails', () => {
    const problems = checkLists({ ...base, stable: { clock: '3.0.0' } });
    expect(problems).toEqual([{ code: 'stable-not-built', message: MESSAGES['stable-not-built'], id: 'clock', version: '3.0.0' }]);
  });

  it('Stable naming a widget the store never built at all fails', () => {
    expect(codes({ stable: { clock: '1.0.0' }, built: {} })).toEqual(['stable-not-built']);
  });

  it('Stable naming an id with no pointer file fails', () => {
    expect(codes({ pointerIds: [] })).toEqual(['stable-no-pointer']);
  });

  it('a version that is both Stable and withdrawn fails, whether by id or by id and version', () => {
    expect(codes({ withdraw: [{ id: 'clock', reason: 'gone' }] })).toEqual(['stable-and-withdrawn']);
    expect(codes({ withdraw: [{ id: 'clock', version: '1.0.0', reason: 'bad' }] })).toEqual(['stable-and-withdrawn']);
  });

  it('withdrawing a different version than the Stable one is fine', () => {
    expect(codes({ withdraw: [{ id: 'clock', version: '2.0.0', reason: 'bad' }] })).toEqual([]);
  });

  it('fails badly formed stable.json with its own messages', () => {
    expect(codes({ stable: [] })).toEqual(['stable-not-object']);
    expect(codes({ stable: null })).toEqual(['stable-not-object']);
    expect(codes({ stable: { Clock: '1.0.0' } })).toEqual(['stable-bad-id']);
    expect(codes({ stable: { clock: '1.0' } })).toEqual(['stable-bad-version']);
    expect(codes({ stable: { clock: 1 } })).toEqual(['stable-bad-version']);
  });

  it('fails badly formed withdraw.json with its own messages', () => {
    expect(codes({ withdraw: {} })).toEqual(['withdraw-not-list']);
    expect(codes({ withdraw: ['clock'] })).toEqual(['withdraw-bad-entry']);
    expect(codes({ withdraw: [{ id: 'clock', reason: 'x', extra: 1 }] })).toEqual(['withdraw-bad-entry']);
    expect(codes({ withdraw: [{ id: 'Clock', reason: 'x' }] })).toEqual(['withdraw-bad-id']);
    expect(codes({ withdraw: [{ id: 'other', version: 'v2', reason: 'x' }] })).toEqual(['withdraw-bad-version']);
    expect(codes({ withdraw: [{ id: 'other' }] })).toEqual(['withdraw-bad-reason']);
    expect(codes({ withdraw: [{ id: 'other', reason: ' ' }] })).toEqual(['withdraw-bad-reason']);
    expect(codes({ withdraw: [{ id: 'other', reason: 'x'.repeat(201) }] })).toEqual(['withdraw-bad-reason']);
  });

  it('isWithdrawn matches a whole id or one version only', () => {
    const withdraw = [
      { id: 'a', reason: 'r' },
      { id: 'b', version: '1.0.0', reason: 'r' },
    ];
    expect(isWithdrawn(withdraw, 'a', '9.9.9')).toBe(true);
    expect(isWithdrawn(withdraw, 'b', '1.0.0')).toBe(true);
    expect(isWithdrawn(withdraw, 'b', '1.0.1')).toBe(false);
    expect(isWithdrawn(withdraw, 'c', '1.0.0')).toBe(false);
  });

  it('compares versions as numbers, not text', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('2.0.0', '10.0.0')).toBeLessThan(0);
    expect(compareVersions('1.2.3', '1.2.3')).toBe(0);
  });
});
