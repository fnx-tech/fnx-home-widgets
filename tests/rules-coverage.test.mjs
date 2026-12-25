import { describe, expect, it } from 'vitest';
import { CHECKS } from '../checker/checker.mjs';
import { failing } from '../checker/fixtures/cases.mjs';
import { loadRulebook } from '../checker/load.mjs';
import { FINDING_WORDS } from '../checker/messages.mjs';

const { rules } = loadRulebook();
const ids = rules.rules.map((rule) => rule.id);

describe('rules coverage', () => {
  it('gives every failing rule a check or a reviewer line', () => {
    const checked = new Set(CHECKS.map((check) => check.rule));
    for (const rule of rules.rules.filter((candidate) => candidate.kind === 'check')) {
      expect(checked.has(rule.id) || rule.checkedAt.includes('reviewer'), rule.id).toBe(true);
    }
  });

  it('has no check for a rule that does not exist, or for information and advice', () => {
    for (const check of CHECKS) {
      expect(ids, check.rule).toContain(check.rule);
      expect(rules.rules.find((rule) => rule.id === check.rule).kind, check.rule).toBe('check');
    }
  });

  it('runs each check where rules.json says the rule is checked', () => {
    for (const check of CHECKS) {
      const rule = rules.rules.find((candidate) => candidate.id === check.rule);
      expect([...check.where].sort(), check.rule).toEqual(rule.checkedAt.filter((place) => place !== 'reviewer').sort());
    }
  });

  it('has a failing fixture for every check and words in both languages for every finding', () => {
    for (const check of CHECKS)
      expect(
        failing.some((fixture) => fixture.rule === check.rule),
        check.rule,
      ).toBe(true);
    for (const [code, words] of Object.entries(FINDING_WORDS)) {
      expect(words.en.length, code).toBeGreaterThan(0);
      expect(words.ar.length, code).toBeGreaterThan(0);
    }
    for (const fixture of failing) expect(FINDING_WORDS[fixture.code]?.rules, fixture.name).toContain(fixture.rule);
  });
});
