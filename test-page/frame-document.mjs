// The homepage's frame page builder (app/src/platform/widgets/frameDocument.ts) in plain JavaScript; a test fails when the two behave differently (the shared React text is written as its own script between the loader's and the widget's).
import { frameLoader } from './frame-loader.mjs';

const NONCE = /^[A-Za-z0-9+/_-]{16,}={0,2}$/;

/** A new random key for one frame. */
export function makeNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes));
}

/** A host of letters, digits, dots and hyphens, as the URL parser writes it (an Arabic domain is already in its `xn--` form). */
const PLAIN_HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

/** The address's origin when it is a plain https address (no wildcard, no host character that could leave a policy value), otherwise null. */
export function plainHttpsOrigin(value) {
  if (typeof value !== 'string' || /[\s*]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && PLAIN_HOST.test(url.hostname) ? url.origin : null;
  } catch {
    return null;
  }
}

/** The origins of the declared addresses; an address that is not a secure web address is left out. */
export function allowedOrigins(outside) {
  const origins = new Set();
  for (const { address } of outside) {
    const origin = plainHttpsOrigin(address);
    if (origin) origins.add(origin);
  }
  return [...origins];
}

/** `<!--` followed anywhere later by `<script` puts the page's tokenizer in the state where the closing `</script>` no longer ends the script. */
const DOUBLE_ESCAPE = /<!--[\s\S]*<script[\s/>]/i;

/**
 * The widget's code as inline script text. `</script` is always written `<\/script`. `<!--` is written `<\!--` only when a later
 * `<script` would make the page's closing tag fail; both writings are the same text inside a string, and `<!--` elsewhere in the code is left as it is.
 */
export function escapeForInlineScript(code) {
  const closed = code.replace(/<\/script/gi, '<\\/script');
  return DOUBLE_ESCAPE.test(closed) ? closed.replace(/<!--/g, '<\\!--') : closed;
}

export function contentSecurityPolicy(outside, nonce) {
  const origins = allowedOrigins(outside);
  const sources = origins.length > 0 ? origins.join(' ') : "'none'";
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `connect-src ${sources}`,
    `img-src ${sources}`,
    `font-src ${sources}`,
    `media-src ${sources}`,
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ');
}

/** The whole page: `code` is the widget's file as text, `outside` its declared addresses, `nonce` one random key per frame; `react` is the shared React file's text, or absent when the widget does not use it. */
export function buildFrameDocument({ code, outside, nonce, react }) {
  if (!NONCE.test(nonce)) throw new Error('The frame needs a random key of at least 16 characters.');
  const policy = contentSecurityPolicy(outside, nonce);
  return [
    '<!doctype html>',
    '<html>',
    '<head>',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<meta charset="utf-8">',
    '<style>html,body{margin:0;padding:0;background:transparent}</style>',
    '</head>',
    '<body>',
    '<div id="root"></div>',
    `<script nonce="${nonce}">${escapeForInlineScript(frameLoader)}\nfnxFrameLoader.start(window);</script>`,
    ...(typeof react === 'string' ? [`<script nonce="${nonce}">${escapeForInlineScript(react)}</script>`] : []),
    `<script nonce="${nonce}">${escapeForInlineScript(code)}</script>`,
    '</body>',
    '</html>',
  ].join('\n');
}
