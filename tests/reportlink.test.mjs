import { describe, expect, it } from 'vitest';
import { REPORT_FIELDS, REPORT_TEMPLATE, reportLink } from '../scripts/lib/reportlink.mjs';

describe('report link', () => {
  it('carries the id and version as the form field ids', () => {
    const url = new URL(reportLink({ id: 'clock', version: '1.2.0' }));
    expect(url.origin + url.pathname).toBe('https://github.com/fnx-tech/fnx-home-widgets/issues/new');
    expect(url.searchParams.get('template')).toBe(REPORT_TEMPLATE);
    expect(url.searchParams.get(REPORT_FIELDS.id)).toBe('clock');
    expect(url.searchParams.get(REPORT_FIELDS.version)).toBe('1.2.0');
  });

  it('uses the version it is given, not a newer one', () => {
    expect(new URL(reportLink({ id: 'clock', version: '1.0.0' })).searchParams.get('version')).toBe('1.0.0');
  });

  it('refuses an id or version that is not well formed', () => {
    expect(() => reportLink({ id: 'Clock', version: '1.0.0' })).toThrow(/widget id/);
    expect(() => reportLink({ id: 'a&b=c', version: '1.0.0' })).toThrow(/widget id/);
    expect(() => reportLink({ id: 'clock', version: '1.0' })).toThrow(/version/);
    expect(() => reportLink({ id: 'clock', version: undefined })).toThrow(/version/);
  });
});
