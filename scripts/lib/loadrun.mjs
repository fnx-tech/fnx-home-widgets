import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildFrameDocument, makeNonce } from '../../test-page/frame-document.mjs';
import { escapeHtml, loadSharedReact } from '../../test-page/logic.mjs';

export const LOAD_MESSAGES = {
  couldNotStart: 'The load run could not start.',
  reactUnavailable: 'The shared React file could not be loaded or does not match its fingerprint, so the widget was not run.',
};

const MAX_DOWNLOADS = 50;
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const ERROR_CAP = 200;
const WATCH_MS = 10000;
// After the watch, the browser's clock is moved forward in steps, so a timer set for minutes or hours fires inside the run and what it does is seen.
// `fastForward` fires each pending timer at most once per step, so an interval or an animation loop cannot hang the run.
const FORWARD_STEPS = 12;
const FORWARD_STEP_MS = 30 * 60 * 1000;
const AFTER_FORWARD_MS = 150;
const MAX_CONTROLS = 20;
const CLICK_TIMEOUT_MS = 1000;
const AFTER_CLICK_MS = 250;
// Buttons and their kin first, links last: a link may move the frame and end the run for the controls after it.
const CONTROL_SELECTORS = [
  'button:visible, [role="button"]:visible, summary:visible, input[type="button"]:visible, input[type="submit"]:visible',
  'a[href]:visible',
];
const WEBRTC_PREFIX = 'fnx-webrtc:';
const NESTED_FRAME_PREFIX = 'fnx-nested-frame:';
// The addresses the widget's own frame has while it only runs the page the homepage gave it; any other address means the widget moved its frame.
const QUIET_FRAME_URLS = ['about:srcdoc', 'about:blank'];
const VIOLATION_PREFIX = 'fnx-csp:';
// The address the page that holds the widget's frame is served from; the run's own page is not a contact of the widget.
const HOST_URL = 'https://load-run.fnx.invalid/';
const isWidgetTraffic = (address) => /^https?:/i.test(address) && address !== HOST_URL;

// Reports every blocked address from inside the sealed frame; requests the frame's browser rule blocks never reach the network log.
const VIOLATION_SCRIPT = `document.addEventListener('securitypolicyviolation', function (event) { console.debug('${VIOLATION_PREFIX}' + event.blockedURI); });`;

/** Clicks each visible control of the widget's frame once, buttons before links; a control that cannot be clicked is skipped. Returns how many were clicked. */
async function clickControls(page) {
  if (typeof page.frames !== 'function') return 0;
  const widget = page.frames().find((frame) => frame !== page.mainFrame());
  if (!widget) return 0;
  let clicked = 0;
  for (const selector of CONTROL_SELECTORS) {
    const count = Math.min(
      await widget
        .locator(selector)
        .count()
        .catch(() => 0),
      MAX_CONTROLS - clicked,
    );
    for (let index = 0; index < count; index += 1) {
      try {
        await widget.locator(selector).nth(index).click({ timeout: CLICK_TIMEOUT_MS, noWaitAfter: true });
        clicked += 1;
      } catch {
        // A control that is covered, gone or moved the frame is skipped.
      }
      await page.waitForTimeout(AFTER_CLICK_MS);
    }
  }
  return clicked;
}

/** Moves the installed fake clock ahead in steps, with a short real wait after each so the requests, navigations and errors a late timer causes are reported. A step that fails (the page is gone) ends the loop. */
async function runClockForward(clock, page) {
  for (let step = 0; step < FORWARD_STEPS; step += 1) {
    try {
      await clock.fastForward(FORWARD_STEP_MS);
    } catch {
      return;
    }
    await page.waitForTimeout(AFTER_FORWARD_MS);
  }
}

/** Playwright's `chromium`; `FNX_PLAYWRIGHT_MODULE` names another module (a `file:` address or a package name) where `playwright` is not installed. */
async function loadChromium() {
  const { chromium } = await import(process.env.FNX_PLAYWRIGHT_MODULE || 'playwright');
  return chromium;
}

/** A browser that is already running, reached over DevTools: each run gets a context of its own, and closing leaves the browser itself open. */
async function attachChromium(cdpUrl) {
  const connected = await (await loadChromium()).connectOverCDP(cdpUrl);
  const contexts = [];
  return {
    newContext: async (options) => {
      const context = await connected.newContext(options);
      contexts.push(context);
      return context;
    },
    close: async () => {
      for (const context of contexts) await context.close().catch(() => {});
      await connected.close();
    },
  };
}

// The store's own copy of the shared React file; the address in `shared` is the public one and is not contacted.
const readRepoReact = async () => new Uint8Array(await readFile(join(import.meta.dirname, '..', '..', 'helper', 'react-19.3.js')));

async function launchChromium() {
  const cdpUrl = process.env.FNX_CDP_URL;
  if (cdpUrl) return attachChromium(cdpUrl);
  return (await loadChromium()).launch();
}

