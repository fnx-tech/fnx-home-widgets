import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { runChecks } from '../checker/checker.mjs';
import { goodInput } from '../checker/fixtures/cases.mjs';
import { loadRulebook } from '../checker/load.mjs';
import { FRAME_SANDBOX, measureLoad, mountFrame, REPORT_TYPE } from '../test-page/frame.mjs';
import * as pinned from '../test-page/frame-document.mjs';
import { frameLoader } from '../test-page/frame-loader.mjs';
import { frameProbe } from '../test-page/frame-probe.mjs';

const book = loadRulebook();
const root = join(import.meta.dirname, '..');
const check = (input) => runChecks(input, { ...book, where: 'test-page' });
const types = { ready: 'fnx:ready', save: 'fnx:save' };
const NONCE = 'AbCdEfGhIjKlMnOpQrSt';
const declared = { address: 'https://api.example.com/time', reason: 'r', when: 'w' };

/** A frame in a fake page: `hear(data)` delivers a message as if the frame's window sent it. */
function mountFake(outside = [declared]) {
  const listeners = [];
  const frameWindow = {};
  const attributes = {};
  const loads = [];
  const element = {
    setAttribute: (name, value) => (attributes[name] = value),
    addEventListener: (_name, listener) => loads.push(listener),
    style: {},
    remove() {},
    contentWindow: frameWindow,
  };
  const handle = mountFrame({
    doc: { createElement: () => element },
    win: {
      addEventListener: (_name, listener) => listeners.push(listener),
      removeEventListener: (_name, listener) => listeners.splice(listeners.indexOf(listener), 1),
    },
    box: { key: '1x1', width: 52, height: 52 },
    code: 'draw();',
    info: { outside },
    types,
    onSent: () => {},
    onReady: () => {},
    onReport: () => {},
  });
  const hear = (data, source = frameWindow) => {
    for (const listener of [...listeners]) listener({ source, data });
  };
  const load = () => {
    for (const listener of loads) listener();
  };
  return { element, attributes, handle, hear, load };
}

const report = (contacted, extra = {}) => ({ type: REPORT_TYPE, contacted, loadErrors: [], downloads: [], ...extra });

