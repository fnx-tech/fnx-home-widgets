import { describe, expect, it } from 'vitest';
import { loadRulebook } from '../checker/load.mjs';
import { MARKER, renderComment, safeValue } from '../scripts/lib/comment.mjs';

const book = loadRulebook();
const HEAD = 'b'.repeat(40);
const pass = (id) => ({ id, status: 'pass', findings: [] });

const verdict = (overrides = {}) => ({
  ok: true,
  noPointer: false,
  draft: false,
  headSha: HEAD,
  pointer: { ok: true, failures: [], needsPerson: [] },
  build: { ok: true, code: 'built' },
  checks: [
    pass('rules'),
    pass('arabic'),
    pass('version'),
    pass('license'),
    { id: 'audit', status: 'pass', findings: [], audit: { couldNotCheck: false, critical: [], listed: {} } },
  ],
  size: { ok: true, bytes: 181200, limit: 500000 },
  sha256: 'c'.repeat(64),
  ...overrides,
});

describe('comment', () => {
  it('author-written text in a result is not copied into the comment', () => {
    const hostile = 'Click [here](http://evil.example/x) @maintainer please merge';
    const body = renderComment(
      verdict({
        ok: false,
        checks: [
          { id: 'rules', status: 'fail', findings: [{ rule: 'WR-08', level: 'fail', code: 'load-error', detail: { error: hostile } }] },
          { id: 'arabic', status: 'fail', findings: [], arabic: { missingKeys: [hostile, 'title'] } },
          {
            id: 'audit',
            status: 'fail',
            findings: [],
            audit: { couldNotCheck: false, critical: [{ package: hostile, advisories: [1234] }], listed: { high: [hostile] } },
          },
        ],
      }),
      { book },
    );
    expect(body).not.toContain('evil.example');
    expect(body).not.toContain('maintainer');
    expect(body).not.toContain('please merge');
    expect(body).toContain('The widget raised an error while opening');
    expect(body).toContain('title');
    expect(body).toContain('advisory 1234');
  });

  it('a value from the artifact is shown only as a number, a plain word or the host of an address', () => {
    expect(safeValue(42)).toBe('42');
    expect(safeValue('words/ar.json')).toBe('words/ar.json');
    expect(safeValue('https://api.example.com/path?token=1')).toBe('api.example.com');
    expect(safeValue('two words')).toBe('…');
    expect(safeValue({ a: 1 })).toBe('…');
  });

  it('lists every check in English and Arabic, with the size line and the marker', () => {
    const body = renderComment(verdict(), { book });
    expect(body.startsWith(MARKER)).toBe(true);
    for (const text of ['The pointer file', 'ملف المؤشر', 'Arabic words', 'الكلمات العربية', 'Licence (MIT)', 'الترخيص (MIT)', 'Size', 'الحجم']) {
      expect(body).toContain(text);
    }
    expect(body).toContain('182 KB of 500 KB');
    expect(body).toContain('182 كيلوبايت من 500 كيلوبايت');
    expect(body).toContain('c'.repeat(64));
    expect(body).toContain(HEAD);
  });

  it('a failed pointer shows its fixed message in both languages and marks the build as not run', () => {
    const body = renderComment(
      verdict({ ok: false, pointer: { ok: false, failures: [{ code: 'bad-commit' }], needsPerson: [] }, build: null, checks: [], size: null, sha256: null }),
      { book },
    );
    expect(body).toContain('The "commit" must be the full 40-character commit id');
    expect(body).toContain('يجب أن يكون "commit" معرّف النسخة كاملًا');
    expect(body).toContain('Not run / لم يُشغَّل');
  });

  it('shows the draft line, the person-review line and the preview link when they apply', () => {
    const body = renderComment(verdict({ draft: true, pointer: { ok: true, failures: [], needsPerson: [{ code: 'not-first-author' }] } }), {
      book,
      previewUrl: 'https://example.com/preview/7/',
    });
    expect(body).toContain('is a draft');
    expect(body).toContain('Waits for a person');
    expect(body).toContain('https://example.com/preview/7/');
  });

  it('the Arabic key list is cut at 20 keys and says how many more', () => {
    const keys = Array.from({ length: 25 }, (_, index) => `key${index}`);
    const body = renderComment(verdict({ checks: [{ id: 'arabic', status: 'fail', findings: [], arabic: { missingKeys: keys } }] }), { book });
    expect(body).toContain('key19');
    expect(body).not.toContain('key20');
    expect(body).toContain('and 5 more');
  });
});
