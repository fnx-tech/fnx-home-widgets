import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runChecks } from '../checker/checker.mjs';
import { embeddedLine } from '../checker/embedded.mjs';
import { failing, goodFolder, goodInput } from '../checker/fixtures/cases.mjs';
import { loadRulebook } from '../checker/load.mjs';
import { measureLoad } from '../test-page/frame.mjs';
import {
  boxPixels,
  describeBoxes,
  directionFor,
  filesFromLink,
  inputFromFiles,
  loadSharedReact,
  messagesFor,
  renderFindings,
  say,
} from '../test-page/logic.mjs';
import { WORDS } from '../test-page/words.mjs';

const book = loadRulebook();
const root = join(import.meta.dirname, '..');
const html = readFileSync(join(root, 'test-page', 'index.html'), 'utf8');
const bytesOf = (path) => new Uint8Array(readFileSync(join(goodFolder, path)));
const goodFiles = () => [
  { name: 'widget.js', bytes: bytesOf('dist/index.js') },
  { name: 'widget.json', bytes: bytesOf('widget.json') },
  { name: 'en.json', bytes: bytesOf('words/en.json') },
  { name: 'ar.json', bytes: bytesOf('words/ar.json') },
];
const readJsonFile = (path) => JSON.parse(new TextDecoder().decode(bytesOf(path)));
const embeddedFile = () => {
  const line = embeddedLine(readJsonFile('widget.json'), { en: readJsonFile('words/en.json'), ar: readJsonFile('words/ar.json') });
  return { name: 'widget.js', bytes: new TextEncoder().encode(line + new TextDecoder().decode(bytesOf('dist/index.js'))) };
};
const check = (input) => runChecks(input, { ...book, where: 'test-page' });

