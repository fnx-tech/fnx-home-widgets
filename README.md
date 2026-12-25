# fnx-home-widgets

The widget store of [fnx.tools](https://fnx.tools). This repo holds one small pointer file per widget, the lists that say which version is Stable and which widgets are withdrawn, the rulebook, the online test page, and the checks that run on every pull request. The widgets' code stays in their authors' own repos. The store's files are served at https://fnx.tools/widgets/.

## Keeping widget data in a Fenix Space

A widget that keeps its data in a Fenix Space asks for one through the "Ask for Fenix storage" issue form (Issues, New issue). The issue is public: put no password, key or email address in it. A Fenix reviewer makes the Space and its empty list, opens it for reading, and answers in the issue with the Space's address and how you get your login. The login and the read key are never written in the issue. The guide is https://fnx.tools/learn/fenix-storage/.

## Adding a widget

1. Build your widget in your own public GitHub repo. Start from the starter guide: https://fnx.tools/learn/first-widget/.
2. Open a pull request here that adds one file, `widgets/<id>.json`. The id is lowercase letters, digits and hyphens, at most 40 characters. The file holds three things:
   1. `repo`: your repo, as `owner/name`. The owner must be you (the pull request author).
   2. `commit`: the full commit id, 40 letters and digits. Never a branch or a tag.
   3. `folder`: the folder inside your repo, only when the widget is not at the top.
3. The checks build that exact commit, run the rules, and write one comment on the pull request with the result, the size and a preview link. A failing check says what to fix. Fix it in your repo, copy the new commit id into the pointer and push again.
4. A pull request that changes only your own pointer and passes every check, and is not a draft, merges by itself. The widget is then live as Beta within a day.

Store widgets are MIT: the pinned commit must carry a `LICENSE` that is the MIT text. This repo is MIT too.

## The two tiers

1. Beta: the newest merged version of every widget. Visitors see it only when they turn on "Show Beta widgets".
2. Stable: the one version listed for the widget in `stable.json`. A reviewer adds that line after ticking `STABLE-REVIEW.md`. A Fenix reviewer reviews and merges Stable. Nothing is rebuilt when a version becomes Stable.

Stable and Beta can differ: a widget can be Stable at 1.0.0 and Beta at 2.0.0 at once. Old versions stay on the hosting.

## Withdrawing a widget

A widget, or one version of it, is withdrawn by a line in `withdraw.json`. Every homepage that has it removes it at its next update check, and the store stops offering it. It is withdrawn by a pull request that only a person merges. When the pinned commit no longer exists in the author's repo, the daily check opens an issue with the change to make. A withdrawn id stays withdrawn.

## Setting up to work on this repo

1. Node 22, 22.12 or newer (`.nvmrc`; vitest sets that floor).
2. `npm install` (installs Biome, vitest, ajv, yaml and Playwright).
3. `npx playwright install chromium`: only for scripts that open a widget in a browser (`scripts/lib/loadrun.mjs`). CI installs `playwright@1.66.1` the same way; `npm test` does not need the browser.
4. `npm test`: all tests. `npm run lint`: Biome.
5. `npm run check:widget -- <args>`: the widget checker (`checker/cli.mjs`) on a widget folder.
6. `npm run build:pages`: builds the rulebook pages (`rulebook/build-pages.mjs`).
7. `scripts/proof/` holds maintainer-only browser proofs. They need the maintainers' shared browser and skip with a message on any other machine.

## Files

1. `widgets/<id>.json`: the pointers. The folder appears with the first accepted pull request. Example, `widgets/exam-calendar.json`:

```json
{
  "repo": "some-author/exam-calendar",
  "commit": "0123456789abcdef0123456789abcdef01234567",
  "folder": "widget"
}
```

2. `stable.json`: an object from widget id to the one version that is Stable. Starts as `{}`.
3. `withdraw.json`: the list of withdrawn widgets. Starts as `[]`.
4. `CODEOWNERS`: the store's owner owns everything. `/widgets/` has no owner, so a pointer file needs no review.
5. `STABLE-REVIEW.md`: the Stable review checklist.
6. `collections.json`: the store's collections. `reserved-ids.json` (the homepage's own cards) and `sample-ids.json` (the starter and the examples): the ids no author may take.
7. `helper/`: the widget helper script (`fnx-widget.js`).
8. `checker/`: the widget checker the pull request checks and `check:widget` run.
9. `test-page/`: the online test page.
10. `scripts/`: what the workflows run, plus `scripts/proof/` (maintainer-only).
11. `daily/`: the daily upload (see below).
12. `rulebook/`: the rules (`rules.json`), the info-file description (`widget.schema.json`), the description of the built file's first line (`built-file.schema.json`) and the message list (`messages.json`). Everything else reads these.

## The daily upload

`daily/upload.mjs` runs once a day on the store's own machine. It checks every file of the `store` branch against `store.json` (`daily/verify.mjs`) and sends them to the store's address, https://fnx.tools/widgets/, over FTPS. It never builds or runs a widget, and it stops before sending anything when a listed file is missing, differs from `store.json`, is not a regular file or is larger than twice the size limit in `rulebook/rules.json`. A new widget is therefore live as Beta within a day of its pull request merging.
