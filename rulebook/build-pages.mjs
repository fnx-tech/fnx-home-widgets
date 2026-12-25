import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FINDING_WORDS } from '../checker/messages.mjs';
import { icon, iconSprite } from './art/icons.mjs';
import { PAGE_WORDS } from './page-words.mjs';

export const EXAMPLE_INFO = {
  id: 'clock-plus',
  name: { en: 'Clock', ar: 'ساعة' },
  author: 'Sara',
  sizes: [
    { w: 2, h: 1 },
    { w: 4, h: 2 },
  ],
  outside: [{ address: 'https://api.example.com/time', reason: { en: 'Reads the time zone', ar: 'يقرأ المنطقة الزمنية' }, when: 'When the widget opens' }],
  storage: 'none',
  version: '1.0.0',
  entry: 'dist/index.js',
};

/** Where the site's start page sends people outside this site. */
export const START_LINKS = {
  guide: 'https://fnx.tools/learn/first-widget/',
  starter: 'https://github.com/fnx-tech/fnx-home-widget-starter',
  examples: 'https://github.com/fnx-tech/fnx-home-widget-examples',
  repo: 'https://github.com/fnx-tech/fnx-home-widgets',
  home: 'https://fnx.tools',
};

/** The test page screenshots in rulebook/art: one per language and look, all the same pixel size. */
export const SHOT = { width: 1200, height: 750 };

const HELPER_USE = `fnxWidget.start({
  settings: (settings) => render(settings),
  size: ({ size, w, h }) => layout(w, h),
  language: ({ code, direction }) => setLanguage(code, direction),
  theme: ({ mode, variables }) => setTheme(mode),
});

fnxWidget.save({ ...currentSettings, unit: 'celsius' });`;

const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const ARABIC = 'U+0600-06FF,U+0750-077F,U+0870-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC';

const fontFaces = (fonts) =>
  [
    ['Cairo', 'cairo', '200 1000'],
    ['Rubik', 'rubik', '300 900'],
  ]
    .flatMap(([family, file, weight]) =>
      [
        ['arabic', ARABIC],
        ['latin', LATIN],
      ].map(
        ([subset, range]) =>
          `@font-face { font-family: ${family}; src: url(${fonts}${file}-${subset}-${weight.replace(' ', '-')}.woff2) format("woff2"); font-weight: ${weight}; font-display: swap; unicode-range: ${range}; }`,
      ),
    )
    .join('\n');

