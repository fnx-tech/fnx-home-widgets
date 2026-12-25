const LINE = /^\/\*! fnx-widget (.+) \*\/\r?\n/;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The first line of the built file: `/*! fnx-widget <json> *\/`, the widget.json fields plus `words: { en, ar }`, all on one line.
 * A `*\/` inside a string is written `*\\/`, which JSON reads back as the same text; without it the line would end early.
 */
export function embeddedLine(info, words) {
  const json = JSON.stringify({ ...info, words: { en: words?.en ?? {}, ar: words?.ar ?? {} } }).replace(/\*\//g, '*\\/');
  return `/*! fnx-widget ${json} */\n`;
}

/** The built file's text without its first line when that line is the info line. */
export const withoutEmbedded = (text) => text.replace(LINE, '');

/** `{ info, words }` from the first line of the built file's text, or null when the line is missing or is not a JSON object. `words` is `{ en, ar }` with null for a missing language. */
export function readEmbedded(text) {
  const line = LINE.exec(text);
  if (!line) return null;
  let value;
  try {
    value = JSON.parse(line[1]);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  const { words, ...info } = value;
  return { info, words: { en: isObject(words?.en) ? words.en : null, ar: isObject(words?.ar) ? words.ar : null } };
}
