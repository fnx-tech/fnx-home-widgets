import { runRules } from './rules.mjs';

/** "182 KB of 500 KB": a kilobyte is 1,000 bytes, rounded up so a failure never reads as the limit itself. */
export const sizeLine = (bytes, limit) => `${Math.ceil(bytes / 1000)} KB of ${Math.ceil(limit / 1000)} KB`;

/**
 * Size: the built file plus everything else the widget downloaded while opening, compressed, except the shared React file.
 * `entry` is { bytes } read by the trusted job; `downloads` is [{ address, bytes }] from the load run. Without an entry nothing is measured and the check fails.
 */
export async function checkSize({ entry, downloads = [] }, book) {
  const { findings, size } = await runRules({ entry, downloads }, ['WR-06'], book);
  if (size.bytes === null) return { ok: false, bytes: null, limit: size.limit, line: null, findings };
  return {
    ok: findings.every((finding) => finding.level !== 'fail'),
    bytes: size.bytes,
    limit: size.limit,
    line: sizeLine(size.bytes, size.limit),
    findings,
  };
}
