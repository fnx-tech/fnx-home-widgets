import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { takenIds } from '../scripts/lib/taken-ids.mjs';

const root = join(import.meta.dirname, '..');
const read = (name) => readFileSync(join(root, name), 'utf8');

describe('repo files', () => {
  it('keeps the starter widget id and the ids of the example widgets from being taken', () => {
    const reserved = takenIds(root);
    expect(reserved).toContain('clock');
    for (const id of [
      'my-first-widget',
      'exam-calendar-back4app',
      'exam-calendar-fenix-storage',
      'exam-calendar-free-tunnel',
      'exam-calendar-github-file',
      'exam-calendar-google-sheets',
      'exam-calendar-own-domain',
    ])
      expect(reserved).toContain(id);
  });

  it('has CODEOWNERS with the widgets path unowned', () => {
    const lines = read('CODEOWNERS')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    expect(lines[0]).toMatch(/^\* @\S+$/);
    const widgetsIndex = lines.findIndex((line) => line.split(/\s+/)[0] === '/widgets/');
    expect(widgetsIndex).toBeGreaterThan(0);
    expect(lines[widgetsIndex].split(/\s+/)).toHaveLength(1);
  });

  it('has a review checklist with every item', () => {
    const text = read('STABLE-REVIEW.md');
    const ticks = text.split('\n').filter((line) => /^\d+\. \[ \] /.test(line));
    expect(ticks).toHaveLength(11);
    const required = [
      /hidden network calls/,
      /Every address in `widget.json`/,
      /English and in Arabic/,
      /Right-to-left/,
      /offline/,
      /LICENSE.* MIT/,
      /lock file/,
      /size/,
      /npm audit/,
      /exact commit/,
      /author's name/,
    ];
    for (const pattern of required) expect(text).toMatch(pattern);
  });

  it('has both lists empty and parsing', () => {
    expect(JSON.parse(read('stable.json'))).toEqual({});
    expect(JSON.parse(read('withdraw.json'))).toEqual([]);
  });

  it('is MIT and its README holds no note to the maintainer', () => {
    expect(read('LICENSE')).toMatch(/^MIT License/);
    expect(JSON.parse(read('package.json')).scripts).toHaveProperty('test');
    expect(JSON.parse(read('package.json')).scripts).toHaveProperty('lint');
    expect(read('README.md')).not.toMatch(/Tammam|to set on GitHub/);
  });
});
