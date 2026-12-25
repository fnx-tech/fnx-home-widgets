// The homepage's frame script (app/src/platform/widgets/frame-loader.js) as text, byte for byte; a test fails when they differ.
export const frameLoader = `// The sealed frame's own script, inlined by frameDocument.ts before the widget's code. A classic script: the page runs it with
// \`fnxFrameLoader.start(window)\`, the tests load it on their own. It keeps no state and touches only the window it is given.
(() => {
  const HOST_TYPES = ['fnx:settings', 'fnx:size', 'fnx:language', 'fnx:theme'];
  const VARIABLE = /^--fnx-[a-z-]+$/;

  const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

  /**
   * \`win\` is the frame's window, \`parent\` the homepage's window and \`root\` the element the widget draws into.
   * A message counts only when \`event.source\` is \`parent\`: from a sealed frame the origin is the text "null" for every frame.
   * Anything else, the frame's own window included, is stopped before the widget's listeners see it. The widget sends \`fnx:ready\`
   * and \`fnx:save\` to the parent itself; the page checks them and holds the 64 KB limit.
   */
  function createLoader({ win, parent, root }) {
    const hear = (event) => {
      if (event.source === null || event.source === undefined || event.source !== parent) {
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
        return;
      }
      const data = event.data;
      if (!isRecord(data) || !HOST_TYPES.includes(data.type)) {
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
        return;
      }
      if (data.type === 'fnx:theme' && isRecord(data.variables)) {
        for (const [name, value] of Object.entries(data.variables)) {
          if (VARIABLE.test(name) && typeof value === 'string') root.style.setProperty(name, value);
        }
      }
    };

    return {
      hear,
      listen: () => win.addEventListener('message', hear, true),
    };
  }

  const WEBRTC_NAMES = ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection', 'RTCDataChannel'];
  const WEBRTC_MARK = 'fnx-webrtc:';

  const FRAME_MARK = 'fnx-nested-frame:';
  const FRAME_ELEMENTS = ['HTMLIFrameElement', 'HTMLFrameElement', 'HTMLObjectElement', 'HTMLEmbedElement'];
  const FRAME_TAG = /^(?:iframe|frame|frameset|object|embed)$/i;
  // A tag name ends at white space, "/", ">" or the end of the text, so \`<frame-card>\` is a custom element and \`<iframe/onload=x>\` is a frame.
  const FRAME_MARKUP = /<(?:[\\w.-]+:)?(?:iframe|frame|frameset|object|embed)(?=[\\s/>]|$)/i;

  /**
   * The browser rule does not cover WebRTC, which can send data to any address. Each constructor is replaced by one that throws,
   * and a use is reported on the console for the store's load run. A nested frame would hand the real constructors back: an
   * empty or \`srcdoc\` frame is not fetched, so the rule's \`default-src 'none'\` does not stop it and it shares this frame's origin.
   * \`blockNestedFrames\` closes that.
   */
  function blockWebRtc(win) {
    const report = typeof win.console?.debug === 'function' ? win.console.debug.bind(win.console) : () => {};
    for (const name of WEBRTC_NAMES) {
      // biome-ignore lint/complexity/useArrowFunction: it must be a constructor; an arrow function would throw before the use is reported
      const blocked = function () {
        report(WEBRTC_MARK + name);
        throw new win.Error('WebRTC is not available in a widget.');
      };
      try {
        Object.defineProperty(win, name, { value: blocked, writable: false, configurable: false, enumerable: false });
      } catch {
        // A name this browser does not define can still be taken; one it refuses to redefine leaves the others blocked.
      }
    }
    blockNestedFrames(win, report);
  }

  /**
   * A nested window exists only once a frame, object or embed element is made, so every way to make one is refused: the element
   * factories, each setter and method that parses markup, \`execCommand('insertHTML')\`, an XSLT result, and the creation of a
   * document with such a root. What is replaced is non-configurable and non-writable on the prototypes, so the widget's code
   * cannot put the originals back.
   * Each guarded argument is turned into text once, that text is checked, and that same text is passed on: checking \`String(x)\` and
   * then handing \`x\` over lets an object answer "div" to the check and "iframe" to the browser.
   * Two more locks sit behind the refusals. The elements' \`contentWindow\` and \`contentDocument\` answer null, and a
   * MutationObserver, started before the widget's code on the document and on every shadow root made by \`attachShadow\`, removes
   * a frame element that still appears and reports it. In Chromium a nested window is sealed off from the widget, so these
   * two keep the element from existing at all; they are not what protects the widget's data.
   */
  function blockNestedFrames(win, report) {
    const refuse = (way) => {
      report(FRAME_MARK + way);
      throw new win.Error('A widget cannot make a nested frame.');
    };
    const lock = (target, name, descriptor) => {
      try {
        Object.defineProperty(target, name, { configurable: false, enumerable: false, ...descriptor });
      } catch {
        // A name this browser does not define is skipped.
      }
    };
    // null stays null: the setters and \`createDocument\` read it as an empty text, not as the word "null".
    const once = (value) => (value === null ? null : String(value));
    const markup = (text) => typeof text === 'string' && FRAME_MARKUP.test(text);
    const tag = (text) => typeof text === 'string' && FRAME_TAG.test(text.split(':').pop() ?? '');
    const guardMethod = (target, name, positions, refused) => {
      const original = target?.[name];
      if (typeof original !== 'function') return;
      const guarded = function (...args) {
        const texts = args.map((arg, index) => (positions === 'all' || positions.includes(index) ? once(arg) : arg));
        if (refused(texts)) refuse(name);
        return original.apply(this, texts);
      };
      lock(target, name, { writable: false, value: guarded });
    };
    const guardSetter = (target, name) => {
      const original = target ? Object.getOwnPropertyDescriptor(target, name) : undefined;
      if (typeof original?.set !== 'function') return;
      const guarded = function (value) {
        const text = once(value);
        if (markup(text)) refuse(name);
        original.set.call(this, text);
      };
      lock(target, name, { get: original.get, set: guarded });
    };
    const holdsFrame = (node) => {
      const all = [...(node?.querySelectorAll?.('*') ?? [])];
      if (node?.documentElement) all.push(node.documentElement);
      if (node?.localName) all.push(node);
      return all.some((element) => FRAME_TAG.test(element.localName ?? ''));
    };
    const guardResult = (target, name) => {
      const original = target?.[name];
      if (typeof original !== 'function') return;
      const guarded = function (...args) {
        const result = original.apply(this, args);
        if (holdsFrame(result)) refuse(name);
        return result;
      };
      lock(target, name, { writable: false, value: guarded });
    };

    guardMethod(win.Document?.prototype, 'createElement', [0], (args) => tag(args[0]));
    guardMethod(win.Document?.prototype, 'createElementNS', [1], (args) => tag(args[1]));
    guardMethod(win.DOMImplementation?.prototype, 'createDocument', [1], (args) => tag(args[1]));
    guardMethod(win.Document?.prototype, 'write', 'all', (args) => args.some(markup));
    guardMethod(win.Document?.prototype, 'writeln', 'all', (args) => args.some(markup));
    guardMethod(win.Document, 'parseHTMLUnsafe', [0], (args) => markup(args[0]));
    guardMethod(win.DOMParser?.prototype, 'parseFromString', [0], (args) => markup(args[0]));
    guardMethod(win.Range?.prototype, 'createContextualFragment', [0], (args) => markup(args[0]));
    guardMethod(win.Element?.prototype, 'insertAdjacentHTML', [1], (args) => markup(args[1]));
    guardMethod(win.Element?.prototype, 'setHTMLUnsafe', [0], (args) => markup(args[0]));
    guardMethod(win.ShadowRoot?.prototype, 'setHTMLUnsafe', [0], (args) => markup(args[0]));
    guardMethod(win.Document?.prototype, 'execCommand', [0, 2], (args) => /^inserthtml$/i.test(args[0] ?? '') && markup(args[2]));
    for (const name of ['innerHTML', 'outerHTML']) guardSetter(win.Element?.prototype, name);
    guardSetter(win.ShadowRoot?.prototype, 'innerHTML');
    guardResult(win.XSLTProcessor?.prototype, 'transformToFragment');
    guardResult(win.XSLTProcessor?.prototype, 'transformToDocument');

    for (const name of FRAME_ELEMENTS) {
      const prototype = win[name]?.prototype;
      for (const property of ['contentWindow', 'contentDocument']) lock(prototype, property, { get: () => null, set: undefined });
      if (typeof prototype?.getSVGDocument === 'function') lock(prototype, 'getSVGDocument', { writable: false, value: () => null });
    }

    removeAppearingFrames(win, report);
  }

  /** \`document\` and each shadow root made through \`attachShadow\` are watched; a frame element added by any other way is removed. */
  function removeAppearingFrames(win, report) {
    const Observer = win.MutationObserver;
    const remove = win.Element?.prototype?.remove;
    if (typeof Observer !== 'function' || typeof remove !== 'function') return;
    const takeOut = (node) => {
      if (node?.nodeType !== 1) return;
      const found = [node, ...node.querySelectorAll('*')].filter((element) => FRAME_TAG.test(element.localName ?? ''));
      for (const element of found) {
        remove.call(element);
        report(\`\${FRAME_MARK}observer\`);
      }
    };
    const observer = new Observer((records) => {
      for (const record of records) for (const node of record.addedNodes) takeOut(node);
    });
    const watch = (target) => observer.observe(target, { childList: true, subtree: true });
    watch(win.document);
    const attach = win.Element?.prototype?.attachShadow;
    if (typeof attach !== 'function') return;
    const guarded = function (...args) {
      const shadow = attach.apply(this, args);
      watch(shadow);
      return shadow;
    };
    try {
      Object.defineProperty(win.Element.prototype, 'attachShadow', {
        configurable: false,
        enumerable: false,
        writable: false,
        value: guarded,
      });
    } catch {
      // A browser that refuses the redefinition keeps the document watched only.
    }
  }

  /**
   * A frame made from \`srcdoc\` takes the homepage's address as its own, so a link such as \`#x\` would load the homepage inside the frame.
   * A click on a link whose \`href\` attribute starts with \`#\` is stopped and its target (an id, or a link's \`name\`) scrolled into view;
   * links to any other address are left alone and still count as leaving the frame.
   */
  function keepHashLinksInFrame(win) {
    win.document.addEventListener(
      'click',
      (event) => {
        const link = event.target?.closest?.('a');
        const href = link?.getAttribute('href');
        if (typeof href !== 'string' || !href.startsWith('#')) return;
        event.preventDefault();
        let name = href.slice(1);
        try {
          name = decodeURIComponent(name);
        } catch {
          // A malformed escape is looked up as written.
        }
        const target =
          win.document.getElementById(name) ?? [...win.document.querySelectorAll('a[name]')].find((a) => a.getAttribute('name') === name);
        if (target) target.scrollIntoView();
      },
      true,
    );
  }

  function start(win) {
    blockWebRtc(win);
    keepHashLinksInFrame(win);
    const root = win.document.getElementById('root');
    createLoader({ win, parent: win.parent, root }).listen();
  }

  globalThis.fnxFrameLoader = { createLoader, start, blockWebRtc, keepHashLinksInFrame, HOST_TYPES, WEBRTC_MARK, FRAME_MARK };
})();
`;
