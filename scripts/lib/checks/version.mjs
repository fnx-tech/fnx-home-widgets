import { compareVersions, isVersion } from '../lists.mjs';
import { runRules } from './rules.mjs';

/** The highest version `store.json` lists for the id, withdrawn ones included: a version's files are named by it and cached for a year, so a withdrawn number is never reused. Null for a widget the store has never had. */
export function highestStoreVersion(store, id) {
  const widget = store?.widgets?.find((candidate) => candidate.id === id);
  if (!widget) return null;
  const listed = (widget.versions ?? []).map((entry) => entry.version);
  return listed.sort(compareVersions).at(-1) ?? null;
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The highest version ever published for the id: the versions store.json lists, every version in built.json (the record of all builds, withdrawn ones included)
 * and every version named by a withdraw entry, in store.json or in `withdraw` (the parsed withdraw.json of main). Null for a widget the store has never had.
 */
export function highestPublishedVersion({ store = null, built = null, withdraw = [] }, id) {
  const found = [];
  const widget = store?.widgets?.find((candidate) => candidate.id === id);
  for (const entry of widget?.versions ?? []) found.push(entry.version);
  if (isObject(built) && Object.hasOwn(built, id) && isObject(built[id])) found.push(...Object.keys(built[id]));
  const entries = [...(Array.isArray(store?.withdraw) ? store.withdraw : []), ...(Array.isArray(withdraw) ? withdraw : [])];
  for (const entry of entries) if (isObject(entry) && entry.id === id && typeof entry.version === 'string') found.push(entry.version);
  return found.filter(isVersion).sort(compareVersions).at(-1) ?? null;
}

/**
 * Version bump: when the pointer's commit changed, widget.json's version must be higher than the store's highest for this id.
 * `store` is the parsed store.json of the `store` branch, `built` its built.json, `withdraw` main's withdraw.json, `commitChanged` is whether the pointer's commit differs from the one on `main`.
 */
export function checkVersion({ info, store, built = null, withdraw = [], commitChanged, id = info?.id }, book) {
  return runRules({ info, commitChanged, highestVersion: highestPublishedVersion({ store, built, withdraw }, id) }, ['WR-11'], book);
}
