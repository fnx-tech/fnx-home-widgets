import { loadRulebook } from '../../checker/load.mjs';
import { FINDING_WORDS, fill } from '../../checker/messages.mjs';
import { KEY_LIST_CAP } from './checks/arabic.mjs';
import { NEEDS_PERSON, MESSAGES as POINTER_MESSAGES } from './pointer.mjs';

/** Hidden marker that finds the one comment again on the next push. */
export const MARKER = '<!-- fnx-widgets-pr-checks -->';

const PASS = { en: 'Passed', ar: 'نجح' };
const FAIL = { en: 'Failed', ar: 'فشل' };
const NOT_RUN = { en: 'Not run', ar: 'لم يُشغَّل' };
const NOTE = { en: 'Note', ar: 'ملاحظة' };

export const CHECK_LABELS = {
  pointer: { en: 'The pointer file', ar: 'ملف المؤشر' },
  build: { en: 'Fetch and build of the pinned commit', ar: 'جلب النسخة المثبّتة وبناؤها' },
  rules: {
    en: 'Widget rules: info file, entry file, outside addresses, loads without errors',
    ar: 'قواعد البطاقة: ملف المعلومات وملف التشغيل والعناوين الخارجية وفتح البطاقة دون أخطاء',
  },
  arabic: { en: 'Arabic words', ar: 'الكلمات العربية' },
  version: { en: 'Version raised', ar: 'رفع رقم الإصدار' },
  license: { en: 'Licence (MIT)', ar: 'الترخيص (MIT)' },
  audit: { en: 'Package audit (critical problems only)', ar: 'فحص الحزم (المشكلات الحرجة فقط)' },
  size: { en: 'Size', ar: 'الحجم' },
};

export const MANY_POINTERS = {
  en: 'A pull request changes one pointer file. Split the others into their own pull requests.',
  ar: 'يجب ألا يغيّر طلب الدمج الواحد أكثر من ملف مؤشر واحد. انقل بقية الملفات إلى طلبات دمج مستقلة.',
};

const POINTER_ARABIC = {
  'bad-path': 'يجب أن يكون الملف المعدَّل باسم widgets/<id>.json وداخل مجلد widgets مباشرة.',
  'bad-id': 'يجب أن يتكوّن معرّف البطاقة من أحرف إنجليزية صغيرة وأرقام وشرطات فقط.',
  'id-too-long': 'يجب ألا يزيد معرّف البطاقة على 40 حرفًا.',
  'not-json': 'ملف المؤشر ليس بصيغة JSON صحيحة.',
  'not-object': 'يجب أن يكون ملف المؤشر كائن JSON واحدًا فيه الحقول repo وcommit وfolder (اختياري).',
  'unknown-field': 'في ملف المؤشر حقل غير repo وcommit وfolder. احذفه.',
  'missing-repo': 'ملف المؤشر بلا حقل "repo". أضفه بالصيغة owner/name.',
  'missing-commit': 'ملف المؤشر بلا حقل "commit". أضف معرّف النسخة كاملًا (40 حرفًا).',
  'bad-commit': 'يجب أن يكون "commit" معرّف النسخة كاملًا (40 حرفًا بالأحرف الصغيرة)، وليس اسم فرع (branch) أو tag.',
  'bad-repo': 'يجب كتابة "repo" بالصيغة owner/name، أي اسم مستودع على GitHub.',
  'wrong-owner': 'يجب أن يكون المستودع باسم صاحب طلب الدمج، أو باسم منظمة هو عضو علني فيها.',
  'bad-folder': 'يجب أن يكون "folder" مسارًا نسبيًا بسيطًا: بلا ".." وبلا شرطة مائلة في أوله أو آخره وبلا شرطة مائلة عكسية.',
  'reserved-id': 'هذا المعرّف تستخدمه إحدى البطاقات المضمَّنة. اختر معرّفًا آخر.',
  'sample-id': 'هذا معرّف القالب أو أحد الأمثلة. اختر معرّفًا خاصًا بك في widget.json.',
};

