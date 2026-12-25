# fnx-widget.js

An optional helper for widget authors. It wraps the messages in `rulebook/messages.json`, so you write "when the settings arrive, do this" and "save these settings" instead of raw message code.

Copy `fnx-widget.js` into your widget's source and include it in your build. The folder also holds `react-19.3.js`, the shared React file the test page and the load run use for a widget with `"react": true`; it is not part of your widget. Do not load `fnx-widget.js` from an address: the frame blocks every address the widget did not declare. It is plain JavaScript, no framework, and under 4,000 bytes compressed.

```js
fnxWidget.start({
  settings: (settings) => render(settings),
  size: ({ size, w, h }) => layout(w, h),
  language: ({ code, direction }) => setLanguage(code, direction),
  theme: ({ mode, variables }) => setTheme(mode),
});

fnxWidget.save({ ...currentSettings, unit: 'celsius' });
```

1. `start(functions)` registers your functions, then tells the frame the widget is ready. Pass any of `settings`, `size`, `language`, `theme`. A value that arrived before you registered its function is delivered at once.
2. `save(settings)` sends the whole new settings object, not only what changed. At most 64 KB. A save before the first settings message is still sent.
3. `fnxWidget.latest` holds the latest value of each message received.
4. A message whose type is not in the list, or that does not come from the frame, is ignored.

You may skip the helper and send the messages by hand; the rulebook lists them.
