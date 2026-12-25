// fnx-widget.js: the optional helper for widgets. Copy it into your widget; do not load it from an address (the frame blocks undeclared addresses).
((root) => {
  const TYPES = {
    ready: 'fnx:ready',
    settings: 'fnx:settings',
    size: 'fnx:size',
    language: 'fnx:language',
    theme: 'fnx:theme',
    save: 'fnx:save',
  };

  const INCOMING = {
    'fnx:settings': { name: 'settings', pick: (m) => m.settings },
    'fnx:size': { name: 'size', pick: (m) => ({ size: m.size, w: m.w, h: m.h }) },
    'fnx:language': { name: 'language', pick: (m) => ({ code: m.code, direction: m.direction }) },
    'fnx:theme': { name: 'theme', pick: (m) => ({ mode: m.mode, variables: m.variables }) },
  };

  const create = (win) => {
    const handlers = {};
    const latest = {};

    win.addEventListener('message', (event) => {
      // Only the frame's own page may speak to the widget.
      if (event.source !== win.parent) return;
      const message = event.data;
      if (!message || typeof message !== 'object') return;
      const incoming = INCOMING[message.type];
      if (!incoming) return;
      latest[incoming.name] = incoming.pick(message);
      if (handlers[incoming.name]) handlers[incoming.name](latest[incoming.name]);
    });

    return {
      types: TYPES,
      latest,
      // Registers the functions to call as values arrive, then tells the frame the widget can hear.
      // Pass any of: settings, size, language, theme. A value that already arrived is delivered at once.
      start: (functions) => {
        for (const name of Object.keys(functions || {})) {
          handlers[name] = functions[name];
          if (name in latest) functions[name](latest[name]);
        }
        win.parent.postMessage({ type: TYPES.ready }, '*');
      },
      // Sends the whole new settings object (at most 64 KB).
      save: (settings) => {
        win.parent.postMessage({ type: TYPES.save, settings }, '*');
      },
    };
  };

  root.createFnxWidget = create;
  if (typeof root.addEventListener === 'function') root.fnxWidget = create(root);
})(typeof globalThis !== 'undefined' ? globalThis : this);