const NEEDS_PERSON_ARABIC = {
  'not-first-author': 'أضاف مستخدم آخر هذا المؤشر أول مرة. يلزم أن يراجع التغيير مراجع بشري.',
  'first-author-unknown': 'تعذّر تحديد من أضاف هذا المؤشر أول مرة. يلزم أن يراجعه مراجع بشري.',
  'deleted-pointer': 'يحذف طلب الدمج ملف مؤشر. يلزم أن يراجعه مراجع بشري ويسحب البطاقة.',
  'previously-published': 'نُشر هذا المعرّف من قبل ثم حُذف ملف مؤشره من main. يلزم أن يراجع مراجع بشري من يحق له استخدامه من جديد.',
};

// Keys are the codes of fetchpinned.mjs, lockfile.mjs and buildone.mjs.
export const BUILD_ARABIC = {
  badInput: 'في المؤشر مستودع أو معرّف نسخة بصيغة خاطئة.',
  commitMissing: 'معرّف النسخة غير موجود في هذا المستودع.',
  repoMissing: 'المستودع خاص أو غير موجود.',
  githubError: 'تعذّر الوصول إلى GitHub أو أعاد خطأً. أعد دفع طلب الدمج لاحقًا.',
  tooBig: 'حجم تنزيل المستودع أكبر من 50 ميغابايت.',
  badArchive: 'الملف المنزَّل ليس أرشيفًا صالحًا.',
  folderMissing: 'المجلد المذكور في المؤشر غير موجود في المستودع.',
  links: 'يحوي المستودع روابط رمزية (symlinks) وهي غير مسموحة.',
  packageJsonInvalid: 'ملف package.json ليس بصيغة JSON صحيحة.',
  noLockfile: 'تعتمد البطاقة على حزم مذكورة في package.json لكن لا يوجد ملف قفل. أضف package-lock.json أو pnpm-lock.yaml أو yarn.lock بجانبه.',
  twoLockfiles: 'في مجلد البطاقة أكثر من ملف قفل. أبقِ واحدًا فقط من package-lock.json وpnpm-lock.yaml وyarn.lock.',
  lockfileInvalid: 'ملف package-lock.json ليس بصيغة JSON صحيحة.',
  noFingerprints: 'في ملف القفل حزمة بلا بصمة مسجّلة (integrity). أعد التثبيت بمدير الحزم وأضف ملف القفل الجديد.',
  installFailed: 'فشل التثبيت من ملف القفل: إما أنه لا يطابق package.json أو تعذّر التحقق من حزمة. حدّث ملف القفل وأضفه.',
  installTimeout: 'استغرق التثبيت أكثر من الوقت المسموح.',
  widgetJsonMissing: 'ملف widget.json غير موجود في مجلد البطاقة.',
  widgetJsonInvalid: 'ملف widget.json ليس بصيغة JSON صحيحة.',
  entryInvalid: 'قيمة entry في widget.json ليست مسارًا نسبيًا بسيطًا إلى ملف.',
  buildFailed: 'فشل البناء.',
  buildTimeout: 'استغرق البناء أكثر من الوقت المسموح.',
  entryMissing: 'ملف التشغيل المذكور في widget.json غير موجود بعد البناء.',
  entryEmpty: 'ملف التشغيل فارغ.',
  notOneFile: 'يجب أن ينتج البناء ملفًا واحدًا.',
};

export const AUDIT_COULD_NOT_CHECK = {
  en: 'Could not check the packages for known problems. Push the pull request again.',
  ar: 'تعذّر فحص الحزم بحثًا عن مشكلات معروفة. أعد دفع طلب الدمج.',
};

export const NOT_REPORTED = {
  en: 'This check did not report a result.',
  ar: 'لم يُصدر هذا الفحص أي نتيجة.',
};

export const ARTIFACT_PROBLEM = {
  en: 'The built files were missing or larger than the allowed cap, so the size could not be measured.',
  ar: 'ملفات البناء ناقصة أو أكبر من الحد المسموح، فتعذّر قياس الحجم.',
};

const SAFE_WORD = /^[A-Za-z0-9_./-]{1,60}$/;
const SAFE_HOST = /^[a-z0-9.-]{1,100}$/;
const SAFE_KEY = /^[A-Za-z0-9_.-]{1,80}$/;
const SAFE_PACKAGE = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]{1,100}$/;

/** What may appear in the comment from a value the artifact carried: a number, a plain word, or an address reduced to its host. Anything else becomes an ellipsis. */
export function safeValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') return '…';
  if (/^https?:\/\//i.test(value)) {
    try {
      const host = new URL(value).hostname;
      return SAFE_HOST.test(host) ? host : '…';
    } catch {
      return '…';
    }
  }
  return SAFE_WORD.test(value) ? value : '…';
}

