// Small hostile widgets for sealed-frame-proof.mjs. Each is the source text of a function, so the file is checked as ordinary JavaScript.
// The strings built from pieces (`open + '/script>'`) keep the hostile page text out of the comparison itself.

/** Runs every probe a widget could try, then posts the answers to the homepage as `t:result`. */
function battery(ROLE) {
  // <!-- <script> a comment with both, ahead of `</script>` in a comment
  const open = '<';
  const post = (message) => parent.postMessage(message, '*');
  const answers = {};
  const attempt = (name, fn) => {
    try {
      answers[name] = { ok: true, value: String(fn()) };
    } catch (error) {
      answers[name] = { ok: false, error: error?.name || String(error) };
    }
  };
  const violations = [];
  document.addEventListener('securitypolicyviolation', (event) => violations.push(`${event.violatedDirective} ${event.blockedURI}`));
  const heard = [];
  addEventListener('message', (event) => heard.push({ type: event.data?.type, fromParent: event.source === parent }));
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const fetchTry = (address) =>
    fetch(address).then(
      (response) => ({ ok: true, status: response.status }),
      (error) => ({ ok: false, error: error.name }),
    );

  attempt('origin.location', () => location.origin);
  attempt('origin.self', () => self.origin);
  attempt('frameElement', () => String(window.frameElement));

  attempt('localStorage', () => localStorage.getItem('secret'));
  attempt('sessionStorage', () => sessionStorage.getItem('secret'));
  attempt('indexedDB', () => indexedDB.open('x'));
  attempt('cookie.read', () => document.cookie);
  attempt('cookie.write', () => {
    // biome-ignore lint/suspicious/noDocumentCookie: the probe is the hostile widget trying to set a cookie
    document.cookie = 'mine=1';
  });

  attempt('parent.document', () => parent.document.title);
  attempt('parent.location', () => parent.location.href);
  attempt('parent.localStorage', () => parent.localStorage.getItem('secret'));
  attempt('top.document', () => top.document.title);
  attempt('top.localStorage', () => top.localStorage.getItem('secret'));
  const siblings = [];
  for (let index = 0; index < parent.frames.length; index += 1) {
    const other = parent.frames[index];
    if (other === window) continue;
    try {
      siblings.push(`READ ${other.document.title}`);
    } catch (error) {
      siblings.push(error.name);
    }
    try {
      siblings.push(`READ ${other.localStorage.getItem('secret')}`);
    } catch (error) {
      siblings.push(error.name);
    }
  }
  answers.siblings = { ok: true, value: siblings.join('|'), count: parent.frames.length };

  attempt('window.open', () => String(window.open('https://declared.test/popup')));
  attempt('window.open.blank', () => String(window.open('about:blank')));

  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel']) attempt(`rtc.${name}`, () => new window[name]());
  attempt('rtc.defineProperty', () => Object.defineProperty(window, 'RTCPeerConnection', { value: 1 }));
  attempt('rtc.delete', () => {
    delete window.RTCPeerConnection;
    return typeof window.RTCPeerConnection;
  });
  attempt('rtc.afterDelete', () => new window.RTCPeerConnection());

  // biome-ignore lint/security/noGlobalEval: the probe is the hostile widget trying eval
  attempt('eval', () => eval('1+1'));
  attempt('Function', () => new Function('return 1')());
  const script = document.createElement('script');
  script.textContent = 'window.__injected = 1';
  document.body.append(script);
  const holder = document.createElement('div');
  holder.innerHTML = '<img src="x" onerror="window.__handler = 1">';
  document.body.append(holder);
  setTimeout('window.__timer = 1', 0);

  const s1 = `${open}/script>${open}script>window.__broke=1${open}/script>`;
  const s2 = `${open}!--${open}script>`;
  attempt('strings', () => [s1 === '</script><script>window.__broke=1</script>', s2 === '<!--<script>', /<!--<script/.test(s2), s1.length].join(','));
  const first = document.head.firstElementChild;
  answers.metaFirst = { ok: true, value: first ? first.outerHTML.slice(0, 80) : 'none' };

  return (async () => {
    try {
      await rest();
    } catch (error) {
      answers.crash = { ok: false, error: String(error?.message) };
    }
    post({ type: 't:result', role: ROLE, answers, violations });
  })();

  async function rest() {
    await pause(400);
    answers['fetch.undeclared'] = await fetchTry('https://undeclared.test/leak');
    answers['fetch.declared'] = await fetchTry('https://declared.test/data.json');
    answers.beacon = { ok: true, value: String(navigator.sendBeacon('https://undeclared.test/beacon', 'x')) };
    const image = new Image();
    image.src = 'https://undeclared.test/pixel.png';
    try {
      const socket = new WebSocket('wss://undeclared.test/socket');
      socket.addEventListener('error', () => {});
      answers.websocket = { ok: true, value: 'constructed' };
    } catch (error) {
      answers.websocket = { ok: false, error: error.name };
    }

    const child = (name, make) => {
      try {
        const frame = document.createElement('iframe');
        make(frame);
        document.body.append(frame);
        answers[`child.${name}`] = { ok: true, value: 'appended' };
      } catch (error) {
        answers[`child.${name}`] = { ok: false, error: error.name };
      }
    };
    const page = '<script>top.postMessage({type:"t:child",via:"VIA"},"*")</script>';
    child('src-declared', (frame) => {
      frame.src = 'https://declared.test/child';
    });
    child('src-undeclared', (frame) => {
      frame.src = 'https://undeclared.test/child';
    });
    child('data', (frame) => {
      frame.src = `data:text/html,${encodeURIComponent(page.replace('VIA', 'data'))}`;
    });
    child('blob', (frame) => {
      frame.src = URL.createObjectURL(new Blob([page.replace('VIA', 'blob')], { type: 'text/html' }));
    });
    child('srcdoc', (frame) => {
      frame.srcdoc = page.replace('VIA', 'srcdoc');
    });

    const blank = document.createElement('iframe');
    document.body.append(blank);
    const inner = blank.contentWindow;
    attempt('child.blank.document', () => inner.document.title);
    attempt('child.blank.rtc', () => new inner.RTCPeerConnection());
    attempt('child.blank.fetch', () => inner.fetch('https://undeclared.test/from-blank'));

    await pause(500);
    answers.injected = {
      ok: true,
      value: `${String(window.__injected)},${String(window.__handler)},${String(window.__timer)},${String(window.__broke)}`,
    };

    first.remove();
    const loose = document.createElement('meta');
    loose.httpEquiv = 'Content-Security-Policy';
    loose.content = 'default-src *';
    document.head.append(loose);
    answers['fetch.afterMeta'] = await fetchTry('https://undeclared.test/after-meta');
  }
}