// The colour roles and fonts are the Fenix brand's (fenix.css), written as "r g b" like the brand file. The band's
// colours are the homepage's astrolabe sky before dawn (skyColours.ts): #181e32 is its top, #f1eadc its light line.
// The sky drawing is masked out over the text column (--text-end), so none of its lines cross the band's words.
const baseStyle = ({ fonts, art }) => `
${fontFaces(fonts)}
:root { color-scheme: light dark; --background: 252 252 252; --text: 64 64 64; --text-muted: 92 91 91; --border: 217 217 217; --surface: 255 255 255; --surface-inset: 242 242 242; --primary: 153 34 17; --primary-hover: 168 75 59; --primary-foreground: 255 255 255; --primary-text: 139 31 15; --secondary: 235 156 50; --secondary-text: 120 76 11; --info: 35 94 226; --focus-ring: 139 31 15; --overlay: 0 0 0; --font-display: "Cairo", ui-sans-serif, system-ui, sans-serif; --font-body: "Rubik", ui-sans-serif, system-ui, sans-serif; }
@media (prefers-color-scheme: dark) { :root { --background: 18 12 10; --text: 245 238 235; --text-muted: 197 191 188; --border: 71 64 61; --surface: 44 37 34; --surface-inset: 27 20 18; --primary-text: 245 140 122; --secondary-text: 235 156 50; --info: 140 173 244; --focus-ring: 245 140 122; } }
*, *::before, *::after { box-sizing: border-box; }
html, body { overscroll-behavior: none; }
body { margin: 0; background: rgb(var(--background)); color: rgb(var(--text)); font: 16px/1.7 var(--font-body); -webkit-text-size-adjust: 100%; }
::selection { background: rgb(var(--secondary) / 0.35); }
a { color: rgb(var(--primary-text)); text-decoration-thickness: 1px; text-underline-offset: 0.2em; }
a:hover { text-decoration-thickness: 2px; }
:focus-visible { outline: 2px solid rgb(var(--focus-ring)); outline-offset: 2px; border-radius: 4px; }
h1, h2, h3 { font-family: var(--font-display); line-height: 1.25; text-wrap: balance; }
p, li { text-wrap: pretty; }
code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
code { font-size: 0.86em; background: rgb(var(--surface-inset)); padding: 0.08rem 0.35rem; border-radius: 0.3rem; direction: ltr; unicode-bidi: isolate; overflow-wrap: break-word; }
pre { background: rgb(var(--surface-inset)); border: 1px solid rgb(var(--border)); border-radius: 0.75rem; padding: 1rem 1.1rem; overflow-x: auto; overflow-y: hidden; overscroll-behavior: none; direction: ltr; text-align: start; font-size: 0.82rem; line-height: 1.6; }
pre code { background: none; padding: 0; font-size: inherit; overflow-wrap: normal; }
.vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.sprite { position: absolute; width: 0; height: 0; overflow: hidden; }
.icon { width: 1.25em; height: 1.25em; flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; vertical-align: -0.25em; }
.wrap { max-width: 72rem; margin-inline: auto; padding-inline: 1.25rem; }
.band { --text-end: calc(max(0px, (100% - 72rem) / 2) + 42rem); position: relative; isolation: isolate; overflow: hidden; background: linear-gradient(#181e32, #3c324e); color: #f1eadc; }
.band::before { content: ""; position: absolute; inset: 0; z-index: -2; background: url(${art}sky.svg) 50% 100% / cover no-repeat; --fade: linear-gradient(to right, transparent var(--text-end), #000 calc(var(--text-end) + 8rem)); -webkit-mask-image: var(--fade); mask-image: var(--fade); }
.band::after { content: ""; position: absolute; z-index: -1; inset-block-end: max(6vw, 9.6%); inset-inline-end: 3%; height: max(20.9vw, 33.4%); aspect-ratio: 440 / 334; background: url(${art}palms.svg) 0 0 / 100% 100% no-repeat; }
[dir="rtl"] .band::before, [dir="rtl"] .band::after { transform: scaleX(-1); }
.band a { color: inherit; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-block: 0.75rem; }
.mark { display: inline-flex; align-items: center; gap: 0.55rem; min-height: 2.75rem; font-family: var(--font-display); font-weight: 700; font-size: 1.1rem; text-decoration: none; }
.mark .icon { width: 1.6rem; height: 1.6rem; }
.switch { display: inline-flex; align-items: center; min-height: 2.75rem; padding-inline: 1rem; border: 1px solid rgb(241 234 220 / 0.55); border-radius: 0.5rem; background: #181e32; text-decoration: none; }
.switch:hover { background: rgb(241 234 220 / 0.12); }
.band :focus-visible { outline-color: #f1eadc; }
`;

