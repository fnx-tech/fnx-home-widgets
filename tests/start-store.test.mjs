import { describe, expect, it } from 'vitest';
import { startStore } from '../scripts/start-store.mjs';

const fake = (status = 204) => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: status < 300, status };
  };
  return { calls, fetchImpl };
};

describe('starting the store workflow again', () => {
  it('dispatches store.yml on main with the tried ids as the input', async () => {
    const github = fake();
    await startStore({ repo: 'o/r', token: 't', tried: 'clock,notes', fetchImpl: github.fetchImpl });
    expect(github.calls).toHaveLength(1);
    expect(github.calls[0].url).toBe('https://api.github.com/repos/o/r/actions/workflows/store.yml/dispatches');
    expect(JSON.parse(github.calls[0].init.body)).toEqual({ ref: 'main', inputs: { tried: 'clock,notes' } });
  });

  it('refuses an empty, odd or too long tried list before any request', async () => {
    const github = fake();
    for (const tried of ['', undefined, 'Bad;id', 'a,,b'])
      await expect(startStore({ repo: 'o/r', token: 't', tried, fetchImpl: github.fetchImpl })).rejects.toThrow('tried list');
    expect(github.calls).toHaveLength(0);
  });

  it('fails when GitHub refuses the dispatch', async () => {
    await expect(startStore({ repo: 'o/r', token: 't', tried: 'clock', fetchImpl: fake(403).fetchImpl })).rejects.toThrow('403');
  });
});
