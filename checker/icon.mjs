export const ICON_LIMIT_BYTES = 50000;

const ACTIVE_TAGS = ['script', 'foreignobject', 'iframe', 'embed', 'object', 'audio', 'video', 'canvas'];

// Numeric and named character references are decoded first so "&#106;avascript:" is read as what the browser reads.
const decode = (text) =>
  text
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => String.fromCodePoint(Math.min(Number.parseInt(hex, 16), 0x10ffff)))
    .replace(/&#(\d+);?/g, (_, digits) => String.fromCodePoint(Math.min(Number(digits), 0x10ffff)))
    .replace(/&(colon|tab|newline);/gi, (_, name) => ({ colon: ':', tab: '\t', newline: '\n' })[name.toLowerCase()]);

/**
 * What is wrong with an icon.svg, or null when it is a plain picture.
 * Result: { code: 'icon-not-svg' | 'icon-too-big' | 'icon-active-content', detail } where `part` names the offending piece.
 * The icon is served from the store's own host, so script, a foreignObject, event attributes and any address outside the file are refused.
 */
export function iconProblem(bytes) {
  if (bytes.length > ICON_LIMIT_BYTES) return { code: 'icon-too-big', detail: { bytes: bytes.length, limit: ICON_LIMIT_BYTES } };
  const text = decode(new TextDecoder('utf-8').decode(bytes)).replace(/^\uFEFF/, '');
  const stripped = text.replace(/<\?xml[^>]*\?>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  if (/<!doctype|<!entity/i.test(stripped)) return { code: 'icon-active-content', detail: { part: '<!DOCTYPE>' } };
  if (!/^\s*<svg[\s>]/i.test(stripped)) return { code: 'icon-not-svg', detail: {} };
  const active = new RegExp(`<\\s*(?:[\\w.-]+:)?(${ACTIVE_TAGS.join('|')})\\b`, 'i').exec(stripped);
  if (active)
    return { code: 'icon-active-content', detail: { part: `<${active[1].toLowerCase() === 'foreignobject' ? 'foreignObject' : active[1].toLowerCase()}>` } };
  const handler = /[\s"'/]on[a-z]+\s*=/i.exec(stripped);
  if (handler) return { code: 'icon-active-content', detail: { part: handler[0].replace(/[\s"'/=]/g, '').toLowerCase() } };
  if (/javascript\s*:/i.test([...stripped].filter((character) => character.charCodeAt(0) > 32).join('')))
    return { code: 'icon-active-content', detail: { part: 'javascript:' } };
  if (/@import/i.test(stripped)) return { code: 'icon-active-content', detail: { part: '@import' } };
  for (const match of stripped.matchAll(/\b(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const value = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (!value.startsWith('#')) return { code: 'icon-active-content', detail: { part: value.slice(0, 60) } };
  }
  for (const match of stripped.matchAll(/url\(\s*(['"]?)([^)]*?)\1\s*\)/gi)) {
    if (!match[2].trim().startsWith('#')) return { code: 'icon-active-content', detail: { part: match[2].trim().slice(0, 60) } };
  }
  if (/\b(?:src|data)\s*=\s*["']?\s*(?:https?:|\/\/|data:)/i.test(stripped)) return { code: 'icon-active-content', detail: { part: 'src' } };
  return null;
}
