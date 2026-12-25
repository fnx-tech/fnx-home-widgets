import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { goodFolder } from '../../checker/fixtures/cases.mjs';
import { checkLicense, isStandardMit } from '../../scripts/lib/checks/license.mjs';

const standard = readFileSync(`${goodFolder}/LICENSE`, 'utf8');

describe('licence check', () => {
  it('the standard MIT text passes with another year and holder', async () => {
    expect((await checkLicense(standard)).ok).toBe(true);
    expect((await checkLicense(standard.replace('2026 Sara', '1999 Someone Else'))).ok).toBe(true);
  });

  it('a non-MIT licence fails', async () => {
    const result = await checkLicense('GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3');
    expect(result.ok).toBe(false);
    expect(result.findings[0].code).toBe('license-not-mit');
    expect(result.findings[0].message.ar.length).toBeGreaterThan(0);
  });

  it('an MIT text with a changed condition fails even though it says MIT', async () => {
    const changed = standard.replace('without restriction,', 'for non-commercial use only,');
    expect(isStandardMit(changed)).toBe(false);
    expect((await checkLicense(changed)).ok).toBe(false);
  });

  it('an empty licence fails', async () => {
    expect((await checkLicense('')).ok).toBe(false);
  });
});

describe('licence check: extra copyright terms', () => {
  it('a second Copyright line inside the text fails the standard-MIT test', () => {
    const added = standard.replace('The above copyright notice', 'Copyright (c) 2026 Another holder, all rights reserved.\n\nThe above copyright notice');
    expect(isStandardMit(added)).toBe(false);
  });

  it('a Copyright line with a later line removed still fails, and the plain text still passes', () => {
    expect(isStandardMit(`${standard}\nCopyright (c) 2027 Extra`)).toBe(false);
    expect(isStandardMit(standard)).toBe(true);
  });
});
