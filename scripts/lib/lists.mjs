const ID = /^[a-z0-9-]{1,40}$/;
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const REASON_MAX = 200;

export const MESSAGES = {
  'stable-not-object': 'stable.json must be one object from widget id to its Stable version.',
  'stable-bad-id': 'stable.json names a widget id with characters outside lowercase letters, digits and hyphens.',
  'stable-bad-version': 'stable.json names a version that is not three whole numbers joined by dots.',
  'withdraw-not-list': 'withdraw.json must be a list of entries.',
  'withdraw-bad-entry': 'A withdraw.json entry must be an object with "id", an optional "version" and a "reason".',
  'withdraw-bad-id': 'A withdraw.json entry has an id with characters outside lowercase letters, digits and hyphens.',
  'withdraw-bad-version': 'A withdraw.json entry has a version that is not three whole numbers joined by dots.',
  'withdraw-bad-reason': `A withdraw.json entry needs a short reason (a non-empty text of at most ${REASON_MAX} characters).`,
  'stable-no-pointer': 'A widget is on the stable list but has no pointer file.',
  'stable-not-built': 'A widget is on the stable list at a version the store has never built.',
  'stable-and-withdrawn': 'A version is both Stable and withdrawn. Remove one of the two lines.',
};

/** Orders versions numerically: negative when a is older than b. */
export function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] - right[i];
  return 0;
}

export const isVersion = (value) => typeof value === 'string' && VERSION.test(value);
export const isId = (value) => typeof value === 'string' && ID.test(value);

/** True when the withdraw list removes this version: an entry without a version removes every version of its id. */
export function isWithdrawn(withdraw, id, version) {
  return withdraw.some((entry) => entry.id === id && (entry.version === undefined || entry.version === version));
}

/**
 * Checks the two lists. Returns a list of `{ code, message, id?, version? }`; empty when they are fine.
 *
 * - `stable`: the parsed stable.json.
 * - `withdraw`: the parsed withdraw.json.
 * - `pointerIds`: ids that have a pointer file on `main`.
 * - `built`: id -> { version -> anything }, the versions the `store` branch has built.
 */
export function checkLists({ stable, withdraw, pointerIds, built }) {
  const problems = [];
  const add = (code, extra = {}) => problems.push({ code, message: MESSAGES[code], ...extra });

  let stableOk = true;
  if (stable === null || typeof stable !== 'object' || Array.isArray(stable)) {
    add('stable-not-object');
    stableOk = false;
  } else {
    for (const [id, version] of Object.entries(stable)) {
      if (!isId(id)) {
        add('stable-bad-id');
        stableOk = false;
      } else if (!isVersion(version)) {
        add('stable-bad-version', { id });
        stableOk = false;
      }
    }
  }

  let withdrawOk = true;
  if (!Array.isArray(withdraw)) {
    add('withdraw-not-list');
    withdrawOk = false;
  } else {
    for (const entry of withdraw) {
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).some((key) => !['id', 'version', 'reason'].includes(key))) {
        add('withdraw-bad-entry');
        withdrawOk = false;
        continue;
      }
      if (!isId(entry.id)) {
        add('withdraw-bad-id');
        withdrawOk = false;
        continue;
      }
      if (entry.version !== undefined && !isVersion(entry.version)) {
        add('withdraw-bad-version', { id: entry.id });
        withdrawOk = false;
      }
      if (typeof entry.reason !== 'string' || entry.reason.trim() === '' || entry.reason.length > REASON_MAX) {
        add('withdraw-bad-reason', { id: entry.id });
        withdrawOk = false;
      }
    }
  }

  if (stableOk) {
    const pointers = new Set(pointerIds);
    for (const [id, version] of Object.entries(stable)) {
      if (!pointers.has(id)) add('stable-no-pointer', { id });
      if (!Object.hasOwn(built[id] ?? {}, version)) add('stable-not-built', { id, version });
      if (withdrawOk && isWithdrawn(withdraw, id, version)) add('stable-and-withdrawn', { id, version });
    }
  }

  return problems;
}
