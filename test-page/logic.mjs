import { readEmbedded } from '../checker/embedded.mjs';
import { LEVEL_WORDS } from '../checker/messages.mjs';
import { WORDS } from './words.mjs';

/** The grid's default density: squares 52 px wide, 4 px apart. */
export const CELL_PX = 52;
export const GAP_PX = 4;
export const MAX_SAVE_BYTES = 65536;

export const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const say = (language, key, detail = {}) => WORDS[language][key].replace(/\{(\w+)\}/g, (_, name) => String(detail[name] ?? ''));

export const directionFor = (language) => (language === 'ar' ? 'rtl' : 'ltr');

export const boxPixels = ({ w, h }) => ({ width: w * CELL_PX + (w - 1) * GAP_PX, height: h * CELL_PX + (h - 1) * GAP_PX });

/** The boxes to draw, one per size the info file lists; entries that are not whole positive numbers are left out (the checker reports them). */
export function describeBoxes(info) {
  const sizes = info && Array.isArray(info.sizes) ? info.sizes : [];
  return sizes
    .filter((size) => size && Number.isInteger(size.w) && Number.isInteger(size.h) && size.w > 0 && size.h > 0)
    .map((size) => ({ key: `${size.w}x${size.h}`, w: size.w, h: size.h, ...boxPixels(size) }));
}

const parseJson = (bytes) => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
};

const isScript = (name) => /\.(m?js)$/i.test(name);
const baseName = (name) => name.split('/').pop();

/**
 * Turns the dropped or fetched files ({ name, bytes }) into the checker's input.
 * The built file is any .js or .mjs file; more than one is reported by the checker as "not a single file".
 * The info and both words files are read from the built file's first line; a dropped widget.json, en.json or ar.json is used only when that line is absent.
 * Lists the page cannot measure by itself (contacted, loadErrors, downloads) stay null so the checker says "not checked here" instead of passing.
 */
export function inputFromFiles(files, measured = {}) {
  const byName = (wanted) => files.find((file) => baseName(file.name).toLowerCase() === wanted);
  const scripts = files.filter((file) => isScript(file.name));
  const entry = scripts[0] ?? null;
  const embedded = entry ? readEmbedded(new TextDecoder().decode(entry.bytes)) : null;
  const info = byName('widget.json');
  return {
    info: embedded ? embedded.info : info ? parseJson(info.bytes) : null,
    words: embedded
      ? embedded.words
      : { en: byName('en.json') ? parseJson(byName('en.json').bytes) : null, ar: byName('ar.json') ? parseJson(byName('ar.json').bytes) : null },
    entry: entry ? { name: entry.name, bytes: entry.bytes } : null,
    builtFileNames: scripts.length > 1 ? scripts.map((file) => file.name) : null,
    repoFiles: null,
    contacted: null,
    loadErrors: null,
    downloads: null,
    resources: null,
    sizeUnknown: null,
    failedRequests: null,
    webrtcUsed: null,
    frameNavigated: null,
    messagesSent: [],
    ...measured,
  };
}

/** The widget link carried by the page address (`?link=<address>`), or null when there is none. */
export function linkFromSearch(search) {
  const link = new URLSearchParams(search).get('link');
  return link ? link.trim() : null;
}

/**
 * Reads a widget from a pasted link to its built file. `fetchBytes(address)` resolves to a Uint8Array or rejects; `language` words the failure.
 * Returns { files } or { error }. Nothing beside the file is read: its first line carries the info and the words.
 */
export async function filesFromLink(link, fetchBytes, language) {
  let url;
  try {
    url = new URL(link);
    if (!/^https?:$/.test(url.protocol)) throw new Error('scheme');
  } catch {
    return { error: say(language, 'badLink', { address: link }) };
  }
  try {
    return { files: [{ name: url.pathname.split('/').pop() || 'widget.js', bytes: await fetchBytes(url.href) }] };
  } catch (failure) {
    const status = failure?.status;
    return { error: status ? say(language, 'fetchNotOk', { address: url.href, status }) : say(language, 'fetchFailed', { address: url.href }) };
  }
}

const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * Downloads the shared React file when the widget's info says `"react": true`, and only then; `shared` is `rules.sharedReact` ({ address, sha256 }).
 * `fetchBytes(address)` resolves to a Uint8Array or rejects. Returns { text: null } when the widget does not use it, { text } when the file matches its fingerprint,
 * { failed: true } when the download fails or the fingerprint differs; a failed file is never handed on.
 */
export async function loadSharedReact(info, shared, fetchBytes) {
  if (info?.react !== true) return { text: null };
  try {
    const bytes = await fetchBytes(shared.address);
    const digest = hex(await crypto.subtle.digest('SHA-256', bytes));
    return digest === shared.sha256 ? { text: new TextDecoder().decode(bytes) } : { failed: true };
  } catch {
    return { failed: true };
  }
}

/** The four messages the frame sends a widget once it says ready, in the order the message list names them. */
export function messagesFor({ messages, settings, size, language, mode }) {
  const typeOf = (name) => messages.messages.find((message) => message.name === name).type;
  return [
    { type: typeOf('settings'), settings },
    { type: typeOf('size'), size: size.key, w: size.w, h: size.h },
    { type: typeOf('language'), code: language, direction: directionFor(language) },
    { type: typeOf('theme'), mode, variables: messages.sampleValues[mode] },
  ];
}

const finding = (item, language) => `<li class="finding finding-${item.level}" data-rule="${item.rule}">
<strong>${escapeHtml(item.rule)}</strong> <span class="level">${escapeHtml(LEVEL_WORDS[item.level][language])}</span> ${escapeHtml(item.title[language])}
<p>${escapeHtml(item.message[language])}</p>${item.fix ? `<p class="fix">${escapeHtml(item.fix[language])}</p>` : ''}</li>`;

/**
 * The checks as HTML in the page's language: what fails or is noted first, then what is not checked here.
 * Never lists a skipped check as passed.
 */
export function renderFindings(result, language) {
  const real = result.findings.filter((item) => item.level !== 'skipped');
  const later = result.findings.filter((item) => item.level === 'skipped');
  const failures = real.filter((item) => item.level === 'fail').length;
  const summary = failures === 0 ? say(language, 'allPassed') : say(language, 'failed', { count: failures });
  const sizeLine =
    result.size.bytes === null ? '' : `<p class="size">${escapeHtml(say(language, 'sizeLine', { bytes: result.size.bytes, limit: result.size.limit }))}</p>`;
  const laterHtml =
    later.length === 0
      ? ''
      : `<h3>${escapeHtml(say(language, 'laterTitle'))}</h3><ul class="later">${later.map((item) => finding(item, language)).join('')}</ul>`;
  return `<p class="summary summary-${failures === 0 ? 'ok' : 'fail'}">${escapeHtml(summary)}</p>${sizeLine}<ul class="problems">${real.map((item) => finding(item, language)).join('')}</ul>${laterHtml}`;
}
