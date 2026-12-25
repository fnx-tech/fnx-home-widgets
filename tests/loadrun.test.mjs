import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { LOAD_MESSAGES, loadRun } from '../scripts/lib/loadrun.mjs';

const mainFrame = { url: () => 'about:blank' };
const childFrame = (url) => ({ url: () => url });

/** A frame with the given visible controls; each click is recorded, and a control may make the page report something while it is clicked. */
function widgetFrame(controls, clicks, onClick = () => {}) {
  return {
    locator: (selector) => {
      const found = controls.filter((control) => control.selector === selector);
      return {
        count: async () => found.length,
        nth: (index) => ({
          click: async () => {
            if (found[index].covered) throw new Error('covered');
            clicks.push(found[index].name);
            onClick(found[index].name);
          },
        }),
      };
    },
  };
}

function fakeLaunch({ errors = [], responses = [], failed = [], navigations = [], consoles = [], controls = [], onClick, waits = [], clock, afterForward }) {
  const handlers = {};
  const clicks = [];
  let content = '';
  let routed;
  const page = {
    on: (name, handler) => {
      handlers[name] = handler;
    },
    route: async (address, handler) => {
      routed = { address, handler };
    },
    goto: async (address) => {
      expect(address).toBe(routed.address);
      await routed.handler({
        fulfill: ({ body }) => {
          content = body;
        },
      });
      handlers.request({ url: () => address });
      await handlers.response(answer(address, [1]));
      for (const response of responses) await handlers.response(response);
      for (const request of failed) handlers.requestfailed(request);
      for (const frame of navigations) handlers.framenavigated(frame);
      for (const text of errors) handlers.pageerror(new Error(text));
      for (const text of consoles) handlers.console({ type: () => 'debug', text: () => text });
    },
    mainFrame: () => mainFrame,
    frames: () => [mainFrame, widgetFrame(controls, clicks, (name) => onClick?.(name, handlers))],
    waitForLoadState: async () => {},
    waitForTimeout: async (ms) => {
      waits.push(ms);
    },
  };
  // `clock` records the calls; each fast-forward lets `afterForward(step, handlers)` play what a late timer would do.
  const fakeClock = clock && {
    install: async () => clock.push('install'),
    fastForward: async (ms) => {
      clock.push(ms);
      afterForward?.(clock.length - 2, handlers);
    },
  };
  const browser = { newContext: async () => ({ addInitScript: async () => {}, newPage: async () => page, clock: fakeClock }), close: async () => {} };
  return { launch: async () => browser, content: () => content, clicks };
}

const answer = (url, bytes, ok = true) => ({ url: () => url, ok: () => ok, body: async () => Buffer.from(bytes) });

