import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runChecks } from './checker.mjs';
import { loadRulebook } from './load.mjs';
import { LEVEL_WORDS } from './messages.mjs';

const tryRead = (path) => {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
};

const tryJson = (path) => {
  const bytes = tryRead(path);
  if (!bytes) return null;
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
};

const filesIn = (dir) => {
  try {
    return readdirSync(dir).filter((name) => statSync(join(dir, name)).isFile());
  } catch {
    return null;
  }
};

/** Reads a widget folder (the folder the pointer names) into the checker's input. */
export function readFolder(folder, extra = {}) {
  const info = tryJson(join(folder, 'widget.json'));
  const entryName = info && typeof info.entry === 'string' ? info.entry : null;
  const entryBytes = entryName ? tryRead(join(folder, entryName)) : null;
  const entryDir = entryName ? dirname(entryName) : '.';
  const repoFiles = filesIn(folder) ?? [];
  const license = tryRead(join(folder, 'LICENSE'));
  const icon = tryRead(join(folder, 'icon.svg'));
  return {
    info,
    words: { en: tryJson(join(folder, 'words', 'en.json')), ar: tryJson(join(folder, 'words', 'ar.json')) },
    entry: entryBytes ? { name: entryName, bytes: new Uint8Array(entryBytes) } : null,
    builtFileNames: entryDir === '.' ? null : (filesIn(join(folder, entryDir))?.map((name) => `${entryDir}/${name}`) ?? null),
    repoFiles,
    iconBytes: icon ? new Uint8Array(icon) : null,
    licenseText: license ? license.toString('utf8') : '',
    packageJson: tryJson(join(folder, 'package.json')),
    lockFiles: repoFiles.filter((name) => ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'].includes(name)),
    ...extra,
  };
}

export function formatFindings(result, language) {
  const lines = [];
  for (const finding of result.findings) {
    const level = LEVEL_WORDS[finding.level];
    for (const lang of language === 'both' ? ['en', 'ar'] : [language]) {
      lines.push(`${finding.rule} [${level[lang]}] ${finding.title[lang]}: ${finding.message[lang]}`);
      if (finding.fix) lines.push(`  ${finding.fix[lang]}`);
    }
  }
  if (result.size.bytes !== null) lines.push(`size: ${result.size.bytes} / ${result.size.limit} bytes compressed`);
  return lines.join('\n');
}

async function main(argv) {
  const [folder, ...flags] = argv;
  if (!folder) {
    process.stderr.write('usage: node checker/cli.mjs <widget-folder> [--where test-page|store] [--lang en|ar|both]\n');
    return 2;
  }
  const flag = (name, fallback) => (flags.includes(name) ? flags[flags.indexOf(name) + 1] : fallback);
  const where = flag('--where', 'store');
  const language = flag('--lang', 'both');
  const result = await runChecks(readFolder(folder), { ...loadRulebook(), where });
  process.stdout.write(`${formatFindings(result, language)}\n`);
  return result.ok ? 0 : 1;
}

if (process.argv[1] === import.meta.filename) process.exitCode = await main(process.argv.slice(2));
