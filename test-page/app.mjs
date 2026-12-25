import { runChecks } from '../checker/checker.mjs';
import { measureLoad, mountFrame } from './frame.mjs';
import { describeBoxes, directionFor, filesFromLink, inputFromFiles, linkFromSearch, loadSharedReact, messagesFor, renderFindings, say } from './logic.mjs';
import { WORDS } from './words.mjs';

const $ = (selector) => document.querySelector(selector);
const readJson = async (name) => (await fetch(new URL(`../rulebook/${name}`, import.meta.url))).json();

const state = {
  language: 'en',
  mode: 'light',
  files: null,
  frames: [],
  settings: new Map(),
  sent: [],
  status: null,
  notice: null,
  react: null,
  reactFailed: false,
};
let book = null;
// The shared React file is read from this site, so the page contacts no other address.
const REACT_URL = new URL('../helper/react-19.3.js', import.meta.url).href;

const fetchBytes = async (address) => {
  const response = await fetch(address);
  if (!response.ok) throw Object.assign(new Error('status'), { status: response.status });
  return new Uint8Array(await response.arrayBuffer());
};

const readDropped = async (list) => Promise.all([...list].map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));

const types = () => Object.fromEntries(book.messages.messages.map((message) => [message.name, message.type]));

function applyPageWords() {
  document.documentElement.lang = state.language;
  document.documentElement.dir = directionFor(state.language);
  document.title = WORDS[state.language].title;
  for (const element of document.querySelectorAll('[data-word]')) element.textContent = WORDS[state.language][element.dataset.word];
  for (const [name, value] of Object.entries(book.messages.sampleValues[state.mode])) document.documentElement.style.setProperty(name, value);
  document.documentElement.style.colorScheme = state.mode;
  for (const button of document.querySelectorAll('[data-language]')) button.setAttribute('aria-pressed', String(button.dataset.language === state.language));
  for (const button of document.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  $('#rulebook-link').href = `../rulebook/pages/${state.language}.html`;
  $('#status').textContent = state.status ? state.status(state.language) : '';
  $('#notice').textContent = state.notice ? say(state.language, state.notice) : '';
}

async function renderFindingsNow() {
  if (!state.files) {
    $('#findings').textContent = '';
    return;
  }
  const input = inputFromFiles(state.files, { ...measureLoad(), messagesSent: state.sent });
  const result = await runChecks(input, { ...book, where: 'test-page' });
  $('#findings').innerHTML = renderFindings(result, state.language);
}

const sendAll = (frame) =>
  frame.send(
    messagesFor({ messages: book.messages, settings: state.settings.get(frame.box.key) ?? {}, size: frame.box, language: state.language, mode: state.mode }),
  );

function mountBoxes() {
  for (const frame of state.frames) frame.dispose();
  state.frames = [];
  $('#boxes').textContent = '';
  const input = inputFromFiles(state.files);
  const boxes = describeBoxes(input.info);
  if (!input.entry) state.status = (language) => say(language, 'noEntry');
  else if (boxes.length === 0) state.status = (language) => say(language, 'noSizes');
  else if (state.reactFailed) state.status = (language) => say(language, 'reactFailed');
  const code = input.entry ? new TextDecoder().decode(input.entry.bytes) : null;
  for (const box of boxes) {
    if (code === null || state.reactFailed) break;
    const figure = document.createElement('figure');
    const caption = document.createElement('figcaption');
    figure.append(caption);
    const handle = mountFrame({
      doc: document,
      win: window,
      box,
      code,
      react: state.react,
      info: input.info,
      types: types(),
      onSent: (type) => {
        if (!state.sent.includes(type)) state.sent.push(type);
        renderFindingsNow();
      },
      onReady: () => sendAll(frame),
      onReport: renderFindingsNow,
      onSave: (settings) => {
        state.settings.set(box.key, settings);
        state.notice = 'savedNotice';
        applyPageWords();
      },
      onSaveTooBig: () => {
        state.notice = 'saveTooBig';
        applyPageWords();
      },
    });
    const frame = { box, send: handle.send, dispose: handle.dispose, caption };
    figure.append(handle.element);
    const wrapper = document.createElement('div');
    wrapper.className = 'box';
    wrapper.append(figure);
    $('#boxes').append(wrapper);
    state.frames.push(frame);
  }
  captions();
}

function captions() {
  for (const frame of state.frames)
    frame.caption.textContent = say(state.language, 'boxLabel', { key: frame.box.key, width: frame.box.width, height: frame.box.height });
}

async function open(files) {
  state.files = files;
  state.sent = [];
  state.settings = new Map();
  state.notice = null;
  state.status = null;
  const info = inputFromFiles(files).info;
  const name = info?.name;
  const shared = await loadSharedReact(info, { ...book.rules.sharedReact, address: REACT_URL }, fetchBytes);
  state.react = shared.text ?? null;
  state.reactFailed = shared.failed === true;
  mountBoxes();
  if (!state.status) state.status = (language) => say(language, 'loaded', { name: name?.[language] ?? say(language, 'unnamed') });
  applyPageWords();
  await renderFindingsNow();
}

async function openLink(link) {
  state.status = (language) => say(language, 'loading');
  applyPageWords();
  const result = await filesFromLink(link, fetchBytes, state.language);
  if (result.error) {
    state.status = () => result.error;
    applyPageWords();
    return;
  }
  await open(result.files);
}

function refreshLook() {
  applyPageWords();
  captions();
  for (const frame of state.frames) sendAll(frame);
  renderFindingsNow();
}

async function start() {
  const [rules, schema, messages] = await Promise.all([readJson('rules.json'), readJson('widget.schema.json'), readJson('messages.json')]);
  book = { rules, schema, messages };
  for (const button of document.querySelectorAll('[data-language]')) {
    button.addEventListener('click', () => {
      state.language = button.dataset.language;
      refreshLook();
    });
  }
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.addEventListener('click', () => {
      state.mode = button.dataset.mode;
      refreshLook();
    });
  }
  $('#files').addEventListener('change', async (event) => open(await readDropped(event.target.files)));
  const drop = $('#drop');
  drop.addEventListener('dragover', (event) => {
    event.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (event) => {
    event.preventDefault();
    drop.classList.remove('over');
    await open(await readDropped(event.dataTransfer.files));
  });
  $('#link-form').addEventListener('submit', (event) => {
    event.preventDefault();
    openLink($('#link-input').value.trim());
  });
  state.status = (language) => say(language, 'nothingYet');
  applyPageWords();
  const linked = linkFromSearch(location.search);
  if (linked) {
    $('#link-input').value = linked;
    await openLink(linked);
  }
}

start();
