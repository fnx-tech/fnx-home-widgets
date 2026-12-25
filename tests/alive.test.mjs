import { describe, expect, it } from 'vitest';
import { checkAlive, commitState, GONE_REASON } from '../scripts/check-alive.mjs';

const pointers = {
  clock: { repo: 'sara/clock', commit: 'a'.repeat(40) },
  tools: { repo: 'sara/tools', commit: 'b'.repeat(40) },
};
const answer = (status) => async () => ({ status });

describe('daily check that pinned commits exist', () => {
  it('a vanished commit adds the widget to the withdraw list once, and a rate-limit error adds nothing', async () => {
    const state = async (repo) => (repo === 'sara/clock' ? 'gone' : 'error');
    const first = await checkAlive({ pointers, withdraw: [], stable: {}, state });
    expect(first.withdraw).toEqual([{ id: 'clock', reason: GONE_REASON }]);
    expect(first.gone).toEqual(['clock']);
    expect(first.errors).toEqual(['tools']);

    const second = await checkAlive({ pointers, withdraw: first.withdraw, stable: {}, state });
    expect(second.withdraw).toEqual(first.withdraw);
    expect(second.gone).toEqual([]);
  });

  it('keeps the entries already on the list and drops the vanished widget from the stable list', async () => {
    const withdraw = [{ id: 'old', version: '1.0.0', reason: 'broken' }];
    const result = await checkAlive({
      pointers,
      withdraw,
      stable: { clock: '1.0.0', tools: '2.0.0' },
      state: async (repo) => (repo === 'sara/clock' ? 'gone' : 'alive'),
    });
    expect(result.withdraw).toEqual([...withdraw, { id: 'clock', reason: GONE_REASON }]);
    expect(result.stable).toEqual({ tools: '2.0.0' });
  });

  it('withdraws a widget that has only a version on the list as a whole', async () => {
    const withdraw = [{ id: 'clock', version: '1.0.0', reason: 'broken' }];
    const result = await checkAlive({ pointers: { clock: pointers.clock }, withdraw, stable: {}, state: async () => 'gone' });
    expect(result.withdraw).toHaveLength(2);
  });

  it('reads GitHub answers: 200 alive, 404 and 422 gone, anything else or a network failure an error', async () => {
    expect(await commitState('a/b', 'c', { fetchFn: answer(200) })).toBe('alive');
    expect(await commitState('a/b', 'c', { fetchFn: answer(404) })).toBe('gone');
    expect(await commitState('a/b', 'c', { fetchFn: answer(422) })).toBe('gone');
    expect(await commitState('a/b', 'c', { fetchFn: answer(403) })).toBe('error');
    expect(await commitState('a/b', 'c', { fetchFn: answer(429) })).toBe('error');
    expect(await commitState('a/b', 'c', { fetchFn: answer(503) })).toBe('error');
    expect(
      await commitState('a/b', 'c', {
        fetchFn: async () => {
          throw new Error('offline');
        },
      }),
    ).toBe('error');
  });
});
