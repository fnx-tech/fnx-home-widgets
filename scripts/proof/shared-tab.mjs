// A page in the shared browser (~/.claude/tools/browser/browser.mjs), owned by the calling script's own tab, for the proof scripts in this folder.
// Not a page made with Playwright's `newPage`: the shared browser closes every page no tab file owns when any caller opens a tab.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const TOOLS = join(homedir(), '.claude', 'tools', 'browser');
const API = 'http://127.0.0.1:9333';

/** Maintainer-only scripts: ends the process with exit status 0 and a message when this machine has no shared browser, instead of failing on a missing import. */
export function skipWithoutSharedBrowser() {
  if (existsSync(join(TOOLS, 'browser.mjs'))) return;
  console.log(`Skipped: these proof scripts are maintainer-only and need the shared browser at ${join(TOOLS, 'browser.mjs')}, which is not on this machine.`);
  process.exit(0);
}

/** Opens a tab in a window and browser context of its own and returns `{ page, context, close }`; `close()` closes the tab and detaches Playwright. */
export async function openSharedPage({ width = 900, height = 700 } = {}) {
  const { openTab } = await import(pathToFileURL(join(TOOLS, 'browser.mjs')).href);
  const { chromium } = await import(pathToFileURL(join(TOOLS, 'node_modules', 'playwright-core', 'index.mjs')).href);
  const tab = await openTab({ width, height, window: true });
  let connection;
  try {
    connection = await chromium.connectOverCDP(API);
    let page = null;
    for (let attempt = 0; attempt < 50 && !page; attempt += 1) {
      for (const candidate of connection.contexts().flatMap((context) => context.pages())) {
        const session = await candidate.context().newCDPSession(candidate);
        const { targetInfo } = await session.send('Target.getTargetInfo');
        await session.detach();
        if (targetInfo.targetId === tab.id) page = candidate;
      }
      if (!page) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!page) throw new Error('Playwright did not find the new tab');
    return {
      page,
      context: page.context(),
      close: async () => {
        await connection.close().catch(() => {});
        await tab.close();
      },
    };
  } catch (error) {
    await connection?.close().catch(() => {});
    await tab.close();
    throw error;
  }
}