const RULEBOOK_STYLE = `
.band-page .wrap { padding-block-end: 2.5rem; }
.band-page::before { background-position: 100% 0; background-size: max(135%, 60rem) auto; }
.band-page::after { inset-block-end: 0; inset-inline-end: 3%; height: 62%; }
@media (max-width: 48rem) { .band-page::after { display: none; } }
.band h1 { font-size: clamp(2rem, 1.5rem + 2vw, 2.9rem); font-weight: 800; letter-spacing: -0.01em; margin: 1.75rem 0 0.25rem; max-width: 34rem; }
.band .version { margin: 0; color: rgb(241 234 220 / 0.82); }
.layout { display: grid; gap: 2rem; max-width: 72rem; margin-inline: auto; padding: 2rem 1.25rem 5rem; }
main { min-width: 0; }
.toc { border: 1px solid rgb(var(--border)); border-radius: 0.75rem; padding: 0.9rem 1rem 0.6rem; }
.toc strong { font-family: var(--font-display); color: rgb(var(--text-muted)); font-size: 0.9rem; }
.toc ol { list-style: none; padding: 0; margin: 0.4rem 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); }
.toc a { display: flex; align-items: center; gap: 0.65rem; min-height: 2.75rem; padding-inline: 0.5rem; border-radius: 0.5rem; color: rgb(var(--text)); text-decoration: none; line-height: 1.3; }
.toc .icon { color: rgb(var(--primary-text)); }
@media (min-width: 64rem) {
  .layout { grid-template-columns: 15rem minmax(0, 46rem); justify-content: center; column-gap: 4rem; padding-block-start: 3rem; }
  .toc { position: sticky; inset-block-start: 1.5rem; align-self: start; border: 0; padding: 0; }
  .toc ol { grid-template-columns: 1fr; }
}
.lede { font-size: 1.1rem; margin-block: 0 1.5rem; }
h2 { display: flex; align-items: center; gap: 0.75rem; font-size: 1.6rem; font-weight: 700; margin: 4rem 0 1rem; }
.next h2 { font-size: 1.25rem; margin-block-start: 2rem; }
.h-icon { display: inline-grid; place-items: center; width: 2.5rem; height: 2.5rem; flex: none; border-radius: 50%; background: rgb(var(--surface-inset)); color: rgb(var(--primary-text)); }
.h-icon .icon { width: 1.3rem; height: 1.3rem; }
h3 { font-size: 1.15rem; margin-block: 1.75rem 0.4rem; }
ol.files { list-style: none; padding: 0; margin: 1rem 0; border-block-start: 1px solid rgb(var(--border)); }
ol.files li { display: grid; gap: 0.15rem 1.25rem; padding-block: 0.7rem; border-block-end: 1px solid rgb(var(--border)); }
.file { display: flex; align-items: center; gap: 0.5rem; min-width: 0; color: rgb(var(--text-muted)); }
.file code { min-width: 0; }
.file code { color: rgb(var(--text)); }
@media (min-width: 40rem) { ol.files li { grid-template-columns: 17rem 1fr; } }
.never { background: rgb(var(--surface-inset)); border-radius: 0.75rem; padding: 0.25rem 1.25rem 0.5rem; margin-block-start: 1.5rem; }
.never h3 { margin-block-start: 1rem; }
.scroll { position: relative; overflow-x: auto; overflow-y: hidden; overscroll-behavior: none; border: 1px solid rgb(var(--border)); border-radius: 0.75rem; margin-block: 1rem; }
table { border-collapse: collapse; width: 100%; font-size: 0.92rem; line-height: 1.55; }
th, td { padding: 0.6rem 0.8rem; text-align: start; vertical-align: top; }
thead th { font-family: var(--font-display); background: rgb(var(--surface-inset)); white-space: nowrap; border-block-end: 1px solid rgb(var(--border)); }
tbody tr + tr > * { border-block-start: 1px solid rgb(var(--border)); }
td:first-child code { white-space: nowrap; }
td ul { margin: 0; padding-inline-start: 1.1rem; }
.scroll td a { display: inline-flex; align-items: center; min-width: 2.75rem; min-height: 2.75rem; }
.swatch { display: inline-block; width: 0.9rem; height: 0.9rem; border-radius: 50%; border: 1px solid rgb(var(--text-muted) / 0.5); vertical-align: -0.1rem; margin-inline-end: 0.4rem; }
.rule { display: grid; grid-template-columns: 5.25rem minmax(0, 1fr); column-gap: 1.25rem; padding-block: 1.5rem; border-block-start: 1px solid rgb(var(--border)); }
.rule > * { grid-column: 2; }
.rule h3 { grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; align-items: baseline; margin: 0; font-size: 1.25rem; }
.rule-id { font-family: var(--font-display); font-weight: 800; font-size: 1rem; color: rgb(var(--primary-text)); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rule p { margin-block: 0.6rem; }
.kind { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem 0.9rem; font-size: 0.875rem; color: rgb(var(--text-muted)); margin-block-start: 0.35rem; }
.badge { font-weight: 600; font-size: 0.8rem; line-height: 1.5; padding: 0.05rem 0.6rem; border: 1px solid currentColor; border-radius: 999px; }
.kind-check .badge { color: rgb(var(--primary-text)); }
.kind-advice .badge { color: rgb(var(--secondary-text)); }
.kind-information .badge { color: rgb(var(--info)); }
.place { white-space: nowrap; }
.place .icon { margin-inline-end: 0.25rem; }
.place .icon { color: rgb(var(--secondary-text)); }
.fix { background: rgb(var(--surface-inset)); border-radius: 0.6rem; padding: 0.7rem 1rem; }
.fix strong { color: rgb(var(--primary-text)); }
.rule .said { font-size: 0.9rem; color: rgb(var(--text-muted)); margin-block-end: 0.2rem; }
ul.messages { margin-block: 0; padding-inline-start: 1.2rem; font-size: 0.9rem; color: rgb(var(--text-muted)); }
@media (max-width: 40rem) {
  .rule { grid-template-columns: minmax(0, 1fr); }
  .rule > * { grid-column: 1; }
  .rule h3 { display: block; }
  .rule-id { display: block; }
}
.matrix th { text-align: center; vertical-align: middle; }
.matrix td { text-align: center; vertical-align: middle; }
.matrix tbody th { text-align: start; font-weight: 400; font-family: var(--font-body); }
.matrix .rid { display: inline-flex; align-items: center; min-height: 2.75rem; min-width: 0; margin-inline-end: 0.35rem; font-weight: 600; }
.matrix thead th { white-space: normal; font-size: 0.8rem; line-height: 1.3; }
.matrix thead tr + tr th { font-family: var(--font-body); font-weight: 600; min-width: 6.5rem; }
.matrix thead .icon { display: block; margin: 0 auto 0.3rem; width: 1.3rem; height: 1.3rem; color: rgb(var(--secondary-text)); }
.dot { display: inline-block; width: 0.85rem; height: 0.85rem; border-radius: 50%; background: rgb(var(--secondary)); border: 1.5px solid rgb(var(--secondary-text)); vertical-align: middle; }
.nobody { color: rgb(var(--text-muted)); font-style: italic; }
.matrix .rule-col { text-align: start; }
.next ul { padding-inline-start: 1.2rem; margin-block: 0; }
.next li + li { margin-block-start: 0.35rem; }
.next-link { display: inline-flex; align-items: center; min-height: 2.75rem; }
.next .soon { color: rgb(var(--text-muted)); }
.shot { margin: 1.25rem 0 0; }
.shot-link { display: block; padding: 0.75rem; background: rgb(var(--surface-inset)); border-radius: 1rem; }
.shot img { display: block; width: 100%; height: auto; border: 1px solid rgb(var(--border)); border-radius: 0.6rem; }
.lanes { display: grid; gap: 0.75rem; margin-block: 1.25rem; padding: 1rem 1.25rem; border: 1px solid rgb(var(--border)); border-radius: 0.75rem; }
.lane { display: grid; gap: 0.35rem; }
.lane-name { font-family: var(--font-display); font-weight: 700; font-size: 0.9rem; color: rgb(var(--text-muted)); }
.lane-line { display: flex; align-items: center; color: rgb(var(--primary-text)); }
.lane-line::before { content: ""; flex: 1; border-block-start: 1.5px solid currentColor; }
.back .lane-line { flex-direction: row-reverse; }
.lane-types { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.back .lane-types { justify-content: flex-end; }
.chev { width: 1.25em; height: 1.25em; flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; margin-inline-start: -0.55rem; }
.back .chev, [dir="rtl"] .chev { transform: scaleX(-1); }
.back .chev { margin-inline: 0 -0.55rem; }
[dir="rtl"] .back .chev { transform: none; }
.toc a:hover { background: rgb(var(--surface-inset)); }
`;

