import { isStandardMit } from '../../../checker/license.mjs';
import { FINDING_WORDS } from '../../../checker/messages.mjs';
import { runRules } from './rules.mjs';

export { isStandardMit };

/** Licence: the pinned LICENSE is the standard MIT text apart from the year and holder lines. Fails with the checker's "not MIT" wording. */
export async function checkLicense(licenseText, book) {
  const { findings } = await runRules({ repoFiles: ['LICENSE'], licenseText }, ['WR-04'], book);
  const kept = findings.filter((finding) => finding.code === 'license-not-mit');
  if (kept.length === 0 && !isStandardMit(licenseText ?? '')) {
    const rule = (await runRules({ repoFiles: [] }, ['WR-04'], book)).findings[0];
    kept.push({
      rule: 'WR-04',
      level: 'fail',
      code: 'license-not-mit',
      detail: {},
      title: rule.title,
      message: { en: FINDING_WORDS['license-not-mit'].en, ar: FINDING_WORDS['license-not-mit'].ar },
      fix: rule.fix,
    });
  }
  return { ok: kept.length === 0, findings: kept };
}
