import { runRules } from './rules.mjs';

export const KEY_LIST_CAP = 20;

const block = (keys) => `\`\`\`\n${keys.join('\n')}\n\`\`\``;

/** Arabic keys: every key of words/en.json must be filled in words/ar.json. `text` lists up to 20 missing keys (key names only, in a code block). */
export async function checkArabic(words, book) {
  const { ok, findings } = await runRules({ words }, ['WR-03'], book);
  const missing = findings.filter((finding) => finding.code === 'words-key-missing-ar').map((finding) => finding.detail.key);
  const shown = missing.slice(0, KEY_LIST_CAP);
  const more = missing.length - shown.length;
  const text =
    shown.length === 0
      ? null
      : {
          en: `Missing or empty in words/ar.json:\n${block(shown)}${more > 0 ? `\nand ${more} more` : ''}`,
          ar: `ناقصة أو فارغة في words/ar.json:\n${block(shown)}${more > 0 ? `\nو${more} أخرى` : ''}`,
        };
  return { ok, findings, missingKeys: missing, shownKeys: shown, more, text };
}
