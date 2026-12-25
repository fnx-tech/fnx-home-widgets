const COMMIT = /^[0-9a-f]{40}$/;

const isTrue = (value) => value === true || value === 'true';

/** Why a pull request is not merged by itself, in both languages. Only these fixed sentences reach the comment. */
export const REASONS = {
  'checks-failed': { en: 'A check did not pass.', ar: 'لم ينجح أحد الفحوص.' },
  'not-own-pointer': {
    en: 'The pull request is not one pointer file of the author.',
    ar: 'طلب الدمج ليس ملف مؤشر واحدًا يخص صاحب الطلب.',
  },
  draft: { en: 'The pull request is a draft.', ar: 'طلب الدمج مسودة.' },
  'no-head': { en: 'The checked commit is unknown.', ar: 'النسخة المفحوصة غير معروفة.' },
  'head-moved': {
    en: 'The pull request changed after it was checked. Push again to run the checks on the new commit.',
    ar: 'تغيّر طلب الدمج بعد فحصه. ادفع مرة أخرى لتُشغَّل الفحوص على النسخة الجديدة.',
  },
  'not-mergeable': {
    en: 'GitHub refused the merge (a conflict with another change, or a branch rule).',
    ar: 'رفض GitHub الدمج (تعارض مع تغيير آخر، أو قاعدة على الفرع).',
  },
};

export const MERGED = {
  en: 'Merged by itself. The widget is live as Beta within a day.',
  ar: 'دُمج تلقائيًا. تظهر البطاقة في النسخة التجريبية خلال يوم.',
};

/**
 * Decides from the judge's outputs whether a pull request merges by itself.
 * Anything that is not exactly true counts as false, so a judge that died early never merges.
 * Returns { merge, reasons } with the reasons in a fixed order.
 */
export function decideMerge({ ok, onlyOwnPointer, draft, headSha }) {
  const reasons = [];
  if (!isTrue(ok)) reasons.push('checks-failed');
  if (!isTrue(onlyOwnPointer)) reasons.push('not-own-pointer');
  if (!(draft === false || draft === 'false')) reasons.push('draft');
  if (!COMMIT.test(String(headSha))) reasons.push('no-head');
  return { merge: reasons.length === 0, reasons };
}

/** The comment text for a decision: "waits for a person" with each reason, or the merged line. */
export function noteFor({ merged = false, reasons = [] }) {
  if (merged) return `${MERGED.en}\n${MERGED.ar}`;
  const lines = ['**Waits for a person / ينتظر مراجعة بشرية**', ''];
  for (const code of reasons) lines.push(`- ${REASONS[code].en}`, `  ${REASONS[code].ar}`);
  return lines.join('\n');
}