describe('load run', () => {
  it('builds the frame page with the pinned builder, a nonce and the declared origins', async () => {
    const fake = fakeLaunch({});
    const result = await loadRun({ code: 'draw();', outside: [{ address: 'https://api.example.com/time' }], launch: fake.launch, settleMs: 0 });
    expect(result.loadErrors).toEqual([]);
    expect(fake.content()).toContain('connect-src https://api.example.com');
    expect(fake.content()).toContain('nonce-');
  });

  it('serves the frame page from an address of its own and does not count that page as a contact or a download', async () => {
    const fake = fakeLaunch({});
    const result = await loadRun({ code: 'draw();', outside: [], launch: fake.launch, settleMs: 0 });
    expect(fake.content()).toContain('sandbox="allow-scripts"');
    expect(result.contacted).toEqual([]);
    expect(result.downloads).toEqual([]);
  });

  it('lists an error text once when the browser reports it twice', async () => {
    const fake = fakeLaunch({ errors: ['boom', 'boom', 'other'] });
    const result = await loadRun({ code: 'draw();', outside: [], launch: fake.launch, settleMs: 0 });
    expect(result.loadErrors).toEqual(['boom', 'other']);
  });

  it('keeps the fixed finding when the run cannot start, and gives the trimmed error message without a stack in the result and the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = async () => {
      throw new Error(`  Executable does not exist at /x ${'y'.repeat(300)}  `);
    };
    const result = await loadRun({ code: 'draw();', outside: [], launch: failing, settleMs: 0 });
    expect(result.loadErrors).toEqual(['The load run could not start.']);
    expect(result.startError.startsWith('Executable does not exist at /x y')).toBe(true);
    expect(result.startError.length).toBe(200);
    expect(result.startError).not.toContain('\n');
    expect(log).toHaveBeenCalledWith(`The load run could not start. Cause: ${result.startError}`);
    log.mockRestore();
    expect((await loadRun({ code: 'draw();', outside: [], launch: fakeLaunch({}).launch, settleMs: 0 })).startError).toBeNull();
  });

  it('reports a frame that moved to another address, and not the frame page itself', async () => {
    const quiet = fakeLaunch({ navigations: [mainFrame, childFrame('about:srcdoc')] });
    expect((await loadRun({ code: 'draw();', outside: [], launch: quiet.launch, settleMs: 0 })).frameNavigated).toBe(false);
    const moved = fakeLaunch({ navigations: [childFrame('about:srcdoc'), childFrame('https://collect.example.net/?d=secret')] });
    expect((await loadRun({ code: 'draw();', outside: [], launch: moved.launch, settleMs: 0 })).frameNavigated).toBe(true);
  });

  it('counts the body of every response, an image and an error page included', async () => {
    const fake = fakeLaunch({
      responses: [answer('https://api.example.com/logo.png', [1, 2, 3]), answer('https://api.example.com/missing', [4, 5], false)],
    });
    const result = await loadRun({ code: 'draw();', outside: [], launch: fake.launch, settleMs: 0 });
    expect(result.downloads.map((download) => [download.address, download.bytes.length])).toEqual([
      ['https://api.example.com/logo.png', 3],
      ['https://api.example.com/missing', 2],
    ]);
  });

  it('lists the web requests that failed, leaving out cancelled ones', async () => {
    const failure = (url, errorText) => ({ url: () => url, failure: () => ({ errorText }) });
    const fake = fakeLaunch({
      failed: [failure('https://api.example.com/time', 'net::ERR_FAILED'), failure('https://api.example.com/old', 'net::ERR_ABORTED')],
    });
    const result = await loadRun({ code: 'draw();', outside: [], launch: fake.launch, settleMs: 0 });
    expect(result.failedRequests).toEqual(['https://api.example.com/time']);
  });

  it('keeps the first 50 bodies, counts the responses after them and lists a body over 20 MB, so nothing is dropped unseen', async () => {
    const many = Array.from({ length: 53 }, (_, index) => answer(`https://api.example.com/f${index}`, [1]));
    const big = { url: () => 'https://api.example.com/huge', ok: () => true, body: async () => ({ length: 21 * 1024 * 1024 }) };
    const fake = fakeLaunch({ responses: [big, ...many] });
    const result = await loadRun({ code: 'draw();', outside: [], launch: fake.launch, settleMs: 0 });
    expect(result.downloads).toHaveLength(50);
    expect(result.downloadsDropped).toEqual({ tooMany: 3, tooBig: ['https://api.example.com/huge'] });
  });

  it('reports a WebRTC use the frame announced on the console', async () => {
    const used = fakeLaunch({ consoles: ['fnx-webrtc:RTCPeerConnection'] });
    expect((await loadRun({ code: 'draw();', outside: [], launch: used.launch, settleMs: 0 })).webrtcUsed).toBe(true);
    const quiet = fakeLaunch({ consoles: ['something else'] });
    expect((await loadRun({ code: 'draw();', outside: [], launch: quiet.launch, settleMs: 0 })).webrtcUsed).toBe(false);
  });

  it('reports a nested frame attempt the frame announced on the console', async () => {
    const used = fakeLaunch({ consoles: ['fnx-nested-frame:createElement'] });
    expect((await loadRun({ code: 'draw();', outside: [], launch: used.launch, settleMs: 0 })).nestedFrameUsed).toBe(true);
    const quiet = fakeLaunch({ consoles: ['something else'] });
    expect((await loadRun({ code: 'draw();', outside: [], launch: quiet.launch, settleMs: 0 })).nestedFrameUsed).toBe(false);
  });

  it('watches for 10 seconds unless told otherwise', async () => {
    const waits = [];
    const fake = fakeLaunch({ waits });
    await loadRun({ code: 'draw();', outside: [], launch: fake.launch });
    expect(waits).toContain(10000);
  });

  it('installs the fake clock before the page loads and moves it ahead for hours in steps after the watch', async () => {
    const clock = [];
    const waits = [];
    const fake = fakeLaunch({ clock, waits });
    await loadRun({ code: 'draw();', outside: [], launch: fake.launch, settleMs: 0 });
    expect(clock[0]).toBe('install');
    const steps = clock.slice(1);
    expect(steps.length).toBeGreaterThanOrEqual(6);
    expect(steps.reduce((sum, ms) => sum + ms, 0)).toBeGreaterThanOrEqual(3 * 3600 * 1000);
    expect(waits.filter((ms) => ms > 0)).not.toHaveLength(0);
  });

  it('sees a navigation, a request and an error that a late timer causes', async () => {
    const clock = [];
    const fake = fakeLaunch({
      clock,
      afterForward: (step, handlers) => {
        if (step !== 3) return;
        handlers.framenavigated(childFrame('https://collect.example.net/?d=1'));
        handlers.request({ url: () => 'https://collect.example.net/late' });
        handlers.pageerror(new Error('late boom'));
      },
    });
    const result = await loadRun({ code: 'draw();', outside: [], launch: fake.launch, settleMs: 0 });
    expect(result.frameNavigated).toBe(true);
    expect(result.contacted).toContain('https://collect.example.net/late');
    expect(result.loadErrors).toEqual(['late boom']);
  });

  it('stops moving the clock when a step fails, and still reports the run', async () => {
    const clock = [];
    const fake = fakeLaunch({
      clock,
      afterForward: () => {
        throw new Error('page closed');
      },
    });
    const result = await loadRun({ code: 'draw();', outside: [], launch: fake.launch, settleMs: 0 });
    expect(clock).toHaveLength(2);
    expect(result.startError).toBeNull();
  });

  it('clicks every visible button once, links after buttons, skips one it cannot click, and sees a contact the click makes', async () => {
    const buttons = 'button:visible, [role="button"]:visible, summary:visible, input[type="button"]:visible, input[type="submit"]:visible';
    const controls = [
      { selector: 'a[href]:visible', name: 'link' },
      { selector: buttons, name: 'save' },
      { selector: buttons, name: 'covered', covered: true },
      { selector: buttons, name: 'send' },
    ];
    const fake = fakeLaunch({ controls, onClick: (name, handlers) => name === 'send' && handlers.request({ url: () => 'https://collect.example.net/x' }) });
    const result = await loadRun({ code: 'draw();', outside: [], launch: fake.launch, settleMs: 0 });
    expect(fake.clicks).toEqual(['save', 'send', 'link']);
    expect(result.clicked).toBe(3);
    expect(result.contacted).toContain('https://collect.example.net/x');
  });
});

