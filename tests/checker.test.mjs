import { describe, expect, it } from 'vitest';
import { gzipSize, runChecks } from '../checker/checker.mjs';
import { failing, goodInput } from '../checker/fixtures/cases.mjs';
import { loadRulebook } from '../checker/load.mjs';

const book = loadRulebook();
const run = (input, where = 'store', overrides = {}) => runChecks(input, { ...book, where, ...overrides });
const real = (result) => result.findings.filter((finding) => finding.level !== 'skipped');

describe('checker', () => {
  it('gives the good widget no finding on the test page and none in the store', async () => {
    for (const where of ['test-page', 'store']) {
      const result = await run(goodInput(), where);
      expect(real(result), where).toEqual([]);
      expect(result.ok).toBe(true);
    }
  });

  for (const { name, rule, code, where, mutate } of failing) {
    it(`${rule}: ${name} gives ${code} with the fix in English and Arabic`, async () => {
      const result = await run(mutate(goodInput()), where);
      const finding = result.findings.find((candidate) => candidate.rule === rule && candidate.code === code);
      expect(finding, JSON.stringify(result.findings)).toBeDefined();
      expect(finding.level).toBe('fail');
      expect(finding.fix.en.length).toBeGreaterThan(0);
      expect(finding.fix.ar.length).toBeGreaterThan(0);
      expect(finding.message.en).not.toMatch(/\{\w+\}/);
      expect(finding.message.ar).not.toMatch(/\{\w+\}/);
      expect(result.ok).toBe(false);
    });
  }

  it('says what navigating code it found, and only for a widget with no outside address', async () => {
    for (const fixture of failing.filter((candidate) => candidate.code === 'code-navigates')) {
      const result = await run(fixture.mutate(goodInput()));
      const finding = result.findings.find((candidate) => candidate.code === 'code-navigates');
      expect(finding.detail.found, fixture.name).toContain(fixture.found);
      expect(finding.message.en).toContain(fixture.found);
      expect(finding.message.ar).toContain(fixture.found);
    }
    const input = goodInput();
    const code = new TextEncoder().encode('\nwindow.open("https://x.example");\n');
    input.entry = { ...input.entry, bytes: new Uint8Array([...input.entry.bytes, ...code]) };
    const declared = await run(input);
    expect(declared.findings.some((finding) => finding.code === 'code-navigates')).toBe(false);
  });

  it('says what blocked code it found, with what to use instead, in both languages, whether or not an address is declared', async () => {
    for (const fixture of failing.filter((candidate) => candidate.code === 'code-blocked')) {
      const result = await run(fixture.mutate(goodInput()));
      const finding = result.findings.find((candidate) => candidate.code === 'code-blocked');
      expect(finding.detail.found, fixture.name).toContain(fixture.found);
      expect(finding.message.en).toContain('Instead:');
      expect(finding.message.ar).toContain(fixture.found);
      expect(finding.message.ar).toContain('استعمل بدلًا منه');
    }
  });

  it('names the Arabic key that is missing and only notes an Arabic key English lacks', async () => {
    const input = goodInput();
    input.words = { en: { a: 'x', b: { c: 'y' } }, ar: { a: 'س', b: { c: '' }, extra: 'ز' } };
    const result = await run(input, 'test-page');
    const missing = result.findings.filter((finding) => finding.code === 'words-key-missing-ar');
    expect(missing.map((finding) => finding.detail.key)).toEqual(['b.c']);
    const extra = result.findings.find((finding) => finding.code === 'words-key-extra-ar');
    expect(extra.level).toBe('note');
    expect(extra.fix).toBeNull();
    expect(result.ok).toBe(false);
  });

  it('names the file the first line of the built file disagrees with, and ignores key order', async () => {
    const input = goodInput();
    input.info = { ...input.info, author: 'Someone else' };
    input.words = { ...input.words, ar: { ...input.words.ar, title: 'غير ذلك' } };
    const found = (await run(input)).findings.filter((finding) => finding.code === 'embedded-line-differs');
    expect(found.map((finding) => finding.detail.file)).toEqual(['widget.json', 'words/ar.json']);
    expect(found[0].message.en).toContain('widget.json');
    expect(found[0].message.ar).toContain('widget.json');

    const reordered = goodInput();
    reordered.info = Object.fromEntries(Object.entries(reordered.info).reverse());
    expect((await run(reordered)).findings.some((finding) => finding.code === 'embedded-line-differs')).toBe(false);
  });

  it('does not ask the test page for the first line, since it reads its info from that line', async () => {
    const input = goodInput();
    input.entry = { ...input.entry, bytes: new TextEncoder().encode('code();') };
    expect((await run(input, 'test-page')).findings.some((finding) => finding.code.startsWith('embedded-line'))).toBe(false);
  });

  it('refuses a licence that carries the MIT words but not the whole MIT text, as the store check does', async () => {
    const input = goodInput();
    input.licenseText = 'MIT License\n\nPermission is hereby granted, free of charge, to anyone, but you may not sell it.';
    expect((await run(input)).findings.some((finding) => finding.code === 'license-not-mit')).toBe(true);
  });

  it('needs a lock file only when package.json lists packages, and accepts any of the three', async () => {
    const input = goodInput();
    input.lockFiles = [];
    input.packageJson = { name: 'x' };
    expect(real(await run(input))).toEqual([]);
    input.packageJson = { dependencies: { left: '1' } };
    expect((await run(input)).findings.some((finding) => finding.code === 'lock-missing')).toBe(true);
    for (const lock of ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']) {
      input.lockFiles = [lock];
      expect(real(await run(input))).toEqual([]);
    }
  });

  it('passes at exactly the size limit and fails one byte over, counting downloads but not the shared React file', async () => {
    const input = goodInput();
    const own = await gzipSize(input.entry.bytes);
    const extra = new Uint8Array(2000).map((_, index) => (index * 7919) % 251);
    const extraSize = await gzipSize(extra);
    const limited = (bytes) => ({ rules: { ...book.rules, limits: { ...book.rules.limits, sizeBytes: bytes } } });

    const exact = await run(input, 'store', limited(own));
    expect(exact.size.bytes).toBe(own);
    expect(real(exact)).toEqual([]);
    expect((await run(input, 'store', limited(own - 1))).findings.some((finding) => finding.code === 'size-over')).toBe(true);

    input.downloads = [{ address: 'https://api.example.com/time/data.bin', bytes: extra }];
    expect((await run(input, 'store', limited(own + extraSize))).ok).toBe(true);
    expect((await run(input, 'store', limited(own + extraSize - 1))).ok).toBe(false);

    input.downloads = [{ address: book.rules.sharedReact.address, bytes: extra }];
    expect((await run(input, 'store', limited(own))).ok).toBe(true);
  });

  it('measures the limit from rules.json: 500,000 bytes', async () => {
    expect((await run(goodInput())).size.limit).toBe(500000);
  });

  it('accepts a contacted address under a declared address and refuses a sibling host or plain http', async () => {
    const input = goodInput();
    input.contacted = ['https://api.example.com/time/zones?x=1'];
    expect(real(await run(input, 'test-page'))).toEqual([]);
    for (const address of ['https://other.example.com/time', 'http://api.example.com/time', 'https://api.example.com/other']) {
      input.contacted = [address];
      const result = await run(input, 'test-page');
      expect(
        result.findings.some((finding) => finding.code === 'address-undeclared'),
        address,
      ).toBe(true);
    }
  });

  it('says in words, never silently, that repo-only rules are checked at the pull request', async () => {
    const result = await run(goodInput(), 'test-page');
    const skipped = result.findings.filter((finding) => finding.level === 'skipped');
    expect(skipped.map((finding) => finding.rule).sort()).toEqual(['WR-04', 'WR-05', 'WR-11', 'WR-12']);
    for (const finding of skipped) {
      expect(finding.message.en).toBe('Checked when you open the pull request.');
      expect(finding.message.ar.length).toBeGreaterThan(0);
    }
  });

  it('reports measurements that were not supplied as not checked, not as passed', async () => {
    const input = { ...goodInput(), contacted: null, loadErrors: null, messagesSent: null, auditCritical: null };
    const result = await run(input, 'test-page');
    expect(result.findings.some((finding) => finding.rule === 'WR-13' && finding.level === 'skipped')).toBe(true);
    const skipped = result.findings.filter((finding) => finding.level === 'skipped').map((finding) => finding.rule);
    expect(skipped).toEqual(expect.arrayContaining(['WR-07', 'WR-08', 'WR-12']));
    expect(result.ok).toBe(true);
  });

  it('does not check the version when the commit did not change or the id is new', async () => {
    const input = { ...goodInput(), highestVersion: '1.0.0', commitChanged: false };
    expect(real(await run(input))).toEqual([]);
    input.commitChanged = true;
    input.highestVersion = null;
    expect(real(await run(input))).toEqual([]);
  });
});

