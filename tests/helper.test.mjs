import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');
const source = readFileSync(join(root, 'helper', 'fnx-widget.js'), 'utf8');
const list = JSON.parse(readFileSync(join(root, 'rulebook', 'messages.json'), 'utf8'));

function fakeWindow() {
  const parent = { sent: [], postMessage: (message, target) => parent.sent.push({ message, target }) };
  const win = { parent, listeners: [], addEventListener: (_type, listener) => win.listeners.push(listener) };
  win.deliver = (data, source = parent) => {
    for (const listener of win.listeners) listener({ data, source });
  };
  return win;
}

function load(win) {
  const sandbox = {};
  runInNewContext(source, sandbox);
  return sandbox.createFnxWidget(win);
}

describe('helper', () => {
  it('uses the message types of messages.json', () => {
    const helper = load(fakeWindow());
    for (const message of list.messages) expect(helper.types[message.name], message.name).toBe(message.type);
  });

  it('calls the author function for each of the four incoming messages with the listed fields', () => {
    const win = fakeWindow();
    const helper = load(win);
    const got = {};
    helper.start({ settings: (v) => (got.settings = v), size: (v) => (got.size = v), language: (v) => (got.language = v), theme: (v) => (got.theme = v) });
    win.deliver({ type: 'fnx:settings', settings: { unit: 'c' } });
    win.deliver({ type: 'fnx:size', size: '2x1', w: 2, h: 1 });
    win.deliver({ type: 'fnx:language', code: 'ar', direction: 'rtl' });
    win.deliver({ type: 'fnx:theme', mode: 'dark', variables: { '--fnx-radius': '8px' } });
    expect(got).toEqual({
      settings: { unit: 'c' },
      size: { size: '2x1', w: 2, h: 1 },
      language: { code: 'ar', direction: 'rtl' },
      theme: { mode: 'dark', variables: { '--fnx-radius': '8px' } },
    });
  });

  it('tells the frame it is ready when it starts', () => {
    const win = fakeWindow();
    load(win).start({});
    expect(win.parent.sent[0].message).toEqual({ type: 'fnx:ready' });
  });

  it('sends the save message with the whole settings object, even before settings arrived', () => {
    const win = fakeWindow();
    const helper = load(win);
    helper.save({ a: 1, b: { c: 2 } });
    expect(win.parent.sent[0].message).toEqual({ type: 'fnx:save', settings: { a: 1, b: { c: 2 } } });
  });

  it('ignores an unknown message, a non-object, and a sender that is not the frame', () => {
    const win = fakeWindow();
    const helper = load(win);
    let calls = 0;
    helper.start({ settings: () => calls++ });
    win.deliver({ type: 'fnx:unknown', settings: {} });
    win.deliver({ type: 'fnx:save', settings: {} });
    win.deliver('fnx:settings');
    win.deliver(null);
    win.deliver({ type: 'fnx:settings', settings: {} }, { other: true });
    expect(calls).toBe(0);
  });

  it('delivers a value that arrived before its function was registered', () => {
    const win = fakeWindow();
    const helper = load(win);
    win.deliver({ type: 'fnx:size', size: '1x1', w: 1, h: 1 });
    let got;
    helper.start({ size: (v) => (got = v) });
    expect(got).toEqual({ size: '1x1', w: 1, h: 1 });
  });
});
