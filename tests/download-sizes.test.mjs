import { describe, expect, it } from 'vitest';
import { gzipSize, runChecks } from '../checker/checker.mjs';
import { goodInput } from '../checker/fixtures/cases.mjs';
import { loadRulebook } from '../checker/load.mjs';
import { frameProbe } from '../test-page/frame-probe.mjs';

const book = loadRulebook();
const run = (input, where = 'test-page') => runChecks(input, { ...book, where });
const picture = 'https://api.example.com/logo.png';

describe('size of downloads the browser reports', () => {
  it('adds the reported size of an image or font to the size', async () => {
    const plain = await run(goodInput());
    const counted = await run({ ...goodInput(), resources: [{ address: picture, bytes: 4000 }] });
    expect(counted.size.bytes).toBe(plain.size.bytes + 4000);
  });

  it('counts a file once when the page also read its body', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const input = { ...goodInput(), downloads: [{ address: picture, bytes }], resources: [{ address: picture, bytes: 999 }] };
    const result = await run(input);
    expect(result.size.bytes).toBe((await run(goodInput())).size.bytes + (await gzipSize(bytes)));
  });

  it('leaves the shared React file out', async () => {
    const shared = book.rules.sharedReact.address;
    const result = await run({ ...goodInput(), resources: [{ address: shared, bytes: 90000 }], sizeUnknown: [shared] });
    expect(result.size.bytes).toBe((await run(goodInput())).size.bytes);
    expect(result.findings.some((finding) => finding.code === 'size-unknown')).toBe(false);
  });

  it('counts a file with the shared React name from any other address', async () => {
    const other = `https://cdn.example.com/${book.rules.sharedReact.name}`;
    const bytes = new Uint8Array(Array.from({ length: 4000 }, (_, index) => (index * 7919) % 251));
    const result = await run({ ...goodInput(), downloads: [{ address: other, bytes }] });
    expect(result.size.bytes).toBe((await run(goodInput())).size.bytes + (await gzipSize(bytes)));
  });

  it('notes a download of unknown size, with the address, instead of counting 0 silently', async () => {
    const address = 'https://fonts.example.org/a.woff2';
    const result = await run({ ...goodInput(), sizeUnknown: [address] });
    const finding = result.findings.find((candidate) => candidate.code === 'size-unknown');
    expect(finding.rule).toBe('WR-06');
    expect(finding.level).toBe('note');
    expect(finding.message.en).toContain(address);
    expect(finding.message.ar).toContain(address);
    expect(result.ok).toBe(true);
  });

  it('fails the size check, in both languages, for downloads past the count the load run keeps and for a body over 20 MB', async () => {
    const result = await run({ ...goodInput(), downloadsDropped: { tooMany: 3, tooBig: [picture] } }, 'store');
    const found = result.findings.filter((finding) => ['downloads-too-many', 'download-too-big'].includes(finding.code));
    expect(found.map((finding) => [finding.code, finding.rule, finding.level])).toEqual([
      ['downloads-too-many', 'WR-06', 'fail'],
      ['download-too-big', 'WR-06', 'fail'],
    ]);
    expect(found[0].message.en).toContain('3');
    expect(found[1].message.ar).toContain(picture);
    expect(result.ok).toBe(false);
    expect((await run({ ...goodInput(), downloadsDropped: { tooMany: 0, tooBig: [] } }, 'store')).ok).toBe(true);
  });

  it('fails WR-07 with webrtc-used, in English and Arabic, when the load run saw a WebRTC use', async () => {
    const result = await run({ ...goodInput(), webrtcUsed: true }, 'store');
    const finding = result.findings.find((candidate) => candidate.code === 'webrtc-used');
    expect(finding).toMatchObject({ rule: 'WR-07', level: 'fail' });
    expect(finding.message.en).toContain('WebRTC');
    expect(finding.message.ar).toContain('WebRTC');
  });

  it('fails WR-07 with nested-frame, in English and Arabic, when the load run saw a nested frame attempt', async () => {
    const result = await run({ ...goodInput(), nestedFrameUsed: true }, 'store');
    const finding = result.findings.find((candidate) => candidate.code === 'nested-frame');
    expect(finding).toMatchObject({ rule: 'WR-07', level: 'fail' });
    expect(finding.message.en).toContain('nested frame');
    expect(finding.message.ar).toContain('إطار متداخل');
  });

  it('is asked of the browser by the probe', () => {
    expect(frameProbe).toContain('encodedBodySize');
    expect(frameProbe).toContain('sizeUnknown');
  });
});

describe('WR-16: a declared address the sealed frame cannot reach', () => {
  const declared = 'https://api.example.com/time';

  it('gives its own note, in English and Arabic, saying the service must allow * or null', async () => {
    for (const where of ['test-page', 'store']) {
      const result = await run({ ...goodInput(), failedRequests: [declared] }, where);
      const finding = result.findings.find((candidate) => candidate.code === 'origin-refused');
      expect(finding.rule, where).toBe('WR-16');
      expect(finding.level).toBe('note');
      expect(finding.message.en).toContain(declared);
      expect(finding.message.en).toContain('Access-Control-Allow-Origin: * or null');
      expect(finding.message.ar).toContain('Access-Control-Allow-Origin: * أو null');
      expect(finding.message.ar).toContain(declared);
      expect(result.ok).toBe(true);
    }
  });

  it('says nothing for an address that is not declared, which already fails as undeclared', async () => {
    const result = await run({ ...goodInput(), failedRequests: ['https://tracker.example.net/ping'] });
    expect(result.findings.some((finding) => finding.code === 'origin-refused')).toBe(false);
  });
});
