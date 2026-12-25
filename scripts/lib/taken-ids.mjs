import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const readList = (root, name) => {
  const file = join(root, name);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
};

/** The ids of the starter and the examples people copy (`sample-ids.json`). */
export const sampleIds = (root) => readList(root, 'sample-ids.json');

/** The ids no author may take: the homepage's own cards (`reserved-ids.json`) and `sampleIds`. */
export const takenIds = (root) => ['reserved-ids.json', 'sample-ids.json'].flatMap((name) => readList(root, name));
