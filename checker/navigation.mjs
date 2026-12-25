import { withoutEmbedded } from './embedded.mjs';

// Code that sends the frame (and what it knows) to another address without a request the frame's policy can see.
const NAVIGATION = [
  [
    'a location assignment',
    /(?:^|[^\w$.])(?:(?:window|self|top|parent|globalThis|document)\s*\.\s*)?location\s*(?:\.\s*(?:href|protocol|host|hostname|port|pathname|search)\s*)?=(?!=)/,
  ],
  ['location.assign or location.replace', /location\s*\.\s*(?:assign|replace)\s*\(/],
  ['window.open', /(?:window|self|top|parent|globalThis)\s*(?:\.\s*open|\[\s*["']open["']\s*\])\s*\(/],
  ['a meta refresh', /http-equiv["']?\s*[,=:]?\s*["']?refresh/i],
  ['a form submit', /\.\s*(?:submit|requestSubmit)\s*\(/],
  ['a link to an outside address', /href["']?\s*[=:,]\s*["'`]\s*(?:https?:)?\/\//i],
];

const PREFETCH = /dns-prefetch|preconnect/i;

/** What the built code does to leave the frame or to open a connection ahead of time: `{ navigates: [text], prefetches: boolean }`. */
export function scanCode(bytes) {
  const text = withoutEmbedded(new TextDecoder().decode(bytes));
  return {
    navigates: NAVIGATION.filter(([, pattern]) => pattern.test(text)).map(([name]) => name),
    prefetches: PREFETCH.test(text),
  };
}
