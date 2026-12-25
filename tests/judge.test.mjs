import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadRulebook } from '../checker/load.mjs';
import { judge, upsertComment } from '../scripts/judge.mjs';
import { MARKER } from '../scripts/lib/comment.mjs';

const book = loadRulebook();
const HEAD = 'a'.repeat(40);
const read = { headSha: HEAD, draft: false, pointerResult: { ok: true, failures: [], needsPerson: [], onlyOwnPointer: true } };

// Bytes gzip cannot shrink, so the compressed size stays near the raw size.
function incompressible(length) {
  const bytes = new Uint8Array(length);
  let state = 12345;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    bytes[i] = state >>> 24;
  }
  return bytes;
}

const passing = {
  rules: { findings: [] },
  arabic: { findings: [], missingKeys: [] },
  version: { findings: [] },
  license: { findings: [] },
  audit: { couldNotCheck: false, critical: [], listed: {} },
};

function artifact({ widget, checks = passing, result = { ok: true, code: 'built' }, extra = {} }) {
  const dir = mkdtempSync(join(tmpdir(), 'judge-'));
  writeFileSync(join(dir, 'result.json'), JSON.stringify(result));
  writeFileSync(join(dir, 'checks.json'), JSON.stringify({ ...checks, ...extra }));
  writeFileSync(join(dir, 'widget.js'), widget);
  return dir;
}

describe('judge', () => {
  it('an artifact claiming pass with a file whose recomputed size is over the limit is judged fail', async () => {
    const dir = artifact({ widget: incompressible(600000), extra: { size: { ok: true, bytes: 1, line: '1 KB of 500 KB' } } });
    const verdict = await judge({ read, builtDir: dir, book });
    expect(verdict.ok).toBe(false);
    expect(verdict.size.ok).toBe(false);
    expect(verdict.size.bytes).toBeGreaterThan(500000);
    expect(verdict.checks.every((check) => check.status === 'pass')).toBe(true);
    expect(verdict.onlyOwnPointer).toBe(false);
  });

  it('a small file with every check passing is judged pass, with the size and fingerprint computed here', async () => {
    const widget = 'console.log("hi");\n';
    const verdict = await judge({ read, builtDir: artifact({ widget }), book });
    expect(verdict.ok).toBe(true);
    expect(verdict.onlyOwnPointer).toBe(true);
    expect(verdict.sha256).toBe(createHash('sha256').update(widget).digest('hex'));
    expect(verdict.size.limit).toBe(500000);
    expect(verdict.size.bytes).toBeLessThan(100);
  });

  it('downloads from the load run count toward the size', async () => {
    const dir = artifact({ widget: 'x' });
    mkdirSync(join(dir, 'downloads'));
    writeFileSync(join(dir, 'downloads', '0'), incompressible(600000));
    writeFileSync(join(dir, 'downloads.json'), JSON.stringify([{ address: 'https://example.com/big.js' }]));
    const verdict = await judge({ read, builtDir: dir, book });
    expect(verdict.size.bytes).toBeGreaterThan(500000);
    expect(verdict.ok).toBe(false);
  });

  it('a check the artifact does not report fails, and a finding from another check is ignored', async () => {
    const forged = { ...passing, rules: { findings: [{ rule: 'WR-06', level: 'fail', code: 'size-over', detail: {} }] } };
    const { version: _dropped, ...withoutVersion } = forged;
    const verdict = await judge({ read, builtDir: artifact({ widget: 'x', checks: withoutVersion }), book });
    expect(verdict.checks.find((check) => check.id === 'rules').findings).toEqual([]);
    expect(verdict.checks.find((check) => check.id === 'version')).toMatchObject({ status: 'fail', notReported: true });
    expect(verdict.ok).toBe(false);
  });

  it('a failing finding, a skipped one and a critical package each fail their check', async () => {
    const checks = {
      ...passing,
      rules: { findings: [{ rule: 'WR-08', level: 'skipped', code: 'skipped-load', detail: {} }] },
      arabic: { findings: [{ rule: 'WR-03', level: 'fail', code: 'words-key-missing-ar', detail: { key: 'a' } }], missingKeys: ['a'] },
      audit: { couldNotCheck: false, critical: [{ package: 'left-pad', advisories: [1] }], listed: {} },
    };
    const verdict = await judge({ read, builtDir: artifact({ widget: 'x', checks }), book });
    const status = Object.fromEntries(verdict.checks.map((check) => [check.id, check.status]));
    expect(status).toEqual({ rules: 'fail', arabic: 'fail', version: 'pass', license: 'pass', audit: 'fail' });
  });

  it('a failed pointer or build stops before the checks, and a pull request without a pointer passes', async () => {
    const badPointer = { ...read, pointerResult: { ok: false, failures: [{ code: 'bad-commit' }], needsPerson: [], onlyOwnPointer: false } };
    expect(await judge({ read: badPointer, builtDir: null, book })).toMatchObject({ ok: false, build: null, checks: [] });
    const failedBuild = artifact({ widget: 'x', result: { ok: false, code: 'buildFailed' } });
    expect(await judge({ read, builtDir: failedBuild, book })).toMatchObject({ ok: false, build: { ok: false, code: 'buildFailed' }, checks: [] });
    expect(await judge({ read: { headSha: HEAD, pointerResult: null }, builtDir: null, book })).toMatchObject({ ok: true, noPointer: true });
  });
});

describe('writing the comment', () => {
  const response = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });

  it('edits the comment the Actions bot wrote earlier and creates one when none exists', async () => {
    const calls = [];
    const fetchImpl = async (url, options = {}) => {
      calls.push({ url, method: options.method ?? 'GET' });
      if (!options.method) {
        return response([
          { id: 1, user: { login: 'someone' }, body: MARKER },
          { id: 2, user: { login: 'github-actions[bot]' }, body: `${MARKER} old` },
        ]);
      }
      return response({});
    };
    await upsertComment({ repo: 'o/r', number: 5, token: 't', body: 'new', fetchImpl });
    expect(calls.at(-1)).toEqual({ url: 'https://api.github.com/repos/o/r/issues/comments/2', method: 'PATCH' });

    calls.length = 0;
    const empty = async (url, options = {}) => {
      calls.push({ url, method: options.method ?? 'GET' });
      return response([]);
    };
    await upsertComment({ repo: 'o/r', number: 5, token: 't', body: 'new', fetchImpl: empty });
    expect(calls.at(-1)).toEqual({ url: 'https://api.github.com/repos/o/r/issues/5/comments', method: 'POST' });
  });
});
