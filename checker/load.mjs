import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rulebook = join(import.meta.dirname, '..', 'rulebook');
const readJson = (name) => JSON.parse(readFileSync(join(rulebook, name), 'utf8'));

export function loadRulebook() {
  return { rules: readJson('rules.json'), schema: readJson('widget.schema.json'), messages: readJson('messages.json') };
}
