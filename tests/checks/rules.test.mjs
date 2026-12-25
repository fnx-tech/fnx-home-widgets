import { describe, expect, it } from 'vitest';
import { failing, goodInput } from '../../checker/fixtures/cases.mjs';
import { checkRules, RULES_CHECK_IDS } from '../../scripts/lib/checks/rules.mjs';

const real = (result) => result.findings.filter((finding) => finding.level !== 'skipped');

describe('rules check', () => {
  it('the good widget passes', async () => {
    const result = await checkRules(goodInput());
    expect(result.ok).toBe(true);
    expect(real(result)).toEqual([]);
  });

  for (const { name, rule, code, mutate } of failing.filter((entry) => RULES_CHECK_IDS.includes(entry.rule))) {
    it(`the checker's ${rule} failure "${name}" comes through as ${code}`, async () => {
      const result = await checkRules(mutate(goodInput()));
      const finding = result.findings.find((candidate) => candidate.rule === rule && candidate.code === code);
      expect(finding, JSON.stringify(result.findings)).toBeDefined();
      expect(finding.message.en.length).toBeGreaterThan(0);
      expect(finding.message.ar.length).toBeGreaterThan(0);
      expect(result.ok).toBe(false);
    });
  }

  it('leaves the rules that have a check of their own to that check', async () => {
    const result = await checkRules(goodInput());
    expect(result.findings.every((finding) => RULES_CHECK_IDS.includes(finding.rule))).toBe(true);
  });
});