/**
 * Opens the built widget once in a headless browser, in the same sealed frame and with the same browser rule the homepage uses, and reports what happened.
 * After the page loads it is watched for `settleMs`, and every visible button and link of the widget is clicked once (the first MAX_CONTROLS of them), so a contact behind a control is seen too. The browser's clock is then moved ahead six hours in steps, so a timer set for later fires inside the run; a launcher whose context has no `clock` skips that.
 * Result: { contacted: [address], loadErrors: [text], downloads: [{ address, bytes }], downloadsDropped: { tooMany, tooBig: [address] }, failedRequests: [address], frameNavigated: boolean, webrtcUsed: boolean, nestedFrameUsed: boolean, clicked: number, startError: string | null };
 * frameNavigated is true when the widget's frame went to any address but its own page, which only the widget moving its frame does (the browser rule cannot block that);
 * downloads holds every response body, whatever its status, up to MAX_DOWNLOADS of them; tooMany counts the responses past that and tooBig lists the bodies over MAX_BODY_BYTES, none of which are in downloads;
 * webrtcUsed is true when the widget called a WebRTC constructor, which the frame replaces by one that throws;
 * nestedFrameUsed is true when the widget tried to make a frame, object or embed, which the frame refuses;
 * startError is null, or the trimmed message of the error that stopped the run from starting (also written to the build log); the finding itself stays the fixed LOAD_MESSAGES text.
 * When `info.react` is true, the shared React file is read from the store's copy `helper/react-19.3.js` (`fetchBytes` replaces the read), checked against `shared.sha256` and put into the frame before the widget's code; if that fails the widget is not run and loadErrors holds LOAD_MESSAGES.reactUnavailable.
 * `launch` returns a Playwright browser and is replaceable; without it, the run starts its own Chromium, or, when `FNX_CDP_URL` is set (a local run), uses the browser already running at that DevTools address.
 */
export async function loadRun({ code, outside, info, shared, fetchBytes = readRepoReact, launch = launchChromium, settleMs = WATCH_MS }) {
  const contacted = new Set();
  const loadErrors = [];
  const downloads = [];
  const downloadsDropped = { tooMany: 0, tooBig: [] };
  let taken = 0;
  let webrtcUsed = false;
  let nestedFrameUsed = false;
  let clicked = 0;
  const failedRequests = new Set();
  let frameNavigated = false;
  let startError = null;
  let browser;
  const result = () => ({
    contacted: [...contacted],
    loadErrors,
    downloads,
    failedRequests: [...failedRequests],
    frameNavigated,
    downloadsDropped,
    webrtcUsed,
    nestedFrameUsed,
    clicked,
    startError,
  });
  try {
    const react = await loadSharedReact(info, shared, fetchBytes);
    if (react.failed) {
      loadErrors.push(LOAD_MESSAGES.reactUnavailable);
      return result();
    }
    browser = await launch();
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.addInitScript(VIOLATION_SCRIPT);
    // A launcher without a clock (an older or shared browser) keeps the real-time watch alone.
    const clock = context.clock && typeof context.clock.install === 'function' ? context.clock : null;
    await clock?.install();
    const page = await context.newPage();

    page.on('request', (request) => {
      if (isWidgetTraffic(request.url())) contacted.add(request.url());
    });
    page.on('console', (message) => {
      const text = message.text();
      if (message.type() === 'debug' && text.startsWith(VIOLATION_PREFIX)) {
        const blocked = text.slice(VIOLATION_PREFIX.length);
        if (/^https?:/i.test(blocked)) contacted.add(blocked);
      }
      if (message.type() === 'debug' && text.startsWith(WEBRTC_PREFIX)) webrtcUsed = true;
      if (message.type() === 'debug' && text.startsWith(NESTED_FRAME_PREFIX)) nestedFrameUsed = true;
    });
    page.on('requestfailed', (request) => {
      if (isWidgetTraffic(request.url()) && request.failure()?.errorText !== 'net::ERR_ABORTED') failedRequests.add(request.url());
    });
    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame() && !QUIET_FRAME_URLS.includes(frame.url())) frameNavigated = true;
    });
    // The browser can report one error twice; each text is listed once.
    const addLoadError = (text) => {
      if (!loadErrors.includes(text)) loadErrors.push(text);
    };
    page.on('pageerror', (error) => addLoadError(String(error?.message ?? error).slice(0, ERROR_CAP)));
    page.on('crash', () => addLoadError('The page crashed.'));
    page.on('response', async (response) => {
      if (!isWidgetTraffic(response.url())) return;
      if (taken >= MAX_DOWNLOADS) {
        downloadsDropped.tooMany += 1;
        return;
      }
      taken += 1;
      try {
        const body = await response.body();
        if (body.length <= MAX_BODY_BYTES) downloads.push({ address: response.url(), bytes: new Uint8Array(body) });
        else {
          downloadsDropped.tooBig.push(response.url());
          taken -= 1;
        }
      } catch {
        taken -= 1;
        // A body the browser dropped (a redirect, a cancelled request) is not a download.
      }
    });

    const document = buildFrameDocument({ code, react: react.text ?? undefined, outside: outside ?? [], nonce: makeNonce() });
    const host = `<!doctype html><iframe sandbox="allow-scripts" style="width:400px;height:400px" srcdoc="${escapeHtml(document)}"></iframe>`;
    // Not `setContent`: a browser reached over DevTools closes the page when a sealed frame is written into an empty one.
    await page.route(HOST_URL, (route) => route.fulfill({ contentType: 'text/html', body: host }));
    await page.goto(HOST_URL);
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    clicked = await clickControls(page);
    await page.waitForTimeout(settleMs);
    if (clock) await runClockForward(clock, page);
  } catch (error) {
    loadErrors.push(LOAD_MESSAGES.couldNotStart);
    startError = String(error?.message ?? error)
      .trim()
      .slice(0, ERROR_CAP);
    console.error(`${LOAD_MESSAGES.couldNotStart} Cause: ${startError}`);
  } finally {
    await browser?.close().catch(() => {});
  }
  return result();
}
