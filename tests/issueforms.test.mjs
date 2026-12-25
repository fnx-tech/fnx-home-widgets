import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPORT_FIELDS, REPORT_TEMPLATE } from '../scripts/lib/reportlink.mjs';

const root = join(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const form = (name) => parse(read(`.github/ISSUE_TEMPLATE/${name}`));
const fields = (doc) => doc.body.filter((item) => item.type !== 'markdown');
const byId = (doc, id) => fields(doc).find((item) => item.id === id);

describe('issue forms', () => {
  it('the report form has the fields the link fills, each required', () => {
    const doc = form(REPORT_TEMPLATE);
    for (const id of [REPORT_FIELDS.id, REPORT_FIELDS.version, 'what-is-wrong']) {
      expect(byId(doc, id)?.validations?.required).toBe(true);
    }
  });

  it('the ask-for-Stable form has the id and version fields and the confirming box', () => {
    const doc = form('ask-stable.yml');
    expect(byId(doc, 'widget-id')?.validations?.required).toBe(true);
    expect(byId(doc, 'version')?.validations?.required).toBe(true);
    const box = byId(doc, 'read-checklist');
    expect(box.type).toBe('checkboxes');
    expect(box.attributes.options).toHaveLength(1);
    expect(box.attributes.options[0].label).toContain('STABLE-REVIEW.md');
    expect(box.attributes.options[0].required).toBe(true);
  });

  it('every field id is used once per form and the forms are not blank', () => {
    for (const name of [REPORT_TEMPLATE, 'ask-stable.yml']) {
      const ids = fields(form(name)).map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(form('config.yml').blank_issues_enabled).toBe(false);
  });

  it('the labeller reads the headings of the fields it uses and the title the form sets', () => {
    const doc = form('ask-stable.yml');
    const workflow = read('.github/workflows/issue-forms.yml');
    for (const id of ['widget-id', 'version']) {
      expect(workflow).toContain(`field '${byId(doc, id).attributes.label}'`);
    }
    expect(workflow).toContain(`'${doc.title}'`);
    expect(workflow).toContain('stable-request');
  });

  it('the labeller job can write issues only and never reads the issue text inside a command', () => {
    const workflow = parse(read('.github/workflows/issue-forms.yml'));
    const job = workflow.jobs.label;
    expect(job.permissions).toEqual({ contents: 'read', issues: 'write' });
    const commands = job.steps.map((step) => step.run ?? '').join('\n');
    expect(commands).not.toContain('github.event');
  });

  it('the labeller replies with a distinct message for each way the request fails', () => {
    const workflow = read('.github/workflows/issue-forms.yml');
    const replies = [...workflow.matchAll(/reply "([^"]+)"/g)].map((match) => match[1]);
    expect(replies.length).toBeGreaterThanOrEqual(5);
    expect(new Set(replies).size).toBe(replies.length);
    expect(replies.some((text) => text.startsWith('Widget not found'))).toBe(true);
  });

  it('the field reader finds a heading in a body written with Windows line ends', () => {
    const text = read('.github/workflows/issue-forms.yml');
    const reader = /field\(\) \{[\s\S]*?\n {10}\}/.exec(text)[0];
    const body = '### Widget id\r\n\r\nclock-plus\r\n\r\n### Version\r\n\r\n1.2.0\r\n';
    const fieldOf = (heading) =>
      execFileSync('bash', ['-c', `${reader}\nfield '${heading}'`], { env: { ISSUE_BODY: body, PATH: process.env.PATH }, encoding: 'utf8' }).trim();
    expect(fieldOf('Widget id')).toBe('clock-plus');
    expect(fieldOf('Version')).toBe('1.2.0');
  });
});
