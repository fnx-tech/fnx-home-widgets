// Runs the store's load run (scripts/lib/loadrun.mjs) on built widgets in the shared browser and prints one JSON result per widget.
// Usage: node scripts/proof/load-run-local.mjs <dir of a built example> [...]   (each dir holds dist/widget.js and widget.json)
// Not part of `npm test`. CI's own run launches its own Chromium; setting FNX_CDP_URL does the same for a browser that nothing else uses.
import fs from 'node:fs';
import { join } from 'node:path';
import { loadRun } from '../lib/loadrun.mjs';
import { openSharedPage, skipWithoutSharedBrowser } from './shared-tab.mjs';

skipWithoutSharedBrowser();

const SETTLE_MS = 4000;

/** The `launch` loadRun wants, backed by an owned tab: the run's one context is the tab's own and its one page is the tab's page. */
function launchIn({ page, context }) {
  return async () => ({
    newContext: async () => ({ addInitScript: (script) => context.addInitScript(script), newPage: async () => page }),
    close: async () => {},
  });
}

const results = {};
for (const dir of process.argv.slice(2)) {
  const code = fs.readFileSync(join(dir, 'dist', 'widget.js'), 'utf8');
  const outside = JSON.parse(fs.readFileSync(join(dir, 'widget.json'), 'utf8')).outside ?? [];
  const shared = await openSharedPage();
  try {
    const run = await loadRun({ code, outside, launch: launchIn(shared), settleMs: SETTLE_MS });
    results[dir] = { declared: outside.map((entry) => entry.address), ...run, downloads: run.downloads.map((item) => [item.address, item.bytes.length]) };
  } finally {
    await shared.close();
  }
}
console.log(JSON.stringify(results, null, 1));