describe('test page frame', () => {
  it('is sealed with allow-scripts only', () => {
    const { attributes, handle } = mountFake();
    expect(FRAME_SANDBOX).toBe('allow-scripts');
    expect(attributes.sandbox).toBe('allow-scripts');
    expect(attributes.sandbox).not.toContain('allow-same-origin');
    handle.dispose();
  });

  it('puts the browser rule first and allows outside calls only to declared origins', () => {
    const page = pinned.buildFrameDocument({ code: 'x();', outside: [declared], nonce: NONCE });
    expect(page.indexOf('http-equiv="Content-Security-Policy"')).toBeLessThan(page.indexOf('<script'));
    expect(page).toContain('connect-src https://api.example.com');
    expect(pinned.buildFrameDocument({ code: 'x();', outside: [], nonce: NONCE })).toContain("connect-src 'none'");
    expect(() => pinned.buildFrameDocument({ code: 'x();', outside: [], nonce: 'short' })).toThrow();
    expect(pinned.buildFrameDocument({ code: 'var a = "</script><b>";', outside: [], nonce: NONCE })).not.toContain('"</script><b>');
  });

  it('adds the probe under the frame nonce after the root element and before the frame script', () => {
    const { element } = mountFake();
    const nonce = /<script nonce="([^"]+)">\(function/.exec(element.srcdoc)[1];
    expect(element.srcdoc).toContain(`<script nonce="${nonce}">${frameLoader.slice(0, 20)}`);
    expect(element.srcdoc.indexOf('<div id="root">')).toBeLessThan(element.srcdoc.indexOf(`'${REPORT_TYPE}'`));
    expect(element.srcdoc.indexOf(`'${REPORT_TYPE}'`)).toBeLessThan(element.srcdoc.indexOf('fnxFrameLoader.start'));
    expect(element.srcdoc).toContain('connect-src https://api.example.com');
  });

  it('keeps the report message in the message list', () => {
    const list = JSON.parse(readFileSync(join(root, 'rulebook', 'messages.json'), 'utf8'));
    expect(list.testPageReports.map((message) => message.type)).toEqual([REPORT_TYPE]);
    expect(list.messages.map((message) => message.type)).not.toContain(REPORT_TYPE);
  });

  it('says "not measured" until a frame reports, then reports what the frame saw', async () => {
    expect(measureLoad()).toEqual({
      contacted: null,
      loadErrors: null,
      downloads: null,
      resources: null,
      sizeUnknown: null,
      failedRequests: null,
      webrtcUsed: null,
      frameNavigated: null,
    });
    const { handle, hear } = mountFake();
    hear(
      report(['https://api.example.com/time'], {
        loadErrors: ['boom'],
        downloads: [{ address: 'https://api.example.com/time', bytes: new Uint8Array([1, 2]) }],
      }),
    );
    const measured = measureLoad();
    expect(measured.contacted).toEqual(['https://api.example.com/time']);
    expect(measured.loadErrors).toEqual(['boom']);
    expect(measured.downloads).toEqual([{ address: 'https://api.example.com/time', bytes: new Uint8Array([1, 2]) }]);
    handle.dispose();
    expect(measureLoad().contacted).toBeNull();
  });

  it('passes on the sizes the browser reported, the downloads of unknown size and the failed requests', () => {
    const { handle, hear } = mountFake();
    hear(
      report([], {
        resources: [
          { address: 'https://api.example.com/a.png', bytes: 120 },
          { address: 'x', bytes: -1 },
        ],
        sizeUnknown: ['https://other.example.org/font.woff2'],
        failedRequests: ['https://api.example.com/time'],
      }),
    );
    const measured = measureLoad();
    expect(measured.resources).toEqual([{ address: 'https://api.example.com/a.png', bytes: 120 }]);
    expect(measured.sizeUnknown).toEqual(['https://other.example.org/font.woff2']);
    expect(measured.failedRequests).toEqual(['https://api.example.com/time']);
    handle.dispose();
  });

  it('reports a WebRTC use that the frame loader logs, and fails it as webrtc-used', async () => {
    const sent = [];
    const debugged = [];
    const sandbox = {
      console: { debug: (text) => debugged.push(text) },
      parent: { postMessage: (message) => sent.push(message) },
      document: { baseURI: 'https://example.com/' },
      addEventListener() {},
      setTimeout: (run) => run(),
      XMLHttpRequest: { prototype: { open() {} } },
      navigator: {},
    };
    sandbox.window = sandbox;
    vm.runInNewContext(frameProbe, sandbox);
    expect(sent.at(-1).webrtcUsed).toBe(false);
    sandbox.console.debug('fnx-webrtc:RTCPeerConnection');
    expect(debugged).toEqual(['fnx-webrtc:RTCPeerConnection']);
    expect(sent.at(-1)).toMatchObject({ type: REPORT_TYPE, webrtcUsed: true });

    const { handle, hear } = mountFake();
    hear(report([], { webrtcUsed: true }));
    expect(measureLoad().webrtcUsed).toBe(true);
    const bad = await check({ ...goodInput(), ...measureLoad() });
    expect(bad.findings.filter((finding) => finding.code === 'webrtc-used')).toMatchObject([{ rule: 'WR-07', level: 'fail' }]);
    handle.dispose();
  });

  it('fails a widget whose frame loads a second time, and not one that loads once', async () => {
    const quiet = mountFake();
    quiet.hear(report([]));
    quiet.load();
    const fine = await check({ ...goodInput(), ...measureLoad() });
    expect(fine.findings.some((finding) => finding.code === 'frame-navigated')).toBe(false);
    quiet.handle.dispose();

    const moved = mountFake();
    moved.hear(report([]));
    moved.load();
    moved.load();
    expect(measureLoad().frameNavigated).toBe(true);
    const bad = await check({ ...goodInput(), ...measureLoad() });
    expect(bad.findings.filter((finding) => finding.code === 'frame-navigated')).toMatchObject([{ rule: 'WR-07', level: 'fail' }]);
    expect(bad.ok).toBe(false);
    moved.handle.dispose();
  });

  it('ignores a report that does not come from the frame window', () => {
    const { handle, hear } = mountFake();
    hear(report(['https://evil.example.net/']), {});
    expect(measureLoad().contacted).toBeNull();
    handle.dispose();
  });

  it('finds an undeclared address a widget contacted and none when it contacted only declared ones', async () => {
    const { handle, hear } = mountFake();
    hear(report(['https://tracker.example.net/ping']));
    const bad = await check({ ...goodInput(), ...measureLoad(), contacted: measureLoad().contacted });
    expect(bad.findings.some((finding) => finding.code === 'address-undeclared')).toBe(true);
    handle.dispose();

    const clean = mountFake();
    clean.hear(report(['https://api.example.com/time']));
    const good = await check({ ...goodInput(), ...measureLoad() });
    expect(good.findings.some((finding) => finding.code === 'address-undeclared')).toBe(false);
    clean.handle.dispose();
  });

  it('does not count a report as a message the widget sent', () => {
    const sent = [];
    const listeners = [];
    const frameWindow = {};
    const element = { setAttribute() {}, addEventListener() {}, style: {}, remove() {}, contentWindow: frameWindow };
    mountFrame({
      doc: { createElement: () => element },
      win: { addEventListener: (_name, listener) => listeners.push(listener), removeEventListener() {} },
      box: { key: '1x1', width: 52, height: 52 },
      code: '',
      info: {},
      types,
      onSent: (type) => sent.push(type),
    });
    listeners[0]({ source: frameWindow, data: report([]) });
    expect(sent).toEqual([]);
  });
});

