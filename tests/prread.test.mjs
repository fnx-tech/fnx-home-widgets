import { describe, expect, it } from 'vitest';
import { outputLines, readPullRequest } from '../scripts/pr-read.mjs';

const COMMIT = 'd'.repeat(40);
const OLD_COMMIT = 'e'.repeat(40);
const reservedIds = ['clock'];

/** A fake GitHub: `routes` maps a path prefix to a body; text bodies are served for the raw reads. */
function fake({ files, pointerText, onBase = null, store = null, built = null, withdraw = null, orgs = [], firstAuthor = 'ada' }) {
  const seen = [];
  const reply = (body, status = 200, headers = {}) => ({
    ok: status < 400,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
    text: async () => body,
  });
  const fetchImpl = async (url, options) => {
    const path = url.replace('https://api.github.com', '');
    seen.push({ path, accept: options.headers.accept });
    if (path.startsWith('/repos/fnx/store/pulls/9/files')) return reply(files);
    if (path === '/repos/fnx/store/pulls/9')
      return reply({ user: { login: 'ada' }, draft: false, head: { sha: 'f'.repeat(40), repo: { full_name: 'ada/store' } }, base: { ref: 'main' } });
    if (path.startsWith('/repos/ada/store/contents/')) return reply(pointerText);
    if (path.startsWith('/repos/fnx/store/contents/store.json')) return store === null ? reply('', 404) : reply(JSON.stringify(store));
    if (path.startsWith('/repos/fnx/store/contents/built.json')) return built === null ? reply('', 404) : reply(JSON.stringify(built));
    if (path.startsWith('/repos/fnx/store/contents/withdraw.json')) return withdraw === null ? reply('', 404) : reply(JSON.stringify(withdraw));
    if (path.startsWith('/repos/fnx/store/contents/')) return onBase === null ? reply('', 404) : reply(onBase);
    if (path.startsWith('/repos/fnx/store/commits/') && path.endsWith('/pulls')) return reply([{ user: { login: firstAuthor } }]);
    if (path.startsWith('/repos/fnx/store/commits?')) return reply([{ sha: '1'.repeat(40), author: { login: firstAuthor } }]);
    if (path.startsWith('/users/ada/orgs')) return reply(orgs.map((login) => ({ login })));
    return reply('', 404);
  };
  return { fetchImpl, seen };
}

const pointer = (overrides = {}) => JSON.stringify({ repo: 'ada/clock-card', commit: COMMIT, ...overrides });
const run = (setup) => readPullRequest({ repo: 'fnx/store', number: 9, token: 't', reservedIds, fetchImpl: setup.fetchImpl });

describe('reading a pull request through the API', () => {
  it('a new pointer of the author passes and gives the build job its fixed values', async () => {
    const result = await run(fake({ files: [{ filename: 'widgets/my-card.json', status: 'added' }], pointerText: pointer() }));
    expect(result.pointerResult).toMatchObject({ ok: true, onlyOwnPointer: true });
    expect(result.commitChanged).toBe(true);
    expect(outputLines(result)).toEqual([
      'build=true',
      'repo=ada/clock-card',
      `commit=${COMMIT}`,
      'folder=',
      'id=my-card',
      'commit-changed=true',
      'highest-version=',
    ]);
  });

  it('a pointer already on main is not new, the commit change and the store version are read, and a first author who is someone else waits for a person', async () => {
    const store = { widgets: [{ id: 'my-card', versions: [{ version: '1.0.0' }, { version: '1.2.0' }] }] };
    const result = await run(
      fake({
        files: [{ filename: 'widgets/my-card.json', status: 'modified' }],
        pointerText: pointer(),
        onBase: pointer({ commit: OLD_COMMIT }),
        store,
        firstAuthor: 'bob',
      }),
    );
    expect(result.commitChanged).toBe(true);
    expect(result.highestVersion).toBe('1.2.0');
    expect(result.pointerResult.needsPerson.map((entry) => entry.code)).toEqual(['not-first-author']);
    expect(result.pointerResult.onlyOwnPointer).toBe(false);
  });

  it('an organisation the author is a public member of may own the repo', async () => {
    const result = await run(
      fake({ files: [{ filename: 'widgets/my-card.json', status: 'added' }], pointerText: pointer({ repo: 'class-org/card' }), orgs: ['class-org'] }),
    );
    expect(result.pointerResult.ok).toBe(true);
  });

  it('a built-in card id is refused, a bad pointer gives no build, and two changed pointers fail', async () => {
    const reserved = await run(fake({ files: [{ filename: 'widgets/clock.json', status: 'added' }], pointerText: pointer() }));
    expect(reserved.pointerResult.failures.map((failure) => failure.code)).toContain('reserved-id');
    expect(outputLines(reserved)).toEqual(['build=false']);

    const two = await run(
      fake({
        files: [
          { filename: 'widgets/a.json', status: 'added' },
          { filename: 'widgets/b.json', status: 'added' },
        ],
        pointerText: pointer(),
      }),
    );
    expect(two.pointerResult.ok).toBe(false);
    expect(two.pointerResult.failures.map((failure) => failure.code)).toContain('many-pointers');
  });

  it('a pull request that changes nothing in widgets/ has no pointer result', async () => {
    const result = await run(fake({ files: [{ filename: 'README.md', status: 'modified' }], pointerText: '' }));
    expect(result.pointerResult).toBeNull();
    expect(outputLines(result)).toEqual(['build=false']);
  });

  it('a withdrawn version stays in the highest number, read from built.json and withdraw.json, even when store.json no longer lists it', async () => {
    const store = { widgets: [{ id: 'my-card', versions: [{ version: '1.0.0' }] }], withdraw: [] };
    const built = { 'my-card': { '1.0.0': {}, '1.4.0': {} } };
    const setup = {
      files: [{ filename: 'widgets/my-card.json', status: 'modified' }],
      pointerText: pointer(),
      onBase: pointer({ commit: OLD_COMMIT }),
      store,
      built,
    };
    expect((await run(fake(setup))).highestVersion).toBe('1.4.0');
    const byWithdraw = await run(fake({ ...setup, built: null, withdraw: [{ id: 'my-card', version: '2.0.0', reason: 'x' }] }));
    expect(byWithdraw.highestVersion).toBe('2.0.0');
  });

  it('a change of repo or of folder counts as a change, a repeated pointer does not', async () => {
    const base = { files: [{ filename: 'widgets/my-card.json', status: 'modified' }] };
    const same = await run(fake({ ...base, pointerText: pointer(), onBase: pointer() }));
    expect(same.commitChanged).toBe(false);
    const otherFolder = await run(fake({ ...base, pointerText: pointer({ folder: 'x' }), onBase: pointer() }));
    expect(otherFolder.commitChanged).toBe(true);
    const otherRepo = await run(fake({ ...base, pointerText: pointer({ repo: 'ada/other' }), onBase: pointer() }));
    expect(otherRepo.commitChanged).toBe(true);
  });

  it('a pointer deleted from main but once built waits for a person when it comes back', async () => {
    const files = [{ filename: 'widgets/my-card.json', status: 'added' }];
    const again = await run(fake({ files, pointerText: pointer(), built: { 'my-card': { '1.0.0': {} } } }));
    expect(again.pointerResult.needsPerson.map((entry) => entry.code)).toEqual(['previously-published']);
    expect(again.pointerResult.onlyOwnPointer).toBe(false);
    const fresh = await run(fake({ files, pointerText: pointer(), built: { other: { '1.0.0': {} } } }));
    expect(fresh.pointerResult.needsPerson).toEqual([]);
  });
});
