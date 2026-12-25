import { runChecks } from '../../../checker/checker.mjs';
import { loadRulebook } from '../../../checker/load.mjs';

/** The rules whose findings this check hands on; the other rules have a check of their own. */
export const RULES_CHECK_IDS = ['WR-01', 'WR-02', 'WR-04', 'WR-05', 'WR-07', 'WR-08', 'WR-16'];

/** Runs the rulebook checker for the store and keeps only the findings of the named rules. `book` is replaceable for tests. */
export async function runRules(input, ruleIds, book = loadRulebook()) {
  const result = await runChecks(input, { ...book, where: 'store' });
  const findings = result.findings.filter((finding) => ruleIds.includes(finding.rule));
  return { ok: findings.every((finding) => finding.level !== 'fail'), findings, size: result.size };
}

/** The rulebook's own checks on the built folder: info file, entry, repo files, lock file, outside addresses, load run. */
export function checkRules(input, book) {
  return runRules(input, RULES_CHECK_IDS, book);
}