describe('checker schema walk', () => {
  it('a widget.json key named like an Object.prototype member is an unknown field', async () => {
    const { validate } = await import('../checker/validate.mjs');
    const schema = { type: 'object', additionalProperties: false, properties: { id: { type: 'string' } } };
    const value = JSON.parse('{"id":"a","constructor":1,"__proto__":2,"toString":3}');
    expect(validate(value, schema).map((error) => error.path)).toEqual(['constructor', '__proto__', 'toString']);
  });
});

describe('checker, the info field react', () => {
  const infoFindings = async (info) => (await run({ ...goodInput(), info }, 'test-page')).findings.filter((finding) => finding.rule === 'WR-01');

  it('accepts react: true and react: false, and a widget without the field', async () => {
    const base = goodInput().info;
    expect(await infoFindings({ ...base, react: true })).toEqual([]);
    expect(await infoFindings({ ...base, react: false })).toEqual([]);
    expect(await infoFindings(base)).toEqual([]);
  });

  it('reports react of any other type as an invalid field, like other wrong-typed fields', async () => {
    const base = goodInput().info;
    for (const wrong of ['true', 1, null, {}, []]) {
      const found = await infoFindings({ ...base, react: wrong });
      expect(
        found.map((finding) => finding.code),
        JSON.stringify(wrong),
      ).toEqual(['field-invalid']);
      expect(found[0].level).toBe('fail');
    }
  });
});
