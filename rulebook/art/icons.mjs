// Line icons drawn on a 24 by 24 grid with one stroke width, coloured by the text around them (currentColor).
// The test page (test-page/index.html) copies the ones it shows by hand, because it is a static file.
export const ICONS = {
  folder: '<path d="M3 7v11a1.5 1.5 0 0 0 1.5 1.5h15A1.5 1.5 0 0 0 21 18V9a1.5 1.5 0 0 0-1.5-1.5H11.5L9.5 5H4.5A1.5 1.5 0 0 0 3 6.5z"/>',
  pointer:
    '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5"/><path d="M8.5 15h6.5M12.5 12.5 15 15l-2.5 2.5"/>',
  checks: '<circle cx="12" cy="12" r="8.5"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>',
  store:
    '<rect x="3.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="4.5" rx="1.2"/><rect x="13.5" y="11" width="7" height="9.5" rx="1.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/>',
  astrolabe:
    '<path d="M2.5 18.5h19"/><path d="M5 18.5a7 7 0 0 1 14 0"/><path d="M8.2 18.5a3.8 3.8 0 0 1 7.6 0"/><path d="M12 11.5V9.5M7 13.5 5.6 12.1M17 13.5l1.4-1.4"/><circle cx="12" cy="5" r=".9"/>',
  info: '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5"/><path d="M8.5 12h7M8.5 15.5h7M8.5 8.5H11"/>',
  messages: '<path d="M4 8.5h15.5M16 5l3.5 3.5L16 12"/><path d="M20 15.5H4.5M8 12l-3.5 3.5L8 19"/>',
  helper:
    '<rect x="8.5" y="8.5" width="12" height="12" rx="1.5"/><path d="M15.5 8.5v-3A1.5 1.5 0 0 0 14 4H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3"/>',
  rules: '<path d="M10.5 6.5H20M10.5 12H20M10.5 17.5H20"/><path d="m4 6.6 1.3 1.3L7.6 5.4M4 12.1l1.3 1.3 2.3-2.5M4 17.6l1.3 1.3 2.3-2.5"/>',
  places: '<path d="M12 3v18"/><path d="M12 5h6l2.2 2.5L18 10h-6M12 12.5H6l-2.2 2.5L6 17.5h6"/>',
  frame: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8.5h18"/><rect x="6.5" y="11.5" width="5.5" height="5.5" rx="1"/>',
  reviewer: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  guide: '<path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5z"/><path d="M12 6.5v13"/>',
  starter: '<path d="M12 21v-8"/><path d="M12 13c0-4 3-6.5 7.5-6.5 0 4.5-3 6.5-7.5 6.5zM12 16c0-3.2-2.5-5.5-6.5-5.5 0 3.7 2.5 5.5 6.5 5.5z"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  examples: '<path d="m12 3.5 9 4.5-9 4.5L3 8z"/><path d="m3 12 9 4.5 9-4.5M3 16l9 4.5 9-4.5"/>',
};

/** One `<symbol>` per named icon, in a hidden sprite placed once at the top of the body. */
export function iconSprite(names) {
  const symbols = names.map((name) => `<symbol id="i-${name}" viewBox="0 0 24 24">${ICONS[name]}</symbol>`).join('');
  return `<svg class="sprite" aria-hidden="true" focusable="false"><defs>${symbols}</defs></svg>`;
}

/** A decorative icon from the sprite: hidden from screen readers, because the text beside it says the same. */
export const icon = (name) => `<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
