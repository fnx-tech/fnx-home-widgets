import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { MARKER } from '../scripts/lib/comment.mjs';
import { fileUrl, publishPreview, removePreview, resolveNumber, testPageUrl, writePreviewComment } from '../scripts/preview.mjs';
import { PAGES_ORIGIN } from '../scripts/publish-site.mjs';

const LIMIT = 500000;
const temp = () => mkdtempSync(join(tmpdir(), 'preview-'));
const built = (files) => {
  const dir = temp();
  for (const [name, content] of Object.entries({ 'result.json': '{"ok":true}', ...files })) writeFileSync(join(dir, name), content);
  return dir;
};
const load = (name) => parse(readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', name), 'utf8'));
const workflow = load('preview.yml');
const checks = load('pr-checks.yml');

describe('preview', () => {
  it('the preview folder is preview/<number>/ from the event number, an oversize file is refused, and nothing in the steps of the job runs the copied file', () => {
    const pages = temp();
    const ok = publishPreview({
      builtDir: built({ 'widget.js': 'x();', 'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'result.json': '{"ok":true}' }),
      pagesDir: pages,
      number: '12',
      limit: LIMIT,
    });
    expect(ok.published).toBe(true);
    expect(readFileSync(join(pages, 'preview', '12', 'widget.js'), 'utf8')).toBe('x();');
    expect(existsSync(join(pages, 'preview', '12', 'icon.svg'))).toBe(true);
    expect(existsSync(join(pages, 'preview', '12', 'result.json'))).toBe(false);

    const big = publishPreview({ builtDir: built({ 'widget.js': 'x'.repeat(LIMIT + 1) }), pagesDir: pages, number: '13', limit: LIMIT });
    expect(big).toEqual({ published: false, reason: 'no-file' });
    expect(existsSync(join(pages, 'preview', '13'))).toBe(false);
    const edge = publishPreview({ builtDir: built({ 'widget.js': 'x'.repeat(LIMIT) }), pagesDir: pages, number: '14', limit: LIMIT });
    expect(edge.published).toBe(true);

    for (const job of [checks.jobs.preview, ...Object.values(workflow.jobs)]) {
      for (const step of job.steps) {
        const run = step.run ?? '';
        expect(run).not.toMatch(/widget\.js/);
        expect(run).not.toMatch(/\b(node|bash|sh|python3?|npm|npx)\s+\S*(built|pages|preview\/)/);
      }
    }
  });

  it('only the number from the read job is used, and it must match the event number when the event has one', () => {
    expect(resolveNumber({ fromRead: 7 })).toBe('7');
    expect(resolveNumber({ fromRead: '7', fromEvent: 7 })).toBe('7');
    expect(() => resolveNumber({ fromRead: '7', fromEvent: '8' })).toThrow();
    for (const bad of ['../x', '0', '-1', '7/8', '', undefined, '1e3', '1234567890']) expect(() => resolveNumber({ fromRead: bad })).toThrow();
  });

  it('a missing file, a link in place of the file and a missing built folder give no preview', () => {
    const pages = temp();
    expect(publishPreview({ builtDir: null, pagesDir: pages, number: '1', limit: LIMIT }).published).toBe(false);
    expect(
      publishPreview({ builtDir: built({ 'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>' }), pagesDir: pages, number: '1', limit: LIMIT }).published,
    ).toBe(false);
    const dir = built({ 'real.js': 'x' });
    symlinkSync(join(dir, 'real.js'), join(dir, 'widget.js'));
    expect(publishPreview({ builtDir: dir, pagesDir: pages, number: '1', limit: LIMIT }).published).toBe(false);
  });

  it('a new preview replaces its own folder and leaves every other folder alone; removing deletes only that folder', () => {
    const pages = temp();
    mkdirSync(join(pages, 'test-page'));
    writeFileSync(join(pages, 'test-page', 'index.html'), 'page');
    publishPreview({
      builtDir: built({ 'widget.js': 'one', 'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
      pagesDir: pages,
      number: '5',
      limit: LIMIT,
    });
    publishPreview({ builtDir: built({ 'widget.js': 'two' }), pagesDir: pages, number: '5', limit: LIMIT });
    publishPreview({ builtDir: built({ 'widget.js': 'other' }), pagesDir: pages, number: '6', limit: LIMIT });
    expect(readFileSync(join(pages, 'preview', '5', 'widget.js'), 'utf8')).toBe('two');
    expect(existsSync(join(pages, 'preview', '5', 'icon.svg'))).toBe(false);
    removePreview({ pagesDir: pages, number: '5' });
    expect(existsSync(join(pages, 'preview', '5'))).toBe(false);
    expect(existsSync(join(pages, 'preview', '6', 'widget.js'))).toBe(true);
    expect(readFileSync(join(pages, 'test-page', 'index.html'), 'utf8')).toBe('page');
  });

  it('the link opens the test page with the built file address, and the address is the Pages site', () => {
    expect(fileUrl('9')).toBe(`${PAGES_ORIGIN}/preview/9/widget.js`);
    const link = new URL(testPageUrl('9'));
    expect(link.origin + link.pathname).toBe(`${PAGES_ORIGIN}/test-page/index.html`);
    expect(link.searchParams.get('link')).toBe(fileUrl('9'));
  });

  it('the preview link goes into the one comment, edited in place, once', async () => {
    const comment = { id: 3, user: { login: 'github-actions[bot]' }, body: `${MARKER}\n## Widget checks\n` };
    const fetchImpl = async (url, init = {}) => {
      if (url.includes('/comments?')) return { ok: true, json: async () => [comment] };
      comment.body = JSON.parse(init.body).body;
      return { ok: true };
    };
    await writePreviewComment({ repo: 'a/b', number: '9', token: 't', fetchImpl });
    await writePreviewComment({ repo: 'a/b', number: '9', token: 't', fetchImpl });
    expect(comment.body.match(/Preview \/ معاينة/g)).toHaveLength(1);
    expect(comment.body).toContain(encodeURIComponent(fileUrl('9')));
  });

  it('a failed build gives no preview, and an icon that runs script is left out while the widget is still previewed', () => {
    const pages = temp();
    const failed = publishPreview({ builtDir: built({ 'widget.js': 'x();', 'result.json': '{"ok":false}' }), pagesDir: pages, number: '20', limit: LIMIT });
    expect(failed).toEqual({ published: false, reason: 'build-failed' });
    expect(existsSync(join(pages, 'preview', '20'))).toBe(false);
    const noResult = built({ 'widget.js': 'x();' });
    rmSync(join(noResult, 'result.json'));
    expect(publishPreview({ builtDir: noResult, pagesDir: pages, number: '21', limit: LIMIT }).published).toBe(false);

    const hostile = built({ 'widget.js': 'x();', 'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' });
    expect(publishPreview({ builtDir: hostile, pagesDir: pages, number: '22', limit: LIMIT }).published).toBe(true);
    expect(existsSync(join(pages, 'preview', '22', 'widget.js'))).toBe(true);
    expect(existsSync(join(pages, 'preview', '22', 'icon.svg'))).toBe(false);
  });

  it('the workflow removes the folder when the pull request is closed and previews failed checks too', () => {
    expect(workflow.on.pull_request_target.types).toEqual(['closed']);
    expect(workflow.on.workflow_run).toBeUndefined();
    expect(Object.keys(workflow.jobs)).toEqual(['preview-remove']);
    expect(checks.jobs.preview.if).not.toMatch(/result\s*==\s*'success'/);
    expect(checks.jobs.preview.needs).toContain('label-judge');
  });
});
