# The rulebook

The rules every store widget must pass (`rules.json`, with its `rulesVersion`), the info-file description (`widget.schema.json`), the description of the built file's first line (`built-file.schema.json`) and the message list (`messages.json`). The checks, the test page and the two rulebook pages all read these files.

## Where it is published

GitHub Pages of this repo serves one site, from the `gh-pages` branch, at `https://fnx-tech.github.io/fnx-home-widgets/`. These addresses do not change with a release:

1. Rulebook, English: `https://fnx-tech.github.io/fnx-home-widgets/rulebook/pages/en.html`
2. Rulebook, Arabic: `https://fnx-tech.github.io/fnx-home-widgets/rulebook/pages/ar.html`
3. Test page: `https://fnx-tech.github.io/fnx-home-widgets/test-page/index.html`. It opens a built widget from a link: add `?link=<address of the built file>` to the address.
4. The helper's copy-text: `https://fnx-tech.github.io/fnx-home-widgets/helper/fnx-widget.js`
5. A pull request's preview: `https://fnx-tech.github.io/fnx-home-widgets/preview/<pull request number>/widget.js`, removed when the pull request closes.

The site workflow (`.github/workflows/pages.yml`) replaces only `test-page/`, `checker/`, `rulebook/` and `helper/` on that branch; the preview workflow (`.github/workflows/preview.yml`) writes only `preview/<number>/`. Neither touches the other's folders.

The info file's optional `"react": true` makes the test page, the homepage and the store's load run put the shared React file (`sharedReact` in `rules.json`: its address and sha256) into the widget's frame as a script of its own, after the frame loader and before the widget's code. The test page reads the repository's copy `helper/react-19.3.js` from its own site, the load run reads it from disk (`fnx.tools` serves the same file to the homepage); each refuses it when its sha256 differs; the frame's browser rule is unchanged, and a widget without the field gets no React.

The two pages are built from the files above by `npm run build:pages`; the site build builds them again, so a stale page never reaches the site.
