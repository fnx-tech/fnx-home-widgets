# Stable review checklist

A reviewer ticks every line, in the review of every request to make a widget Stable. One request names one widget id and one version. Stable means that exact version, built from the exact commit the pointer file names.

1. [ ] The code is read: it reads no data it should not touch, and it makes no hidden network calls.
2. [ ] Every address in `widget.json` is needed, and the widget's `README.md` explains each one (what it contacts and why).
3. [ ] The words read well in English and in Arabic. The Arabic is written by meaning, in the term an Arabic institution would print on that screen, not word by word.
4. [ ] Right-to-left works: in Arabic the widget lays out right to left.
5. [ ] It works offline after the first load.
6. [ ] The `LICENSE` is MIT.
7. [ ] The lock file is present when the widget installs packages.
8. [ ] The size shown in the pull request comment is within the limit (500,000 bytes compressed).
9. [ ] `npm audit` is shown in the pull request comment and has no critical problem.
10. [ ] The checks passed on the exact commit being made Stable.
11. [ ] The author's name is as it will show in the store.

After the ticks, the reviewer adds one line to `stable.json`: the widget id and the version. Nothing is rebuilt.