const HOME = join(root, '..', 'fnx-home', 'app', 'src', 'platform', 'widgets');
const SOURCE_BUILDER = join(HOME, 'frameDocument.ts');
const SOURCE_LOADER = join(HOME, 'frame-loader.js');

/** The homepage's builder, with its types removed and its `?raw` import replaced by the loader text, loaded as it stands. */
async function loadSourceBuilder() {
  const loader = readFileSync(SOURCE_LOADER, 'utf8');
  const code = stripTypeScriptTypes(readFileSync(SOURCE_BUILDER, 'utf8'), { mode: 'strip' }).replace(
    /import frameLoader from '[^']+';/,
    `const frameLoader = ${JSON.stringify(loader)};`,
  );
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

describe.skipIf(!existsSync(SOURCE_BUILDER) || !existsSync(SOURCE_LOADER))('the pinned frame builder (skipped when ../fnx-home is absent, as on CI)', () => {
  const outsides = [
    [],
    [declared],
    [declared, { address: 'https://other.example.org:8443/x', reason: 'r', when: 'w' }, { address: 'https://api.example.com/again', reason: 'r', when: 'w' }],
    [
      { address: 'http://insecure.example.com/', reason: 'r', when: 'w' },
      { address: 'not an address', reason: 'r', when: 'w' },
      { address: 'https://*.example.com', reason: 'r', when: 'w' },
      { address: 'https://a.example.com;script-src/', reason: 'r', when: 'w' },
    ],
  ];
  const codes = ['draw();', 'var a = "</script><b>"; // <!-- </SCRIPT >', '', 'var s = "<!--<script>x";', 'var r = a<!--b;'];

  it('has the homepage frame script word for word', () => {
    expect(frameLoader).toBe(readFileSync(SOURCE_LOADER, 'utf8'));
  });

  it('builds the same page, policy and escapes as the homepage for every input', async () => {
    const source = await loadSourceBuilder();
    for (const outside of outsides) {
      expect(pinned.allowedOrigins(outside)).toEqual(source.allowedOrigins(outside));
      expect(pinned.contentSecurityPolicy(outside, NONCE)).toBe(source.contentSecurityPolicy(outside, NONCE));
      for (const code of codes) {
        expect(pinned.buildFrameDocument({ code, outside, nonce: NONCE })).toBe(source.buildFrameDocument({ code, outside, nonce: NONCE }));
        expect(pinned.escapeForInlineScript(code)).toBe(source.escapeForInlineScript(code));
      }
    }
  });

  it('refuses the same keys as the homepage', async () => {
    const source = await loadSourceBuilder();
    for (const nonce of ['short', 'has space in it......', '', 'AbCdEfGhIjKlMnOpQrSt==', 'AbCdEfGhIjKlMnOpQrSt===']) {
      const pinnedRefuses = (() => {
        try {
          pinned.buildFrameDocument({ code: '', outside: [], nonce });
          return false;
        } catch {
          return true;
        }
      })();
      const sourceRefuses = (() => {
        try {
          source.buildFrameDocument({ code: '', outside: [], nonce });
          return false;
        } catch {
          return true;
        }
      })();
      expect(pinnedRefuses, nonce).toBe(sourceRefuses);
    }
    expect(pinned.makeNonce()).toMatch(/^[A-Za-z0-9+/_-]{16,}={0,2}$/);
    expect(source.makeNonce()).toMatch(/^[A-Za-z0-9+/_-]{16,}={0,2}$/);
  });
});

