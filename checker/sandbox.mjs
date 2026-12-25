import { withoutEmbedded } from './embedded.mjs';

// The homepage runs a widget in a frame with `sandbox="allow-scripts"` and nothing else, so each of these does nothing there or throws.
// `window.open` and `.submit()` are reported by navigation.mjs.
const BLOCKED = [
  ['a form submit handler', /addEventListener\s*\(\s*["'`]submit["'`]|\bonsubmit\b|\.type\s*=\s*["'`]submit["'`]|type\s*=\s*["']submit["']/i],
  ['alert, confirm or prompt', /(?<![\w$.])(?:(?:window|self|top|parent|globalThis)\s*\.\s*)?(?:alert|confirm|prompt)\s*\(/],
  ['a download link', /\.\s*download\s*=(?!=)|setAttribute\s*\(\s*["'`]download["'`]|<a\b[^>]*\sdownload\b/i],
  ['pointer lock', /requestPointerLock/],
  ['localStorage, sessionStorage or indexedDB', /\b(?:localStorage|sessionStorage|indexedDB)\b/],
  ['document.cookie', /document\s*\.\s*cookie\b/],
];

/** The names of the things the built code uses that the homepage's frame does not allow. */
export function scanBlocked(bytes) {
  const text = withoutEmbedded(new TextDecoder().decode(bytes));
  return BLOCKED.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}