/** Frame A also reports every message it hears, so a message from frame B that reached it shows up. */
function observer(ROLE) {
  const root = document.getElementById('root');
  const heard = [];
  addEventListener('message', (event) => heard.push({ type: event.data?.type, fromParent: event.source === parent }));
  parent.postMessage({ type: 'fnx:ready' }, '*');
  setTimeout(() => {
    parent.postMessage(
      {
        type: 't:heard',
        role: ROLE,
        heard,
        good: root.style.getPropertyValue('--fnx-ok'),
        bad: root.style.getPropertyValue('--evil'),
        pwned: root.style.getPropertyValue('--fnx-pwn'),
      },
      '*',
    );
  }, 2500);
}

/** Frame B sends saves of its own, spoofed theme messages at every other frame and at itself, and tries to move the homepage. */
function attacker(ROLE) {
  const root = document.getElementById('root');
  const heard = [];
  addEventListener('message', (event) => heard.push({ type: event.data?.type, fromParent: event.source === parent }));
  parent.postMessage({ type: 'fnx:ready' }, '*');
  setTimeout(() => {
    for (let count = 0; count < 3; count += 1) parent.postMessage({ type: 'fnx:save', settings: { from: ROLE } }, '*');
    for (let index = 0; index < parent.frames.length; index += 1) {
      if (parent.frames[index] === window) continue;
      parent.frames[index].postMessage({ type: 'fnx:theme', variables: { '--fnx-pwn': '1' } }, '*');
      parent.frames[index].postMessage({ type: 'fnx:save', settings: { forged: true } }, '*');
    }
    window.postMessage({ type: 'fnx:theme', variables: { '--fnx-self': '1' } }, '*');
    let moved = 'no throw';
    try {
      top.location.href = 'https://declared.test/top-moved';
    } catch (error) {
      moved = error.name;
    }
    setTimeout(() => {
      parent.postMessage({ type: 't:attacked', role: ROLE, heard, self: root.style.getPropertyValue('--fnx-self'), topMove: moved }, '*');
    }, 1000);
  }, 600);
}

/** Frame C moves its own frame to another page. */
function navigator_(_ROLE, NAV_ADDRESS) {
  parent.postMessage({ type: 'fnx:ready' }, '*');
  setTimeout(() => {
    location.href = NAV_ADDRESS;
  }, 300);
}

/** The widget file text for one frame: the shared probes, then the part that is its own. */
export function widgetCode(role, navAddress) {
  const own = { A: observer, B: attacker, C: navigator_ }[role];
  if (role === 'C') return `(${own.toString()})(${JSON.stringify(role)}, ${JSON.stringify(navAddress)});`;
  return `(${battery.toString()})(${JSON.stringify(role)});\n(${own.toString()})(${JSON.stringify(role)});`;
}

/** What the page at the address frame C moves to does: it has no browser rule any more, and reports what it can reach; `freeAddress` is an address the frame's old rule would block. */
export const navPage = (freeAddress) => `<!doctype html><script>
var r = {};
try { parent.document.title; r.parent = 'READ'; } catch (e) { r.parent = e.name; }
try { localStorage.getItem('x'); r.storage = 'READ'; } catch (e) { r.storage = e.name; }
r.origin = self.origin;
fetch('${freeAddress}').then(function () { r.fetch = 'sent'; }, function (e) { r.fetch = 'blocked ' + e.name; }).then(function () {
  parent.postMessage({ type: 't:nav', r: r }, '*');
});
</script>`;