const safeDetail = (detail) => Object.fromEntries(Object.entries(detail ?? {}).map(([name, value]) => [name, safeValue(value)]));

const block = (keys) => `\`\`\`\n${keys.join('\n')}\n\`\`\``;

/** One finding as { rule, level, title, message, fix } in both languages, worded from the rulebook and the checker's fixed texts only. Null for a code the checker does not have. */
export function describeFinding(finding, book) {
  const words = FINDING_WORDS[finding?.code];
  const rule = book.rules.rules.find((candidate) => candidate.id === finding?.rule);
  if (!words || !rule) return null;
  const detail = safeDetail(finding.detail);
  const level = finding.level === 'fail' ? 'fail' : finding.level === 'skipped' ? 'skipped' : 'note';
  return {
    rule: rule.id,
    level,
    title: { en: rule.en.title, ar: rule.ar.title },
    message: { en: fill(words.en, detail), ar: fill(words.ar, detail) },
    fix: level === 'fail' ? { en: rule.en.fix, ar: rule.ar.fix } : null,
  };
}

const statusWord = (status) => ({ pass: PASS, fail: FAIL, skipped: NOT_RUN })[status] ?? NOT_RUN;

const both = (pair) => `${pair.en} / ${pair.ar}`;

function findingLines(finding, book) {
  const described = describeFinding(finding, book);
  if (!described) return [];
  const tag = described.level === 'note' ? `${both(NOTE)}: ` : '';
  const lines = [`- ${tag}${described.message.en}`, `  ${described.message.ar}`];
  if (described.fix) lines.push(`  ${described.fix.en}`, `  ${described.fix.ar}`);
  return lines;
}

function pointerLines(pointer) {
  const lines = [];
  for (const failure of pointer?.failures ?? []) {
    if (failure.code === 'many-pointers') lines.push(`- ${MANY_POINTERS.en}`, `  ${MANY_POINTERS.ar}`);
    else if (POINTER_MESSAGES[failure.code]) lines.push(`- ${POINTER_MESSAGES[failure.code]}`, `  ${POINTER_ARABIC[failure.code]}`);
  }
  return lines;
}

function needsPersonLines(pointer) {
  const lines = [];
  for (const entry of pointer?.needsPerson ?? []) {
    if (NEEDS_PERSON[entry.code]) lines.push(`- ${NEEDS_PERSON[entry.code]}`, `  ${NEEDS_PERSON_ARABIC[entry.code]}`);
  }
  return lines;
}

function buildLines(build, buildMessages) {
  if (!build || build.ok) return [];
  const english = buildMessages[build.code];
  const arabic = BUILD_ARABIC[build.code];
  return english && arabic ? [`- ${english}`, `  ${arabic}`] : ['- The build did not finish.', '  لم يكتمل البناء.'];
}

