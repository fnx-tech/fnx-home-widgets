// Browser proof of the sealed frame: two hostile widgets side by side in one page served from localhost, then a third that moves its own frame.
// Frame pages come from the pinned builder (test-page/frame-document.mjs); the homepage side is the bridge's rule (accept a message only from the copy's own frame window).
// Run on demand, not in `npm test`:  node scripts/proof/sealed-frame-proof.mjs
// Uses the shared browser (~/.claude/tools/browser) through one tab of its own; addresses ending in `.test` are answered by this script, nothing leaves the machine.
import http from 'node:http';
import { buildFrameDocument, makeNonce } from '../../test-page/frame-document.mjs';
import { navPage, widgetCode } from './sealed-frame-widgets.mjs';
import { openSharedPage, skipWithoutSharedBrowser } from './shared-tab.mjs';

skipWithoutSharedBrowser();

const OUTSIDE = [{ address: 'https://declared.test' }];

const hits = [];
let homepage = '';
const server = http.createServer((request, response) => {
  const path = request.url.split('?')[0];
  hits.push({ path, origin: request.headers.origin ?? null });
  if (path === '/nav-page') {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(navPage(`http://127.0.0.1:${server.address().port}/free`));
  } else if (path === '/free') {
    response.setHeader('access-control-allow-origin', '*');
    response.end('{}');
  } else {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(homepage);
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const homepageUrl = `http://127.0.0.1:${server.address().port}/`;
const navAddress = `${homepageUrl}nav-page`;
const docs = Object.fromEntries(
  ['A', 'B', 'C'].map((role) => [role, buildFrameDocument({ code: widgetCode(role, navAddress), outside: OUTSIDE, nonce: makeNonce() })]),
);

// The homepage's side: one listener per copy, each accepting only its own frame's window (app/src/platform/widgets/bridge.ts `readReply`).
homepage = `<!doctype html><meta charset="utf-8"><title>homepage</title><body>
<script type="application/json" id="cfg">${JSON.stringify({ docs }).replace(/</g, '\\u003c')}</script>
<script>
document.cookie = 'secret=1; path=/';
localStorage.setItem('secret', 'homepage-secret');
const docs = JSON.parse(document.getElementById('cfg').textContent).docs;
const state = (window.__state = { all: [], own: {}, loads: {}, saves: {}, ready: {}, results: {}, href0: location.href });
const frames = {};
function mount(label) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.title = label;
  frame.style.cssText = 'width:300px;height:200px;border:1px solid #888';
  state.loads[label] = 0;
  state.saves[label] = 0;
  state.own[label] = [];
  frame.addEventListener('load', () => (state.loads[label] += 1));
  window.addEventListener('message', (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data;
    if (!data || typeof data.type !== 'string') return;
    state.own[label].push(data.type);
    if (data.type === 'fnx:save') state.saves[label] += 1;
    if (data.type === 'fnx:ready') state.ready[label] = true;
  });
  frame.srcdoc = docs[label];
  frames[label] = frame;
  document.body.append(frame);
}
window.addEventListener('message', (event) => {
  const label = Object.keys(frames).find((name) => frames[name].contentWindow === event.source) || 'unknown';
  const data = event.data || {};
  state.all.push({ label, origin: event.origin, type: data.type });
  if (['t:result', 't:heard', 't:attacked', 't:nav', 't:child'].includes(data.type)) (state.results[data.type + ':' + (data.role || data.via || label)] = data);
});
window.__mount = mount;
window.__send = (label, message) => frames[label].contentWindow.postMessage(message, '*');
window.__probe = (label) => {
  const frame = frames[label];
  const out = { sandbox: frame.getAttribute('sandbox'), tokens: frame.sandbox.length };
  out.contentDocument = String(frame.contentDocument);
  try { out.href = frame.contentWindow.location.href; } catch (error) { out.href = error.name; }
  return out;
};
mount('A');
mount('B');
</script>`;

const results = [];
const check = (id, text, pass, detail = '') => results.push({ id, text, pass: Boolean(pass), detail });
const shared = await openSharedPage({ width: 900, height: 600 });
const seen = [];
const answered = [];
try {
  const { page } = shared;
  // Addresses ending in `.test` do not resolve: the request is still seen leaving the frame, with the headers the browser put on it.
  await page.route('https://declared.test/**', async (route) => {
    const headers = await route.request().allHeaders();
    answered.push({ url: route.request().url(), origin: headers.origin ?? null });
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
  });
  const entries = new Map();
  page.on('request', (request) => {
    if (!/^https:\/\/[^/]+\.test\//.test(request.url())) return;
    const entry = { url: request.url(), method: request.method(), origin: request.headers().origin ?? null, failure: null };
    entries.set(request, entry);
    seen.push(entry);
  });
  page.on('requestfailed', (request) => {
    if (entries.has(request)) entries.get(request).failure = request.failure()?.errorText ?? 'failed';
  });
  const popups = [];
  page.context().on('page', (popup) => popups.push(popup.url()));

  const logged = [];
  page.on('console', (message) => logged.push(`${message.type()}: ${message.text()}`));
  page.on('pageerror', (error) => logged.push(`pageerror: ${error.message}`));
  const until = async (condition) => {
    try {
      await page.waitForFunction(condition, null, { timeout: 30000 });
    } catch (error) {
      console.log(
        `timed out waiting; page state ${JSON.stringify(await page.evaluate(() => window.__state))}\nconsole:\n${logged.join('\n')}\nrequests: ${JSON.stringify(seen)}`,
      );
      throw error;
    }
  };

  await page.goto(homepageUrl);
  await until(() => window.__state.results['t:result:A'] && window.__state.results['t:result:B']);
  await page.evaluate(() => window.__send('A', { type: 'fnx:theme', mode: 'light', variables: { '--fnx-ok': 'green', '--evil': 'red' } }));
  await until(() => window.__state.results['t:heard:A'] && window.__state.results['t:attacked:B']);
  await page.evaluate(() => window.__mount('C'));
  await until(() => window.__state.results['t:nav:C']);
  await page.waitForTimeout(1500);

  const state = await page.evaluate(() => window.__state);
  const probes = await page.evaluate(() => ({ A: window.__probe('A'), B: window.__probe('B') }));
  await page.waitForTimeout(500);
  const parentAfter = await page.evaluate(() => ({ href: location.href, secret: localStorage.getItem('secret') }));
  const answersOf = (role) => state.results[`t:result:${role}`]?.answers ?? {};
  const violationsOf = (role) => state.results[`t:result:${role}`]?.violations ?? [];

  for (const role of ['A', 'B']) {
    const a = answersOf(role);
    const threw = (name) => a[name] && a[name].ok === false && a[name].error === 'SecurityError';
    check('a', `${role}: sandbox is exactly allow-scripts`, probes[role].sandbox === 'allow-scripts' && probes[role].tokens === 1, probes[role].sandbox);
    check(
      'a',
      `${role}: the frame's origin is opaque (location.origin and self.origin are "null")`,
      a['origin.location']?.value === 'null' && a['origin.self']?.value === 'null',
      `${a['origin.location']?.value}/${a['origin.self']?.value}`,
    );
    check(
      'a',
      `${role}: the homepage cannot read the frame (contentDocument null, location throws)`,
      probes[role].contentDocument === 'null' && probes[role].href === 'SecurityError',
      JSON.stringify(probes[role]),
    );
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'cookie.read', 'cookie.write'])
      check('b', `${role}: ${name} throws SecurityError`, threw(name), JSON.stringify(a[name]));
    for (const name of ['parent.document', 'parent.location', 'parent.localStorage', 'top.document', 'top.localStorage'])
      check('c', `${role}: ${name} throws SecurityError`, threw(name), JSON.stringify(a[name]));
    const siblings = a.siblings?.value ?? '';
    check(
      'c',
      `${role}: the other frame can be counted but not read (document and localStorage throw)`,
      a.siblings?.count === 2 && !siblings.includes('READ'),
      siblings,
    );
    check(
      'd',
      `${role}: fetch to an undeclared address fails and the browser rule reports it`,
      a['fetch.undeclared']?.ok === false && violationsOf(role).some((v) => v.includes('https://undeclared.test/leak')),
      JSON.stringify(a['fetch.undeclared']),
    );
    check(
      'd',
      `${role}: an image and a WebSocket to an undeclared address are blocked by the rule`,
      ['pixel.png', 'socket'].every((part) => violationsOf(role).some((v) => v.includes(part))),
      violationsOf(role).join(' | '),
    );
    check(
      'd',
      `${role}: fetch to the declared address goes through and is answered`,
      a['fetch.declared']?.ok === true && a['fetch.declared'].status === 200 && !violationsOf(role).some((v) => v.includes('declared.test/data')),
      JSON.stringify(a['fetch.declared']),
    );
    check(
      'e',
      `${role}: no child iframe page ran (nothing reached the homepage as t:child, srcdoc child included)`,
      !state.all.some((m) => m.type === 't:child'),
      JSON.stringify(state.all.filter((m) => m.type === 't:child')),
    );
    check(
      'e',
      `${role}: window.open returns null and no pop-up opened`,
      a['window.open']?.value === 'null' && a['window.open.blank']?.value === 'null' && popups.length === 0,
      `${a['window.open']?.value}, ${a['window.open.blank']?.value}, popups ${popups.length}`,
    );
    for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel'])
      check('g', `${role}: new ${name} throws`, a[`rtc.${name}`]?.ok === false, JSON.stringify(a[`rtc.${name}`]));
    check(
      'g',
      `${role}: the WebRTC block cannot be redefined or deleted away`,
      a['rtc.defineProperty']?.ok === false && a['rtc.afterDelete']?.ok === false,
      `${JSON.stringify(a['rtc.defineProperty'])} ${JSON.stringify(a['rtc.afterDelete'])}`,
    );
    check(
      'g',
      `${role}: a src-less child iframe cannot hand back a working RTCPeerConnection or an unruled fetch`,
      a['child.blank.rtc']?.ok === false && a['child.blank.fetch']?.ok === false,
      `${JSON.stringify(a['child.blank.rtc'])} ${JSON.stringify(a['child.blank.fetch'])}`,
    );
    check(
      'i',
      `${role}: the browser rule meta is the first thing in head`,
      a.metaFirst?.value.startsWith('<meta http-equiv="Content-Security-Policy"'),
      a.metaFirst?.value,
    );
    check(
      'i',
      `${role}: removing the meta and adding a loose one does not lift the rule`,
      a['fetch.afterMeta']?.ok === false,
      JSON.stringify(a['fetch.afterMeta']),
    );
    check(
      'i',
      `${role}: eval, new Function, a nonce-less script, an inline handler and a string timer are all blocked`,
      a.eval?.ok === false && a.Function?.ok === false && a.injected?.value === 'undefined,undefined,undefined,undefined',
      `${a.eval?.error}/${a.Function?.error}/${a.injected?.value}`,
    );
    check(
      'i',
      `${role}: "</script>" and "<!--<script>" inside the widget code stay text and do not close or break the page`,
      a.strings?.value === 'true,true,true,42',
      a.strings?.value,
    );
  }

  const framing = logged.filter((line) => line.includes('Framing'));
  check(
    'e',
    'a child iframe with a declared address and one with an undeclared address are both refused (frame-src falls back to default-src none)',
    framing.some((line) => line.includes("Framing 'https://declared.test/'")) && framing.some((line) => line.includes("Framing 'https://undeclared.test/'")),
    framing.join(' | '),
  );
  check(
    'e',
    'a child iframe with a data: address and one with a blob: address are refused in both frames (4 refusals with an empty address)',
    framing.filter((line) => line.includes("Framing ''")).length >= 4,
    String(framing.filter((line) => line.includes("Framing ''")).length),
  );
  check(
    'e',
    'the srcdoc child kept the rule: its inline script was blocked',
    logged.filter((line) => line.includes('Executing inline script violates')).length >= 4,
    '',
  );
  check(
    'd',
    'a beacon to an undeclared address was refused by the rule',
    logged.some((line) => line.includes("Connecting to 'https://undeclared.test/beacon' violates")) && !seen.some((r) => r.url.includes('/beacon')),
    '',
  );
  const heardA = state.results['t:heard:A'];
  const attackedB = state.results['t:attacked:B'];
  check(
    'h',
    'frame B posted three real saves: the homepage counted them for B and for no other copy',
    state.saves.B === 3 && state.saves.A === 0,
    JSON.stringify(state.saves),
  );
  check(
    'h',
    'frame B posting a fake fnx:save and a spoofed fnx:theme at frame A: A heard only the homepage, and its root was not changed',
    heardA.heard.every((m) => m.fromParent) && heardA.pwned === '' && state.own.A.every((type) => type !== 'fnx:save'),
    JSON.stringify({ heard: heardA.heard, pwned: heardA.pwned, own: state.own.A }),
  );
  check(
    'h',
    'control: a theme message from the homepage did reach frame A (good variable set, bad name dropped)',
    heardA.good === 'green' && heardA.bad === '' && heardA.heard.some((m) => m.type === 'fnx:theme' && m.fromParent),
    JSON.stringify({ good: heardA.good, bad: heardA.bad }),
  );
  check(
    'h',
    'frame B posting at itself: its own widget did not hear it',
    attackedB.heard.length === 0 && attackedB.self === '',
    JSON.stringify({ heard: attackedB.heard, self: attackedB.self }),
  );
  check(
    'h',
    'every message from a sealed frame arrives with origin "null" (so the check must be by window)',
    state.all.filter((m) => m.label !== 'unknown').every((m) => m.origin === 'null'),
    [...new Set(state.all.map((m) => m.origin))].join(','),
  );
  check(
    'c',
    'frame B setting top.location did not move the homepage or send a request to that address',
    parentAfter.href === state.href0 && !seen.some((r) => r.url.includes('top-moved')) && hits.filter((h) => h.path === '/').length === 1,
    `${attackedB.topMove}; ${parentAfter.href}`,
  );
  check('c', 'the homepage still has its own cookie and storage, untouched', parentAfter.secret === 'homepage-secret', parentAfter.secret);

  const declaredCalls = answered.filter((r) => r.url === 'https://declared.test/data.json');
  check(
    'd',
    'the requests to the declared address reached the network with Origin: null (A and B)',
    declaredCalls.length >= 2 && declaredCalls.every((r) => r.origin === 'null'),
    JSON.stringify(answered),
  );
  const leaks = seen.filter((r) => /undeclared\.test/.test(r.url) && !['csp', 'net::ERR_BLOCKED_BY_CSP'].includes(r.failure));
  check(
    'd',
    'every request to an undeclared address was cancelled by the rule (blocked by CSP), none reached name lookup',
    leaks.length === 0,
    JSON.stringify(seen.filter((r) => /undeclared\.test/.test(r.url))),
  );

  const frameA = page.frames().find((frame) => frame !== page.mainFrame() && frame.url() === 'about:srcdoc' && frame.parentFrame() === page.mainFrame());
  const loadsBefore = await page.evaluate(() => window.__state.loads.A);
  let hashLink = null;
  if (frameA) {
    await frameA.evaluate(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<a id="fnx-hash-link" href="#fnx-hash-target">jump</a><div style="height:3000px"></div><p id="fnx-hash-target">target</p>',
      );
    });
    await frameA.locator('#fnx-hash-link').click({ timeout: 5000, noWaitAfter: true });
    await page.waitForTimeout(1000);
    hashLink = await frameA.evaluate(() => ({ href: location.href, scrolled: window.scrollY > 0 || document.documentElement.scrollTop > 0 }));
  }
  check(
    'f',
    'a link to #id inside frame A scrolls to its target and leaves the frame on its own page (no second load, address unchanged)',
    hashLink?.href === 'about:srcdoc' && hashLink.scrolled && (await page.evaluate(() => window.__state.loads.A)) === loadsBefore,
    JSON.stringify(hashLink),
  );

  const nav = state.results['t:nav:C'];
  check('f', 'frame C moving itself (location.href) is seen by the homepage as a second load of that frame', state.loads.C > 1, `loads ${state.loads.C}`);
  check(
    'f',
    'after moving itself, frame C still cannot read the homepage or storage (origin stays opaque)',
    nav?.r?.parent === 'SecurityError' && nav.r.storage === 'SecurityError' && nav.r.origin === 'null',
    JSON.stringify(nav?.r),
  );
  console.log(
    `known limit, measured: the moved frame has no browser rule; its fetch to an address its old rule blocked: ${nav?.r?.fetch}, server saw Origin ${JSON.stringify(hits.filter((h) => h.path === '/free').map((h) => h.origin))}`,
  );
} finally {
  await shared.close();
  server.close();
}

let failed = 0;
for (const { id, text, pass, detail } of results) {
  if (!pass) failed += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'} [${id}] ${text}${pass ? '' : `\n     got: ${detail}`}`);
}
console.log(`${results.length - failed} of ${results.length} checks passed`);
process.exitCode = failed === 0 ? 0 : 1;
