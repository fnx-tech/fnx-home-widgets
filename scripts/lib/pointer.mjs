const PATH = /^widgets\/([^/]+)\.json$/;
const ID = /^[a-z0-9-]+$/;
const ID_MAX = 40;
const COMMIT = /^[0-9a-f]{40}$/;
const REPO = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/;
const FOLDER_SEGMENT = /^[A-Za-z0-9._-]+$/;
const FIELDS = ['repo', 'commit', 'folder'];

// Every message is fixed text. Nothing the author wrote is copied into one.
export const MESSAGES = {
  'bad-path': 'The changed file must be named widgets/<id>.json, directly inside the widgets folder.',
  'bad-id': 'The widget id must use only lowercase letters, digits and hyphens.',
  'id-too-long': `The widget id must be at most ${ID_MAX} characters long.`,
  'not-json': 'The pointer file is not valid JSON.',
  'not-object': 'The pointer file must be one JSON object with the fields repo, commit and (optionally) folder.',
  'unknown-field': 'The pointer file has a field other than repo, commit and folder. Remove it.',
  'missing-repo': 'The pointer file has no "repo" field. Add it as owner/name.',
  'missing-commit': 'The pointer file has no "commit" field. Add the full 40-character commit id.',
  'bad-commit': 'The "commit" must be the full 40-character commit id in lowercase hex, never a branch or a tag.',
  'bad-repo': 'The "repo" must be written owner/name, the name of a GitHub repository.',
  'wrong-owner': 'The repo must belong to the pull request author, or to an organisation the author is a public member of.',
  'bad-folder': 'The "folder" must be a plain relative path: no "..", no leading or trailing slash, no backslash.',
  'reserved-id': 'This widget id is used by one of the built-in cards. Choose another id.',
  'sample-id': 'This is the id of the starter or of an example. Choose your own id in widget.json.',
};

export const NEEDS_PERSON = {
  'not-first-author': 'This pointer was first added by someone else. A person must review a change to it.',
  'first-author-unknown': 'Who first added this pointer could not be found. A person must review it.',
  'deleted-pointer': 'A pointer is being deleted. A person must review it and withdraw the widget.',
  'previously-published': 'This widget id was published before and its pointer file is gone from main. A person must review who may use it again.',
};

const sameLogin = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

function validFolder(folder) {
  if (typeof folder !== 'string' || folder === '') return false;
  return folder.split('/').every((segment) => FOLDER_SEGMENT.test(segment) && segment !== '.' && segment !== '..');
}

/**
 * Checks one changed pointer file.
 *
 * - `path`: the changed file's path in the pull request.
 * - `text`: its text at the head commit, or null when the pull request deletes it.
 * - `author`: the pull request author's login.
 * - `changedFiles`: every file the pull request changes, as `{ filename, status }` (the GitHub API's names).
 * - `existing`: null when `path` is not on `main`; otherwise `{ firstAuthor }`, the login of the author of the pull request that added it (null when unknown).
 * - `everPublished`: true when the store has ever built a version of this id, even though the pointer is no longer on `main`; a new pointer for it waits for a person.
 * - `publicOrgs`: the organisations the author is a public member of.
 * - `reservedIds`: ids of the built-in cards.
 * - `sampleIds`: ids of the starter and the examples; checked before `reservedIds`, so a list that holds both reports `sample-id`.
 *
 * `failures` is a list of `{ code, message }`; `needsPerson` is a list of the same shape for the cases that are not errors but stop auto-merge.
 */
export function checkPointer({
  path,
  text,
  author,
  changedFiles = [],
  existing = null,
  everPublished = false,
  publicOrgs = [],
  reservedIds = [],
  sampleIds = [],
}) {
  const failures = [];
  const needsPerson = [];
  const fail = (code) => failures.push({ code, message: MESSAGES[code] });
  const person = (code) => needsPerson.push({ code, message: NEEDS_PERSON[code] });

  const finish = () => {
    const onlyOwnPointer =
      failures.length === 0 &&
      needsPerson.length === 0 &&
      text !== null &&
      changedFiles.length === 1 &&
      changedFiles[0].filename === path &&
      (changedFiles[0].status === 'added' || changedFiles[0].status === 'modified');
    return { ok: failures.length === 0, failures, needsPerson, onlyOwnPointer };
  };

  const match = typeof path === 'string' ? PATH.exec(path) : null;
  if (!match) {
    fail('bad-path');
    return finish();
  }
  const id = match[1];
  if (!ID.test(id)) fail('bad-id');
  else if (id.length > ID_MAX) fail('id-too-long');
  else if (sampleIds.includes(id)) fail('sample-id');
  else if (reservedIds.includes(id)) fail('reserved-id');

  if (text === null) {
    person('deleted-pointer');
    return finish();
  }

  let pointer;
  try {
    pointer = JSON.parse(text);
  } catch {
    fail('not-json');
    return finish();
  }
  if (pointer === null || typeof pointer !== 'object' || Array.isArray(pointer)) {
    fail('not-object');
    return finish();
  }

  if (Object.keys(pointer).some((key) => !FIELDS.includes(key))) fail('unknown-field');

  if (pointer.repo === undefined) fail('missing-repo');
  else {
    const repo = typeof pointer.repo === 'string' ? REPO.exec(pointer.repo) : null;
    if (!repo) fail('bad-repo');
    else {
      const owner = repo[1];
      if (!sameLogin(owner, author) && !publicOrgs.some((org) => sameLogin(org, owner))) fail('wrong-owner');
    }
  }

  if (pointer.commit === undefined) fail('missing-commit');
  else if (typeof pointer.commit !== 'string' || !COMMIT.test(pointer.commit)) fail('bad-commit');

  if (pointer.folder !== undefined && !validFolder(pointer.folder)) fail('bad-folder');

  if (!existing && everPublished) person('previously-published');
  if (existing) {
    if (existing.firstAuthor == null) person('first-author-unknown');
    else if (!sameLogin(existing.firstAuthor, author)) person('not-first-author');
  }

  return finish();
}