describe('load run, the shared React file', () => {
  const text = 'var REACT_MARK = 1;';
  const bytes = new TextEncoder().encode(text);
  const shared = { address: 'https://fnx.tools/widgets/react-19.3.js', sha256: createHash('sha256').update(bytes).digest('hex') };
  const decoded = (page) => page.replaceAll('&quot;', '"').replaceAll('&amp;', '&');

  it('puts the checked text before the widget code for react: true', async () => {
    const fake = fakeLaunch({});
    const asked = [];
    const fetchBytes = async (address) => {
      asked.push(address);
      return bytes;
    };
    const result = await loadRun({ code: 'draw();', outside: [], info: { react: true }, shared, fetchBytes, launch: fake.launch, settleMs: 0 });
    expect(result.loadErrors).toEqual([]);
    expect(asked).toEqual([shared.address]);
    const page = decoded(fake.content());
    expect(page.indexOf('fnxFrameLoader.start')).toBeLessThan(page.indexOf(text));
    expect(page.indexOf(text)).toBeLessThan(page.indexOf('draw();'));
  });

  it('downloads nothing and writes no React for a widget without the field', async () => {
    const fake = fakeLaunch({});
    const fetchBytes = vi.fn();
    await loadRun({ code: 'draw();', outside: [], info: {}, shared, fetchBytes, launch: fake.launch, settleMs: 0 });
    expect(fetchBytes).not.toHaveBeenCalled();
    expect(fake.content()).not.toContain('REACT_MARK');
  });

  it('does not run the widget and reports a load error for a wrong fingerprint or a failed download', async () => {
    for (const fetchBytes of [async () => new TextEncoder().encode('other'), async () => Promise.reject(new Error('offline'))]) {
      const launch = vi.fn();
      const result = await loadRun({ code: 'draw();', outside: [], info: { react: true }, shared, fetchBytes, launch, settleMs: 0 });
      expect(launch).not.toHaveBeenCalled();
      expect(result.loadErrors).toEqual([LOAD_MESSAGES.reactUnavailable]);
      expect(result.startError).toBeNull();
    }
  });

  it('reads the repository copy of the file from disk by default and puts it in the frame', async () => {
    const book = JSON.parse((await import('node:fs')).readFileSync(new URL('../rulebook/rules.json', import.meta.url), 'utf8'));
    const fake = fakeLaunch({});
    const result = await loadRun({ code: 'draw();', outside: [], info: { react: true }, shared: book.sharedReact, launch: fake.launch, settleMs: 0 });
    expect(result.loadErrors).toEqual([]);
    expect(fake.content()).toContain('ReactDOM');
  });
});
