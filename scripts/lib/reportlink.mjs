const REPO = 'fnx-tech/fnx-home-widgets';
const ID = /^[a-z0-9-]{1,40}$/;
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

export const REPORT_TEMPLATE = 'report-widget.yml';

// The ids of the fields in .github/ISSUE_TEMPLATE/report-widget.yml; GitHub fills a form field from the address parameter of the same name.
export const REPORT_FIELDS = { id: 'widget-id', version: 'version' };

/**
 * The address that opens the "Report this widget" form with the widget id and the version the visitor runs already filled in.
 * Throws when either is not a well-formed id or version, so a bad value never reaches the address.
 */
export function reportLink({ id, version }) {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error('reportLink: the widget id must use only lowercase letters, digits and hyphens.');
  if (typeof version !== 'string' || !VERSION.test(version)) throw new Error('reportLink: the version must be three whole numbers joined by dots.');
  const query = new URLSearchParams({ template: REPORT_TEMPLATE, [REPORT_FIELDS.id]: id, [REPORT_FIELDS.version]: version });
  return `https://github.com/${REPO}/issues/new?${query.toString()}`;
}
