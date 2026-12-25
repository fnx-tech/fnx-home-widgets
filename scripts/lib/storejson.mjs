import { compareVersions, isWithdrawn } from './lists.mjs';

export const STORE_VERSION = 1;

const entryOf = (id, version, record) => ({
  version,
  name: { en: record.widget.name.en, ar: record.widget.name.ar },
  author: record.widget.author,
  sizes: record.widget.sizes.map(({ w, h }) => ({ w, h })),
  outside: record.widget.outside.map(({ address, reason, when }) => ({ address, reason: { en: reason.en, ar: reason.ar }, when })),
  file: `${id}/${version}.js`,
  icon: `${id}/${version}.svg`,
  sha256: record.sha256,
});

function byIdThenVersion(a, b) {
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return compareVersions(a.version ?? '0.0.0', b.version ?? '0.0.0');
}

/**
 * Builds the object written to `store.json`.
 *
 * - `pointers`: id -> pointer, the widgets that exist on `main`. A built widget with no pointer is not offered. The pointer's `repo` ("owner/name") gives each widget's `owner`.
 * - `built`: id -> version -> `{ sha256, widget }`, where `widget` is the parsed widget.json of that built version.
 * - `stable`: the parsed stable.json (id -> version).
 * - `withdraw`: the parsed withdraw.json.
 * - `collections`: the parsed collections.json, `{ id, name: { en, ar }, widgets: [id] }` each. Copied whole; whoever reads one skips an id the store does not list.
 *
 * Per widget: `versions` lists every built version that is not withdrawn; `beta` is the newest of them; `stable` is the listed version or null.
 * A widget with no version left is left out. The withdraw list is copied whole so homepages that hold a withdrawn widget remove it.
 */
export function buildStoreJson({ pointers, built, stable, withdraw, collections = [] }) {
  const widgets = [];
  for (const id of Object.keys(pointers).sort()) {
    const records = built[id] ?? {};
    const versions = Object.keys(records)
      .filter((version) => !isWithdrawn(withdraw, id, version))
      .sort(compareVersions);
    if (versions.length === 0) continue;

    const newest = versions[versions.length - 1];
    const stableVersion = stable[id];
    const stableOffered = stableVersion !== undefined && versions.includes(stableVersion);

    widgets.push({
      id,
      owner: pointers[id].repo.split('/')[0],
      beta: entryOf(id, newest, records[newest]),
      stable: stableOffered ? entryOf(id, stableVersion, records[stableVersion]) : null,
      versions: versions.map((version) => ({
        version,
        file: `${id}/${version}.js`,
        icon: `${id}/${version}.svg`,
        sha256: records[version].sha256,
      })),
    });
  }

  const sortedWithdraw = withdraw
    .map((entry) => (entry.version === undefined ? { id: entry.id, reason: entry.reason } : { id: entry.id, version: entry.version, reason: entry.reason }))
    .sort(byIdThenVersion);

  const copiedCollections = collections.map((collection) => ({
    id: collection.id,
    name: { en: collection.name.en, ar: collection.name.ar },
    widgets: [...collection.widgets],
  }));

  return { storeVersion: STORE_VERSION, widgets, withdraw: sortedWithdraw, collections: copiedCollections };
}

/** One stable text form, so a changed store.json reads cleanly in a diff. */
export function serializeStoreJson(store) {
  return `${JSON.stringify(store, null, 2)}\n`;
}