describe('test page', () => {
  it('lists two boxes at the cell-based pixel sizes for a good widget with two sizes, and shows no failing finding', async () => {
    const input = inputFromFiles(goodFiles());
    expect(describeBoxes(input.info)).toEqual([
      { key: '2x1', w: 2, h: 1, width: 108, height: 52 },
      { key: '4x2', w: 4, h: 2, width: 220, height: 108 },
    ]);
    const result = await check({ ...input, ...measureLoad() });
    const page = renderFindings(result, 'en');
    expect(page).not.toContain('finding-fail');
    expect(page).toContain('summary-ok');
    expect(page).toContain('Checked when you open the pull request.');
    expect(boxPixels({ w: 1, h: 1 })).toEqual({ width: 52, height: 52 });
  });

  it('shows the rule id of every failing fixture that the test page runs, in both languages', async () => {
    const cases = failing.filter((entry) => entry.where === 'test-page');
    expect(cases.length).toBeGreaterThan(0);
    for (const entry of cases) {
      const result = await check(entry.mutate(goodInput()));
      for (const language of ['en', 'ar']) {
        const page = renderFindings(result, language);
        expect(page, `${entry.rule} ${entry.name} ${language}`).toContain(`data-rule="${entry.rule}"`);
        expect(page).toContain('finding-fail');
      }
    }
  });

  it('reads the info and both words files from the first line of one dropped file', async () => {
    const input = inputFromFiles([embeddedFile()]);
    expect(input.info).toEqual(readJsonFile('widget.json'));
    expect(input.words).toEqual({ en: readJsonFile('words/en.json'), ar: readJsonFile('words/ar.json') });
    const result = await check({ ...input, ...measureLoad() });
    expect(result.findings.filter((finding) => finding.level === 'fail')).toEqual([]);
  });

  it('never lists work it did not measure as passed', async () => {
    const result = await check(inputFromFiles(goodFiles()));
    const skipped = result.findings.filter((finding) => finding.level === 'skipped').map((finding) => finding.code);
    expect(skipped).toContain('skipped-load');
    expect(skipped).toContain('skipped-pr');
  });

  it('switches to right to left for Arabic and words the page in Arabic', () => {
    expect(directionFor('ar')).toBe('rtl');
    expect(directionFor('en')).toBe('ltr');
    expect(say('ar', 'findingsTitle')).toBe(WORDS.ar.findingsTitle);
    expect(WORDS.ar.findingsTitle).toMatch(/[\u0600-\u06FF]/);
  });

  it('has every word key in both languages, and every key the page names', () => {
    expect(Object.keys(WORDS.ar).sort()).toEqual(Object.keys(WORDS.en).sort());
    for (const language of ['en', 'ar']) for (const value of Object.values(WORDS[language])) expect(value.trim()).not.toBe('');
    for (const [, key] of html.matchAll(/data-word="(\w+)"/g)) expect(WORDS.en, key).toHaveProperty(key);
  });

  it('is a plain page: one local module, nothing loaded from another address', () => {
    expect(html).toContain('<script type="module" src="app.mjs"></script>');
    expect(html).not.toMatch(/(?:src|href)="https?:/);
    expect(html).toContain('id="files"');
    expect(html).toContain('id="link-input"');
  });

  it('turns a not-single-file drop into the checker message', async () => {
    const files = [...goodFiles(), { name: 'extra.js', bytes: new Uint8Array([1]) }];
    const result = await check(inputFromFiles(files));
    expect(result.findings.some((finding) => finding.code === 'not-single-file')).toBe(true);
  });

  it('shows no box and fails the info-file rule for a widget with no sizes', async () => {
    const info = { ...JSON.parse(new TextDecoder().decode(bytesOf('widget.json'))), sizes: [] };
    const files = goodFiles().map((file) => (file.name === 'widget.json' ? { name: file.name, bytes: new TextEncoder().encode(JSON.stringify(info)) } : file));
    const input = inputFromFiles(files);
    expect(describeBoxes(input.info)).toEqual([]);
    const result = await check(input);
    expect(result.findings.some((finding) => finding.rule === 'WR-01' && finding.level === 'fail')).toBe(true);
  });

  it('sends settings, size, language and theme in that order, with the sample theme values', () => {
    const [settings, size, language, theme] = messagesFor({
      messages: book.messages,
      settings: { a: 1 },
      size: { key: '2x1', w: 2, h: 1 },
      language: 'ar',
      mode: 'dark',
    });
    expect(settings).toEqual({ type: 'fnx:settings', settings: { a: 1 } });
    expect(size).toEqual({ type: 'fnx:size', size: '2x1', w: 2, h: 1 });
    expect(language).toEqual({ type: 'fnx:language', code: 'ar', direction: 'rtl' });
    expect(theme).toEqual({ type: 'fnx:theme', mode: 'dark', variables: book.messages.sampleValues.dark });
  });
});

describe('test page links', () => {
  const link = 'https://example.org/widgets/clock/widget.js';
  const fake = (known) => async (address) => {
    if (address in known) return known[address];
    throw Object.assign(new Error('x'), { status: undefined });
  };

  it('reads only the built file, named by the link', async () => {
    const result = await filesFromLink(link, fake({ [link]: new Uint8Array([1]) }), 'en');
    expect(result.files.map((file) => file.name)).toEqual(['widget.js']);
  });

  it('names the address when the link cannot be read, and the status when the server answers with an error', async () => {
    const down = await filesFromLink(link, fake({}), 'en');
    expect(down.error).toContain(link);
    const missing = await filesFromLink(
      link,
      async () => {
        throw Object.assign(new Error('x'), { status: 404 });
      },
      'en',
    );
    expect(missing.error).toContain('404');
    expect(missing.error).toContain(link);
    const arabic = await filesFromLink(link, fake({}), 'ar');
    expect(arabic.error).toContain(link);
    expect(arabic.error).toMatch(/[\u0600-\u06FF]/);
  });

  it('refuses text that is not a web address', async () => {
    const result = await filesFromLink('not a link', fake({}), 'en');
    expect(result.error).toContain('not a link');
  });
});

describe('test page, the shared React file', () => {
  const text = 'globalThis.React = {};';
  const bytes = new TextEncoder().encode(text);
  const shared = { address: 'https://fnx.tools/widgets/react-19.3.js', sha256: createHash('sha256').update(bytes).digest('hex') };
  const counting = (answer) => {
    const asked = [];
    const fetchBytes = async (address) => {
      asked.push(address);
      return answer(address);
    };
    return { asked, fetchBytes };
  };

  it('downloads nothing for a widget without the field or with react: false', async () => {
    for (const info of [{}, { react: false }, { react: 'true' }, null]) {
      const { asked, fetchBytes } = counting(() => bytes);
      expect(await loadSharedReact(info, shared, fetchBytes)).toEqual({ text: null });
      expect(asked).toEqual([]);
    }
  });

  it('downloads the named address once for react: true and hands on the text when the fingerprint matches', async () => {
    const { asked, fetchBytes } = counting(() => bytes);
    expect(await loadSharedReact({ react: true }, shared, fetchBytes)).toEqual({ text });
    expect(asked).toEqual([shared.address]);
  });

  it('refuses a file whose fingerprint differs', async () => {
    const { fetchBytes } = counting(() => new TextEncoder().encode(`${text} `));
    expect(await loadSharedReact({ react: true }, shared, fetchBytes)).toEqual({ failed: true });
  });

  it('reports a download that fails', async () => {
    const { fetchBytes } = counting(() => {
      throw Object.assign(new Error('x'), { status: 404 });
    });
    expect(await loadSharedReact({ react: true }, shared, fetchBytes)).toEqual({ failed: true });
  });

  it('says what happened and what to do, in both languages', () => {
    expect(say('en', 'reactFailed')).toContain('was not run');
    expect(say('ar', 'reactFailed')).toMatch(/[\u0600-\u06FF]/);
  });
});
