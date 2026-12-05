export type ReportEvidenceQuery = Record<string, string | string[] | undefined>;

/** A point link only selects within the scan the dashboard is already authorized to load. */
export function reportEvidenceQuery(query: ReportEvidenceQuery = {}) {
  return {
    // Ignore ambiguous, malformed or oversized query values. The dashboard checks scan membership.
    initialPin: typeof query.pin === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(query.pin) ? query.pin : null,
    initialTab: query.tab === 'evidence' ? 'evidence' as const : 'overview' as const,
  };
}
