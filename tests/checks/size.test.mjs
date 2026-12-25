import { describe, expect, it } from 'vitest';
import { gzipSize } from '../../checker/checker.mjs';
import { loadRulebook } from '../../checker/load.mjs';
import { checkSize, sizeLine } from '../../scripts/lib/checks/size.mjs';

const book = loadRulebook();
const limited = (bytes) => ({ ...book, rules: { ...book.rules, limits: { ...book.rules.limits, sizeBytes: bytes } } });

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

describe('size check', () => {
  it('a file over 500,000 compressed bytes fails and reports both numbers', async () => {
    const entry = { bytes: incompressible(600000) };
    const result = await checkSize({ entry });
    expect(result.limit).toBe(500000);
    expect(result.bytes).toBeGreaterThan(500000);
    expect(result.ok).toBe(false);
    const finding = result.findings.find((candidate) => candidate.code === 'size-over');
    expect(finding.message.en).toContain(String(result.bytes));
    expect(finding.message.en).toContain('500000');
  });

  it('one byte over the limit fails and exactly at the limit passes', async () => {
    const entry = { bytes: incompressible(3000) };
    const own = await gzipSize(entry.bytes);
    expect((await checkSize({ entry }, limited(own))).ok).toBe(true);
    const over = await checkSize({ entry }, limited(own - 1));
    expect(over.ok).toBe(false);
    expect(over.bytes).toBe(own);
    expect(over.limit).toBe(own - 1);
  });

  it('counts what the widget downloaded while opening, except the shared React file', async () => {
    const entry = { bytes: incompressible(3000) };
    const extra = incompressible(2000);
    const total = (await gzipSize(entry.bytes)) + (await gzipSize(extra));
    const downloads = [{ address: 'https://api.example.com/data.bin', bytes: extra }];
    expect((await checkSize({ entry, downloads }, limited(total))).ok).toBe(true);
    expect((await checkSize({ entry, downloads }, limited(total - 1))).ok).toBe(false);
    const shared = [{ address: book.rules.sharedReact.address, bytes: extra }];
    expect((await checkSize({ entry, downloads: shared }, limited(await gzipSize(entry.bytes)))).ok).toBe(true);
  });

  it('writes the line for the comment, rounded up, and fails when there is no file to measure', async () => {
    expect(sizeLine(182000, 500000)).toBe('182 KB of 500 KB');
    expect(sizeLine(500001, 500000)).toBe('501 KB of 500 KB');
    const none = await checkSize({ entry: null });
    expect(none.ok).toBe(false);
    expect(none.line).toBeNull();
  });
});
