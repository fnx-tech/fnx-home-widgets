import { MARKER } from './comment.mjs';

const API = 'https://api.github.com';

/**
 * Puts `text` in the named section of a comment body: replaces the section when it is there, otherwise appends it.
 * A section is fenced by two hidden lines, so one run of a job never stacks a second copy.
 */
export function setSection(body, name, text) {
  const start = `<!-- fnx-section:${name}:start -->`;
  const end = `<!-- fnx-section:${name}:end -->`;
  const block = `${start}\n${text.trimEnd()}\n${end}`;
  const from = body.indexOf(start);
  const to = body.indexOf(end);
  if (from !== -1 && to > from) return `${body.slice(0, from)}${block}${body.slice(to + end.length)}`;
  return `${body.trimEnd()}\n\n${block}\n`;
}

const headersFor = (token) => ({ authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' });

/**
 * Edits the one comment the checks wrote (found by its marker, written by the Actions bot); creates a bare one when it is missing.
 * `change(body)` gets the current body, or just the marker when there is no comment yet, and returns the new body.
 */
export async function editComment({ repo, number, token, change, fetchImpl = fetch }) {
  const headers = headersFor(token);
  let existing = null;
  for (let page = 1; page <= 10 && !existing; page++) {
    const res = await fetchImpl(`${API}/repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`Listing comments failed (${res.status}).`);
    const comments = await res.json();
    existing = comments.find((comment) => comment.user?.login === 'github-actions[bot]' && String(comment.body).includes(MARKER)) ?? null;
    if (comments.length < 100) break;
  }
  const body = change(existing ? String(existing.body) : `${MARKER}\n`);
  const url = existing ? `${API}/repos/${repo}/issues/comments/${existing.id}` : `${API}/repos/${repo}/issues/${number}/comments`;
  const res = await fetchImpl(url, {
    method: existing ? 'PATCH' : 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error(`Writing the comment failed (${res.status}).`);
}
