import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

describe('helper size', () => {
  it('is at most 4,000 bytes compressed', () => {
    const bytes = readFileSync(join(import.meta.dirname, '..', 'helper', 'fnx-widget.js'));
    expect(gzipSync(bytes).length).toBeLessThanOrEqual(4000);
  });
});

describe('the shared React file', () => {
  it('is helper/react-19.3.js and has the sha256 in rulebook/rules.json', () => {
    const root = join(import.meta.dirname, '..');
    const rules = JSON.parse(readFileSync(join(root, 'rulebook', 'rules.json'), 'utf8'));
    const digest = createHash('sha256')
      .update(readFileSync(join(root, 'helper', rules.sharedReact.name)))
      .digest('hex');
    expect(rules.sharedReact.name).toBe('react-19.3.js');
    expect(digest).toBe(rules.sharedReact.sha256);
  });
});