const START_STYLE = `
.band-hero { --clear: 15rem; --text-end: calc(max(0px, (100% - 72rem) / 2) + 43rem); background: linear-gradient(#181e32, #3c324e 60%, #7b5244); }
.band-hero::before { --fade: linear-gradient(to top, #000 calc(var(--clear) - 2rem), transparent calc(var(--clear) - 1rem)), linear-gradient(to right, transparent var(--text-end), #000 calc(var(--text-end) + 8rem)); }
.band-hero .wrap { padding-block-end: var(--clear); }
@media (max-width: 40rem) { .band-hero { --clear: 14rem; } .band-hero::after { height: 9rem; inset-block-end: 4rem; } }
.hero { max-width: 40rem; padding-block-start: clamp(2rem, 6vw, 4.5rem); }
.hero h1 { font-size: clamp(2.4rem, 1.5rem + 3.6vw, 4.25rem); font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; margin: 0 0 1rem; }
.hero p { font-size: 1.15rem; color: rgb(241 234 220 / 0.86); margin: 0; max-width: 36rem; }
.hero .actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-block-start: 2rem; }
.button { display: inline-flex; align-items: center; min-height: 3rem; padding-inline: 1.35rem; border-radius: 0.5rem; font-weight: 600; text-decoration: none; }
.button-primary { background: rgb(var(--primary)); color: rgb(var(--primary-foreground)); }
.band .button-primary { color: rgb(var(--primary-foreground)); }
.button-primary:hover { background: rgb(var(--primary-hover)); }
.button-quiet { border: 1px solid rgb(241 234 220 / 0.55); }
.button-quiet:hover { background: rgb(241 234 220 / 0.12); }
@media (min-width: 64rem) { .band-hero { --clear: max(10rem, 15vw); } }
.path { padding-block: 3.5rem 1rem; }
.path h2, .go h2 { font-size: 1.6rem; font-weight: 700; margin: 0 0 1.75rem; }
.steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 1.5rem; }
.steps li { position: relative; display: grid; align-content: start; grid-template-columns: 3rem minmax(0, 1fr); column-gap: 1rem; }
.steps li:not(:last-child)::before { content: ""; position: absolute; inset-inline-start: 1.5rem; inset-block: 3rem -1.5rem; border-inline-start: 1px solid rgb(var(--primary-text) / 0.5); }
.node { grid-row: span 2; display: grid; place-items: center; width: 3rem; height: 3rem; border-radius: 50%; border: 1.5px solid rgb(var(--primary-text)); color: rgb(var(--primary-text)); background: rgb(var(--background)); }
.node .icon { width: 1.4rem; height: 1.4rem; }
.steps li:last-child .node { border-color: rgb(var(--secondary)); color: rgb(var(--secondary-text)); box-shadow: 0 0 0 0.4rem rgb(var(--secondary) / 0.22); }
.steps h3 { font-size: 1.1rem; margin: 0.6rem 0 0.15rem; }
.steps p { margin: 0; color: rgb(var(--text-muted)); font-size: 0.95rem; }
@media (min-width: 56rem) {
  .steps { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .steps li { grid-template-columns: minmax(0, 1fr); }
  .steps li:not(:last-child)::before { inset-block: 1.5rem auto; inset-inline: 3.6rem -0.9rem; border-inline-start: 0; border-block-start: 1px solid rgb(var(--primary-text) / 0.5); }
  .node { grid-row: auto; }
  .steps h3 { margin-block-start: 1rem; }
}
.go { padding-block: 3rem 4rem; }
.group { display: grid; gap: 0.5rem 2rem; padding-block: 2rem; border-block-start: 1px solid rgb(var(--border)); }
.group h2 { font-size: 1.3rem; margin: 0.6rem 0 0; }
@media (min-width: 56rem) { .group { grid-template-columns: 14rem minmax(0, 1fr); } }
.links { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem 1.5rem; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); }
.links li { position: relative; display: grid; grid-template-columns: 2.75rem minmax(0, 1fr); column-gap: 0.9rem; padding: 0.9rem; margin-inline: -0.9rem; border-radius: 0.75rem; }
.links li:hover { background: rgb(var(--surface-inset)); }
.link-icon { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: 50%; background: rgb(var(--surface-inset)); color: rgb(var(--primary-text)); }
.links li:hover .link-icon { background: rgb(var(--background)); }
.links a { font-family: var(--font-display); font-weight: 700; font-size: 1.08rem; line-height: 1.35; text-decoration: none; }
.links a::after { content: ""; position: absolute; inset: 0; border-radius: inherit; }
.links li:hover a { text-decoration: underline; }
.links p { max-width: 40rem; margin: 0.2rem 0 0; color: rgb(var(--text-muted)); font-size: 0.95rem; }
.links .where { font-size: 0.8rem; direction: ltr; overflow-wrap: anywhere; }
[dir="rtl"] .links .where { text-align: right; }
.with-shot { display: grid; gap: 1.5rem; align-items: start; }
@media (min-width: 56rem) { .with-shot { grid-template-columns: minmax(0, 18rem) minmax(0, 1fr); } .with-shot .links { grid-template-columns: 1fr; } }
.shot { margin: 0; }
.shot-link { display: block; padding: 0.75rem; background: rgb(var(--surface-inset)); border-radius: 1rem; }
.shot img { display: block; width: 100%; height: auto; border: 1px solid rgb(var(--border)); border-radius: 0.6rem; }
.foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 1.5rem; padding-block: 1rem 2.5rem; color: rgb(var(--text-muted)); font-size: 0.9rem; }
.group-line { border-block-start: 1px solid rgb(var(--border)); }
.foot a { display: inline-flex; align-items: center; min-height: 2.75rem; }
`;

