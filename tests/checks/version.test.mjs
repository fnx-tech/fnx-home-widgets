import { describe, expect, it } from 'vitest';
import { goodInput } from '../../checker/fixtures/cases.mjs';
import { checkVersion, highestPublishedVersion, highestStoreVersion } from '../../scripts/lib/checks/version.mjs';

const store = {
  widgets: [{ id: 'clock-plus', versions: [{ version: '1.2.0' }, { version: '1.10.0' }, { version: '1.9.0' }] }],
  withdraw: [],
};
const info = (version) => ({ ...goodInput().info, version });

describe('version bump check', () => {
  it('the highest version is compared as numbers and counts a withdrawn one', () => {
    expect(highestStoreVersion(store, 'clock-plus')).toBe('1.10.0');
    expect(highestStoreVersion({ ...store, withdraw: [{ id: 'clock-plus', version: '1.10.0', reason: 'x' }] }, 'clock-plus')).toBe('1.10.0');
    expect(highestStoreVersion(store, 'other')).toBeNull();
  });

  it('a withdrawn newest version still blocks reusing its number', async () => {
    const withdrawn = { ...store, withdraw: [{ id: 'clock-plus', version: '1.10.0', reason: 'x' }] };
    expect((await checkVersion({ info: info('1.10.0'), store: withdrawn, commitChanged: true })).ok).toBe(false);
    expect((await checkVersion({ info: info('1.11.0'), store: withdrawn, commitChanged: true })).ok).toBe(true);
  });

  it('a changed commit with the same version fails; a higher version passes', async () => {
    const same = await checkVersion({ info: info('1.10.0'), store, commitChanged: true });
    expect(same.ok).toBe(false);
    expect(same.findings[0].code).toBe('version-not-raised');
    expect((await checkVersion({ info: info('1.9.9'), store, commitChanged: true })).ok).toBe(false);
    expect((await checkVersion({ info: info('1.11.0'), store, commitChanged: true })).ok).toBe(true);
  });

  it('the same commit passes whatever the version, and a brand-new widget has no old version', async () => {
    expect((await checkVersion({ info: info('1.10.0'), store, commitChanged: false })).ok).toBe(true);
    expect((await checkVersion({ info: info('0.1.0'), store: { widgets: [], withdraw: [] }, commitChanged: true })).ok).toBe(true);
  });

  it('a withdrawn number is read from built.json and withdraw.json when store.json no longer lists it', async () => {
    const listed = { widgets: [{ id: 'clock-plus', versions: [{ version: '1.2.0' }] }], withdraw: [] };
    const built = { 'clock-plus': { '1.2.0': {}, '1.10.0': {} } };
    expect(highestPublishedVersion({ store: listed, built }, 'clock-plus')).toBe('1.10.0');
    expect(highestPublishedVersion({ store: null, built: null, withdraw: [{ id: 'clock-plus', version: '2.0.0', reason: 'x' }] }, 'clock-plus')).toBe('2.0.0');
    expect(highestPublishedVersion({ store: listed, built }, 'other')).toBeNull();
    expect(highestPublishedVersion({ built: JSON.parse('{"__proto__":{"9.9.9":1}}') }, 'x')).toBeNull();
    expect((await checkVersion({ info: info('1.10.0'), store: listed, built, commitChanged: true })).ok).toBe(false);
    expect((await checkVersion({ info: info('1.11.0'), store: listed, built, commitChanged: true })).ok).toBe(true);
  });
});