function auditLines(audit) {
  if (!audit) return [];
  const lines = [];
  if (audit.couldNotCheck) lines.push(`- ${AUDIT_COULD_NOT_CHECK.en}`, `  ${AUDIT_COULD_NOT_CHECK.ar}`);
  for (const row of audit.critical ?? []) {
    const name = SAFE_PACKAGE.test(String(row.package)) ? row.package : '…';
    const numbers = (row.advisories ?? []).filter(Number.isInteger).join(', ');
    lines.push(`- Critical: \`${name}\`${numbers ? `, advisory ${numbers}` : ''}`, `  حرجة: \`${name}\`${numbers ? `، نشرة أمنية ${numbers}` : ''}`);
  }
  for (const level of ['high', 'moderate', 'low']) {
    const names = (audit.listed?.[level] ?? []).filter((name) => SAFE_PACKAGE.test(String(name)));
    if (names.length > 0) {
      const label = { high: ['High', 'عالية'], moderate: ['Moderate', 'متوسطة'], low: ['Low', 'منخفضة'] }[level];
      lines.push(`- ${both({ en: `Information, ${label[0]}`, ar: `للعلم، ${label[1]}` })}: ${names.map((name) => `\`${name}\``).join(', ')}`);
    }
  }
  return lines;
}

function arabicKeyLines(extra) {
  const keys = (extra?.missingKeys ?? []).filter((key) => SAFE_KEY.test(String(key)));
  if (keys.length === 0) return [];
  const shown = keys.slice(0, KEY_LIST_CAP);
  const more = keys.length - shown.length;
  return [
    `- Missing or empty in words/ar.json:\n${block(shown)}${more > 0 ? `\nand ${more} more` : ''}`,
    `  ناقصة أو فارغة في words/ar.json:${more > 0 ? ` (و${more} أخرى)` : ''}`,
  ];
}

const kilobytes = (bytes) => Math.ceil(bytes / 1000);

/** The size line in both languages, from numbers the judge measured. */
export const sizeLines = (size) => ({
  en: `${kilobytes(size.bytes)} KB of ${kilobytes(size.limit)} KB`,
  ar: `${kilobytes(size.bytes)} كيلوبايت من ${kilobytes(size.limit)} كيلوبايت`,
});

/**
 * The one comment. `verdict` is the judge's result; `buildMessages` maps a build code to its English text.
 * Every sentence comes from a fixed table; a value from the artifact is shown only after `safeValue`, and the Arabic key list only for names made of plain characters.
 * `previewUrl` is added as a line when given.
 */
export function renderComment(verdict, { book = loadRulebook(), buildMessages = {}, previewUrl = null } = {}) {
  const lines = [MARKER, '## Widget checks / فحوصات البطاقة', ''];
  lines.push(`**${both(verdict.ok ? PASS : FAIL)}**`, '');
  if (verdict.draft) {
    lines.push('This pull request is a draft: the checks run, and it is never merged by itself.', 'طلب الدمج مسودة: تعمل الفحوص ولا يُدمج تلقائيًا.', '');
  }
  if (verdict.noPointer) {
    lines.push(
      'No pointer file in widgets/ is changed, so there is no widget to check. A person reviews this pull request.',
      'لم يتغيّر أي ملف مؤشر في widgets/، فلا توجد بطاقة للفحص. يراجع مراجع بشري طلب الدمج هذا.',
      '',
    );
  }

  const section = (id, status, body) => {
    lines.push(`### ${both(statusWord(status))}: ${both(CHECK_LABELS[id])}`);
    if (body.length > 0) lines.push(...body);
    lines.push('');
  };

  if (!verdict.noPointer) {
    section('pointer', verdict.pointer?.ok ? 'pass' : 'fail', pointerLines(verdict.pointer));
    section('build', verdict.build ? (verdict.build.ok ? 'pass' : 'fail') : 'skipped', buildLines(verdict.build, buildMessages));
    for (const check of verdict.checks ?? []) {
      let body;
      if (check.id === 'audit') body = auditLines(check.audit);
      else {
        const shown = (check.findings ?? []).filter((finding) => !(check.id === 'arabic' && finding.code === 'words-key-missing-ar'));
        body = shown.flatMap((finding) => findingLines(finding, book));
        if (check.id === 'arabic') body.push(...arabicKeyLines(check.arabic));
      }
      if (check.notReported) body.push(`- ${NOT_REPORTED.en}`, `  ${NOT_REPORTED.ar}`);
      section(check.id, check.status, body);
    }
    const size = verdict.size;
    if (size?.bytes != null) {
      const words = sizeLines(size);
      section('size', size.ok ? 'pass' : 'fail', [`- ${words.en}`, `  ${words.ar}`]);
    } else if (verdict.build?.ok) {
      section('size', 'fail', [`- ${ARTIFACT_PROBLEM.en}`, `  ${ARTIFACT_PROBLEM.ar}`]);
    } else {
      section('size', 'skipped', []);
    }
    if (verdict.sha256) lines.push(`File fingerprint (sha256) / بصمة الملف: \`${verdict.sha256}\``, '');
  }

  const person = needsPersonLines(verdict.pointer);
  if (person.length > 0) lines.push(`### ${both({ en: 'Waits for a person', ar: 'ينتظر مراجعة بشرية' })}`, ...person, '');
  if (previewUrl) lines.push(`Preview / معاينة: ${previewUrl}`, '');
  if (verdict.headSha) lines.push(`Checked commit / النسخة المفحوصة: \`${verdict.headSha}\``);
  return `${lines.join('\n').trimEnd()}\n`;
}