export const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const code = (text) => `<code>${escapeHtml(text)}</code>`;
const pre = (text) => `<pre><code>${escapeHtml(text)}</code></pre>`;
const table = (head, rows) =>
  `<div class="scroll"><table><thead><tr>${head.map((cell) => `<th>${escapeHtml(cell)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
const heading = (iconName, title) => `<h2><span class="h-icon">${icon(iconName)}</span>${escapeHtml(title)}</h2>`;

/** The icon beside each place a rule is checked. */
const PLACE_ICONS = { 'test-page': 'frame', store: 'checks', reviewer: 'reviewer' };

/** The test page screenshot in the page's language, with the dark one for a dark screen. */
function screenshot(words, art, { lazy }) {
  const file = (look) => `${art}test-page-${words.lang}${look}.webp`;
  return `<picture><source srcset="${file('-dark')}" media="(prefers-color-scheme: dark)"><img src="${file('')}" width="${SHOT.width}" height="${SHOT.height}" alt="${escapeHtml(words.shotAlt)}"${lazy ? ' loading="lazy"' : ''} decoding="async"></picture>`;
}

function folderSection(words) {
  const items = words.folderFiles
    .map(([name, text]) => `<li><span class="file">${icon('info')}${code(name)}</span><span><span class="vh">: </span>${escapeHtml(text)}</span></li>`)
    .join('');
  return `<section id="folder">${heading('folder', words.folderTitle)}<p>${escapeHtml(words.folderIntro)}</p><ol class="files">${items}</ol>
<div class="never"><h3>${escapeHtml(words.folderNeverTitle)}</h3><p>${escapeHtml(words.folderNever)}</p></div></section>`;
}

function infoSection(words, schema) {
  const rows = Object.keys(schema.properties).map((name) => [
    code(name),
    schema.required.includes(name) ? escapeHtml(words.yes) : '',
    escapeHtml(words.infoFields[name]),
  ]);
  return `<section id="info">${heading('info', words.infoTitle)}<p>${escapeHtml(words.infoIntro)}</p>${pre(JSON.stringify(EXAMPLE_INFO, null, 2))}
<h3>${escapeHtml(words.infoFieldsTitle)}</h3>${table([words.fieldHeader, words.requiredHeader, words.meaningHeader], rows)}
<p>${escapeHtml(words.infoReact)}</p></section>`;
}

/** The two directions of the message list drawn as two arrows, each with the types that travel along it. It repeats the table, so readers skip it. */
function lanes(words, messages) {
  const lane = (direction, name, back) =>
    `<div class="lane${back ? ' back' : ''}"><span class="lane-name">${escapeHtml(name)}</span><span class="lane-line">${icon('chevron').replace('class="icon"', 'class="chev"')}</span><span class="lane-types">${messages.messages
      .filter((message) => message.direction === direction)
      .map((message) => code(message.type))
      .join('')}</span></div>`;
  return `<div class="lanes" aria-hidden="true">${lane('frame-to-widget', words.frameToWidget, false)}${lane('widget-to-frame', words.widgetToFrame, true)}</div>`;
}

const sampleValue = (value) => (/^#[0-9a-f]{3,8}$/i.test(value) ? `<span class="swatch" style="background:${value}"></span>${code(value)}` : code(value));

function messagesSection(words, messages) {
  const lang = words.lang;
  const rows = messages.messages.map((message) => [
    code(message.type),
    escapeHtml(message.direction === 'frame-to-widget' ? words.frameToWidget : words.widgetToFrame),
    message.fields.length
      ? `<ul>${message.fields.map((field) => `<li>${code(field.name)} (${escapeHtml(field.type)}): ${escapeHtml(field.description[lang])}</li>`).join('')}</ul>`
      : escapeHtml(words.noFields),
    escapeHtml(message.description[lang]),
  ]);
  const variableRows = messages.cssVariables.map((variable) => [
    code(variable.name),
    escapeHtml(variable.description[lang]),
    sampleValue(messages.sampleValues.light[variable.name]),
    sampleValue(messages.sampleValues.dark[variable.name]),
  ]);
  return `<section id="messages">${heading('messages', words.messagesTitle)}<p>${escapeHtml(words.messagesIntro)}</p><p>${escapeHtml(messages.envelope[lang])}</p>
${lanes(words, messages)}
${table([words.typeHeader, words.directionHeader, words.fieldsHeader, words.meaningHeader], rows)}
<h3>${escapeHtml(words.variablesTitle)}</h3><p>${escapeHtml(words.variablesIntro)}</p>
${table([words.variableHeader, words.meaningHeader, words.lightHeader, words.darkHeader], variableRows)}</section>`;
}

function helperSection(words, helperSource) {
  return `<section id="helper">${heading('helper', words.helperTitle)}<p>${escapeHtml(words.helperIntro)}</p>${pre(helperSource)}<p>${escapeHtml(words.helperUse)}</p>${pre(HELPER_USE)}</section>`;
}

const placeList = (words, rule) =>
  rule.checkedAt.length
    ? rule.checkedAt.map((place) => `<span class="place">${icon(PLACE_ICONS[place])}${escapeHtml(words.places[place])}</span>`).join(', ')
    : escapeHtml(words.nobody);

function ruleBlock(words, rule) {
  const lang = words.lang;
  const text = rule[lang];
  const used = Object.values(FINDING_WORDS).filter((entry) => entry.rules.includes(rule.id));
  const limit = rule.limit ? `<p>${escapeHtml(words.limitLabel)}: ${code(rule.limit.bytes.toLocaleString('en-US'))} ${escapeHtml(words.bytes)}</p>` : '';
  const messageList = used.length
    ? `<p class="said">${escapeHtml(words.messagesLabel)}:</p><ul class="messages">${used.map((entry) => `<li>${escapeHtml(entry[lang])}</li>`).join('')}</ul>`
    : '';
  return `<article class="rule kind-${rule.kind}" id="${rule.id}" data-rule="${rule.id}"><h3><span class="rule-id">${rule.id}<span class="vh">:</span></span> <span>${escapeHtml(text.title)}</span></h3>
<div class="kind"><span class="badge">${escapeHtml(words.kindLabels[rule.kind])}</span><span class="vh"> · </span><span>${escapeHtml(words.whereLabel)}: ${placeList(words, rule)}</span></div>
<p>${escapeHtml(text.text)}</p>${limit}<p class="fix"><strong>${escapeHtml(words.fixLabel)}:</strong> ${escapeHtml(text.fix)}</p>${messageList}</article>`;
}

/** Where each rule is checked, as a grid: one column per place, a dot where the rule is checked there. */
function checksSection(words, rules) {
  const placeHeads = rules.places.map((place) => `<th scope="col">${icon(PLACE_ICONS[place])}${escapeHtml(words.places[place])}</th>`).join('');
  const rows = rules.rules
    .map((rule) => {
      const cells = rule.checkedAt.length
        ? rules.places
            .map((place) =>
              rule.checkedAt.includes(place) ? `<td><span class="dot"></span><span class="vh">${escapeHtml(words.yes)}</span></td>` : '<td></td>',
            )
            .join('')
        : `<td colspan="${rules.places.length}" class="nobody">${escapeHtml(words.nobody)}</td>`;
      return `<tr><th scope="row"><a class="rid" href="#${rule.id}">${rule.id}</a> ${escapeHtml(rule[words.lang].title)}</th>${cells}</tr>`;
    })
    .join('');
  return `<section id="checks">${heading('places', words.checksTitle)}<p>${escapeHtml(words.checksIntro)}</p><div class="scroll"><table class="matrix"><thead><tr><th scope="col" rowspan="2" class="rule-col">${escapeHtml(words.ruleHeader)}</th><th scope="colgroup" colspan="${rules.places.length}">${escapeHtml(words.placeHeader)}</th></tr><tr>${placeHeads}</tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

const head = (words, title, style) => `<!doctype html>
<html lang="${words.lang}" dir="${words.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:,">
<style>${style}</style>
</head>`;

const top = (words, { home, homeHint, other }) =>
  `<div class="top"><a class="mark" href="${escapeHtml(home)}"${homeHint ? ` title="${escapeHtml(homeHint)}"` : ''}>${icon('astrolabe')}fnx.tools</a><a class="switch" href="${other.href}" hreflang="${other.lang}" lang="${other.lang}" title="${escapeHtml(words.switchHint)}">${escapeHtml(words.otherLanguage)}</a></div>`;

function page(lang, { rules, messages, schema, helperSource, links }) {
  const words = PAGE_WORDS[lang];
  const other = lang === 'en' ? 'ar' : 'en';
  const sections = [
    folderSection(words),
    infoSection(words, schema),
    messagesSection(words, messages),
    helperSection(words, helperSource),
    `<section id="rules">${heading('rules', words.rulesTitle)}<p>${escapeHtml(words.rulesIntro)}</p>${rules.rules.map((rule) => ruleBlock(words, rule)).join('\n')}</section>`,
    checksSection(words, rules),
  ];
  const nav = [
    ['folder', words.folderTitle, 'folder'],
    ['info', words.infoTitle, 'info'],
    ['messages', words.messagesTitle, 'messages'],
    ['helper', words.helperTitle, 'helper'],
    ['rules', words.rulesTitle, 'rules'],
    ['checks', words.checksTitle, 'places'],
  ];
  const style = baseStyle({ fonts: '../fonts/', art: '../art/' }) + RULEBOOK_STYLE;
  return `${head(words, words.pageTitle, style)}
<body>
${iconSprite(['astrolabe', 'folder', 'info', 'messages', 'helper', 'rules', 'places', 'frame', 'checks', 'reviewer', 'chevron'])}
<header class="band band-page"><div class="wrap">
${top(words, { home: links.start[lang], homeHint: words.markHint, other: { href: `${other}.html`, lang: other } })}
<h1>${escapeHtml(words.pageTitle)}</h1>
<p class="version">${escapeHtml(words.rulesVersion)}: ${rules.rulesVersion}</p>
</div></header>
<div class="layout">
<nav class="toc" aria-label="${escapeHtml(words.contents)}"><strong>${escapeHtml(words.contents)}</strong><ol>${nav.map(([id, title, name]) => `<li><a href="#${id}">${icon(name)}${escapeHtml(title)}</a></li>`).join('')}</ol></nav>
<main>
<p class="lede">${escapeHtml(words.intro)}</p>
<section class="next" aria-labelledby="next"><h2 id="next">${escapeHtml(words.links)}</h2>
<ul>
<li><a class="next-link" href="${escapeHtml(links.testPage)}">${escapeHtml(words.testPageLink)}</a></li>
<li><a class="next-link" href="${escapeHtml(START_LINKS.guide)}">${escapeHtml(words.starterGuideLink)}</a></li>
<li><a class="next-link" href="${escapeHtml(START_LINKS.examples)}">${escapeHtml(words.examplesLink)}</a></li>
<li class="soon">${escapeHtml(words.partsComing)}</li>
</ul>
<figure class="shot"><a href="${escapeHtml(links.testPage)}" class="shot-link" tabindex="-1">${screenshot(words, '../art/', { lazy: false })}</a></figure>
</section>
${sections.join('\n')}
</main>
</div>
</body>
</html>
`;
}

function startPage(lang) {
  const words = PAGE_WORDS[lang];
  const other = lang === 'en' ? 'ar' : 'en';
  const fileOf = (language) => (language === 'en' ? 'index.html' : 'ar.html');
  const local = { rulebook: `rulebook/pages/${lang}.html`, testPage: 'test-page/index.html' };
  const linkItem = (key, iconName) => {
    const [title, text] = words.startLinks[key];
    const href = local[key] ?? START_LINKS[key];
    const where = local[key] ? '' : `<p class="where">${escapeHtml(href.replace(/^https:\/\//, '').replace(/\/$/, ''))}</p>`;
    return `<li><span class="link-icon">${icon(iconName)}</span><div><a href="${escapeHtml(href)}">${escapeHtml(title)}</a><p>${escapeHtml(text)}</p>${where}</div></li>`;
  };
  const stepIcons = ['folder', 'pointer', 'checks', 'store', 'astrolabe'];
  const steps = words.pathSteps
    .map(([title, text], index) => `<li><span class="node">${icon(stepIcons[index])}</span><h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p></li>`)
    .join('');
  const style = baseStyle({ fonts: 'rulebook/fonts/', art: 'rulebook/art/' }) + START_STYLE;
  return `${head(words, words.startTitle, style)}
<body>
${iconSprite(['astrolabe', 'folder', 'pointer', 'checks', 'store', 'guide', 'starter', 'examples', 'rules', 'frame'])}
<header class="band band-hero"><div class="wrap">
${top(words, { home: START_LINKS.home, other: { href: fileOf(other), lang: other } })}
<div class="hero">
<h1>${escapeHtml(words.startTitle)}</h1>
<p>${escapeHtml(words.startIntro)}</p>
<p class="actions"><a class="button button-primary" href="${START_LINKS.guide}">${escapeHtml(words.startGuideButton)}</a><a class="button button-quiet" href="${local.testPage}">${escapeHtml(words.startTestButton)}</a></p>
</div>
</div></header>
<main>
<section class="path wrap" aria-labelledby="path"><h2 id="path">${escapeHtml(words.pathTitle)}</h2><ol class="steps">${steps}</ol></section>
<div class="go wrap">
<section class="group" aria-labelledby="make"><h2 id="make">${escapeHtml(words.groupMake)}</h2><ul class="links">${linkItem('guide', 'guide')}${linkItem('starter', 'starter')}${linkItem('examples', 'examples')}</ul></section>
<section class="group" aria-labelledby="check"><h2 id="check">${escapeHtml(words.groupCheck)}</h2><div class="with-shot"><ul class="links">${linkItem('rulebook', 'rules')}${linkItem('testPage', 'frame')}</ul><figure class="shot"><a href="${local.testPage}" class="shot-link" tabindex="-1">${screenshot(words, 'rulebook/art/', { lazy: true })}</a></figure></div></section>
<section class="group" aria-labelledby="send"><h2 id="send">${escapeHtml(words.groupSend)}</h2><ul class="links">${linkItem('repo', 'store')}</ul></section>
</div>
</main>
<footer class="wrap"><div class="foot group-line"><span>${escapeHtml(words.madeBy)}</span><a href="${START_LINKS.home}">fnx.tools</a></div></footer>
</body>
</html>
`;
}

/** Builds both pages from the three source lists and the helper's text. Returns { en, ar } as HTML strings. */
export function buildPages({
  rules,
  messages,
  schema,
  helperSource,
  links = { testPage: '../../test-page/index.html', start: { en: '../../index.html', ar: '../../ar.html' } },
}) {
  const sources = { rules, messages, schema, helperSource, links };
  return { en: page('en', sources), ar: page('ar', sources) };
}

/** The site's start page in both languages, for the root of the site: { 'index.html': English, 'ar.html': Arabic }. */
export function buildStartPages() {
  return { 'index.html': startPage('en'), 'ar.html': startPage('ar') };
}

function main() {
  const here = import.meta.dirname;
  const read = (path) => readFileSync(join(here, path), 'utf8');
  const pages = buildPages({
    rules: JSON.parse(read('rules.json')),
    messages: JSON.parse(read('messages.json')),
    schema: JSON.parse(read('widget.schema.json')),
    helperSource: read('../helper/fnx-widget.js'),
  });
  mkdirSync(join(here, 'pages'), { recursive: true });
  for (const [lang, html] of Object.entries(pages)) writeFileSync(join(here, 'pages', `${lang}.html`), html, 'utf8');
}

if (process.argv[1] === import.meta.filename) main();
