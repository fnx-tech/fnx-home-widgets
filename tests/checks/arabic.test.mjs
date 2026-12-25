import { describe, expect, it } from 'vitest';
import { checkArabic, KEY_LIST_CAP } from '../../scripts/lib/checks/arabic.mjs';

describe('Arabic keys check', () => {
  it('a missing key reports that key', async () => {
    const result = await checkArabic({ en: { title: 'Clock', menu: { open: 'Open' } }, ar: { title: 'ساعة' } });
    expect(result.ok).toBe(false);
    expect(result.missingKeys).toEqual(['menu.open']);
    expect(result.text.en).toContain('menu.open');
    expect(result.text.ar).toContain('menu.open');
  });

  it('an empty Arabic value fails and an extra Arabic key does not', async () => {
    expect((await checkArabic({ en: { a: 'x' }, ar: { a: ' ' } })).ok).toBe(false);
    const extra = await checkArabic({ en: { a: 'x' }, ar: { a: 'س', b: 'ص' } });
    expect(extra.ok).toBe(true);
    expect(extra.text).toBeNull();
  });

  it('lists at most 20 keys and says how many more', async () => {
    const en = Object.fromEntries(Array.from({ length: 25 }, (_, index) => [`k${index}`, 'x']));
    const result = await checkArabic({ en, ar: {} });
    expect(result.missingKeys).toHaveLength(25);
    expect(result.shownKeys).toHaveLength(KEY_LIST_CAP);
    expect(result.more).toBe(5);
    expect(result.text.en).toContain('and 5 more');
    expect(result.text.en).not.toContain('k24');
  });

  it('a words file that cannot be read fails with the checker message', async () => {
    const result = await checkArabic({ en: { a: 'x' }, ar: null });
    expect(result.ok).toBe(false);
    expect(result.findings[0].code).toBe('words-file-missing');
  });
});