describe('the shared React script in the frame page', () => {
  const react = 'globalThis.React = {}; var s = "</script>";';
  const scripts = (page) => [...page.matchAll(/<script nonce="([^"]+)">([\s\S]*?)<\/script>/g)];

  it('is its own script after the frame loader and before the widget, with the same key, escaped like the widget', () => {
    const page = pinned.buildFrameDocument({ code: 'draw();', outside: [], nonce: NONCE, react });
    const found = scripts(page);
    expect(found).toHaveLength(3);
    expect(found.map((script) => script[1])).toEqual([NONCE, NONCE, NONCE]);
    expect(found[0][2]).toContain('fnxFrameLoader.start(window);');
    expect(found[1][2]).toBe(pinned.escapeForInlineScript(react));
    expect(found[1][2]).toContain('<\\/script>');
    expect(found[2][2]).toBe('draw();');
  });

  it('is absent when no text is given, and the page is the same as before', () => {
    const without = pinned.buildFrameDocument({ code: 'draw();', outside: [], nonce: NONCE });
    expect(scripts(without)).toHaveLength(2);
    expect(pinned.buildFrameDocument({ code: 'draw();', outside: [], nonce: NONCE, react: undefined })).toBe(without);
  });

  it('leaves the browser rule unchanged', () => {
    const policy = (page) => page.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
    const withReact = pinned.buildFrameDocument({ code: '', outside: [declared], nonce: NONCE, react });
    const withoutReact = pinned.buildFrameDocument({ code: '', outside: [declared], nonce: NONCE });
    expect(policy(withReact)).toBe(policy(withoutReact));
    expect(policy(withReact)).toBe(pinned.contentSecurityPolicy([declared], NONCE));
  });

  it('keeps the probe first when the frame is mounted with the React text', () => {
    const listeners = [];
    const mounted = { setAttribute() {}, addEventListener() {}, style: {}, remove() {}, contentWindow: {} };
    mountFrame({
      doc: { createElement: () => mounted },
      win: { addEventListener: (_name, listener) => listeners.push(listener), removeEventListener() {} },
      box: { key: '1x1', width: 52, height: 52 },
      code: 'draw();',
      react,
      info: {},
      types,
      onSent: () => {},
    });
    const page = mounted.srcdoc;
    expect(page.indexOf(frameProbe.slice(0, 20))).toBeLessThan(page.indexOf('fnxFrameLoader.start'));
    expect(page.indexOf('fnxFrameLoader.start')).toBeLessThan(page.indexOf('globalThis.React'));
    expect(page.indexOf('globalThis.React')).toBeLessThan(page.indexOf('draw();'));
  });
});
