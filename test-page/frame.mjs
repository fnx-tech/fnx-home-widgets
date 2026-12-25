import { buildFrameDocument, makeNonce } from './frame-document.mjs';
import { frameProbe, REPORT_TYPE } from './frame-probe.mjs';
import { MAX_SAVE_BYTES } from './logic.mjs';

export { REPORT_TYPE };

/** The sealed frame: scripts may run, and nothing else is granted (no same-origin, so no storage and no reach into this page). */
export const FRAME_SANDBOX = 'allow-scripts';

const reports = new Map();
const loadsOf = new Map();

/**
 * What the open frames learned while their widgets loaded: { contacted, loadErrors, downloads, resources, sizeUnknown, failedRequests, webrtcUsed, frameNavigated } over every frame that has reported; frameNavigated is true when a frame loaded a second time.
 * null in all three means no frame has reported yet, and the checker then says "not measured".
 */
export function measureLoad() {
  if (reports.size === 0)
    return {
      contacted: null,
      loadErrors: null,
      downloads: null,
      resources: null,
      sizeUnknown: null,
      failedRequests: null,
      webrtcUsed: null,
      frameNavigated: null,
    };
  const all = [...reports.values()];
  return {
    contacted: [...new Set(all.flatMap((report) => report.contacted))],
    loadErrors: [...new Set(all.flatMap((report) => report.loadErrors))],
    downloads: all.flatMap((report) => report.downloads),
    resources: all.flatMap((report) => report.resources),
    sizeUnknown: [...new Set(all.flatMap((report) => report.sizeUnknown))],
    failedRequests: [...new Set(all.flatMap((report) => report.failedRequests))],
    webrtcUsed: all.some((report) => report.webrtcUsed),
    frameNavigated: [...loadsOf.values()].some((count) => count > 1),
  };
}

const texts = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);

function readReport(message) {
  const downloads = Array.isArray(message.downloads)
    ? message.downloads.filter((item) => item && typeof item.address === 'string' && item.bytes instanceof Uint8Array)
    : [];
  const resources = Array.isArray(message.resources)
    ? message.resources.filter((item) => item && typeof item.address === 'string' && Number.isFinite(item.bytes) && item.bytes >= 0)
    : [];
  return {
    contacted: texts(message.contacted),
    loadErrors: texts(message.loadErrors),
    downloads,
    resources,
    sizeUnknown: texts(message.sizeUnknown),
    failedRequests: texts(message.failedRequests),
    webrtcUsed: message.webrtcUsed === true,
  };
}

// The probe goes right after the root element, before the homepage's own scripts, under the same nonce.
const withProbe = (page, nonce) => page.replace('<div id="root"></div>\n', `<div id="root"></div>\n<script nonce="${nonce}">${frameProbe}</script>\n`);

/**
 * Puts one widget into one box; `react` is the checked text of the shared React file when the widget's info asks for it, otherwise absent.
 * `types` holds the message types `ready` and `save` from the message list. Returns { element, send(messages), dispose() }.
 * `onSent(type)` is called for every message the widget sends; `onSave(settings)` for a save within the size limit; `onSaveTooBig()` otherwise;
 * `onReport()` when the frame has told what it contacted or downloaded (read it with `measureLoad()`).
 */
export function mountFrame({ doc, win, box, code, react, info, types, onSent, onSave, onSaveTooBig, onReady, onReport }) {
  const element = doc.createElement('iframe');
  element.setAttribute('sandbox', FRAME_SANDBOX);
  element.title = box.key;
  element.style.cssText = `width:${box.width}px;height:${box.height}px;border:0;display:block`;
  const nonce = makeNonce();
  element.srcdoc = withProbe(buildFrameDocument({ code, react, outside: info?.outside ?? [], nonce }), nonce);

  // A sealed frame's messages all come from the origin "null", so the sender is told apart by its window.
  const listener = (event) => {
    if (event.source !== element.contentWindow) return;
    const message = event.data;
    if (!message || typeof message !== 'object' || typeof message.type !== 'string') return;
    if (message.type === REPORT_TYPE) {
      reports.set(element, readReport(message));
      onReport?.();
      return;
    }
    onSent(message.type);
    if (message.type === types.ready) onReady();
    if (message.type === types.save) {
      const text = JSON.stringify(message.settings ?? null);
      if (text === undefined || new TextEncoder().encode(text).length > MAX_SAVE_BYTES) onSaveTooBig();
      else onSave(message.settings);
    }
  };
  win.addEventListener('message', listener);
  // A widget that moves its own frame (location.href = ...) can send data out where the browser rule does not reach; the frame loads once and no more.
  element.addEventListener('load', () => loadsOf.set(element, (loadsOf.get(element) ?? 0) + 1));

  return {
    element,
    send: (messages) => {
      for (const message of messages) element.contentWindow?.postMessage(message, '*');
    },
    dispose: () => {
      win.removeEventListener('message', listener);
      reports.delete(element);
      loadsOf.delete(element);
      element.remove();
    },
  };
}
