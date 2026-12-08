import type { OfficeAdvancedSnapshot } from './officeAdvancedSpecialists';
import { advancedMetric, advancedReportBase, advancedScanAnalysis, cellText, finishAdvancedReport, nonnegative, numeric, proportion, rounded, show, unique } from './officeAdvancedReport';
import { officeReportingChange, officeReportingSourceHasReadings } from './officeReporting';
import type { OfficeSpecialistMetric, OfficeSpecialistReport, OfficeSpecialistTable } from './officeSpecialistTypes';

const sourceMetric = (snapshot: OfficeAdvancedSnapshot, id: string): OfficeSpecialistMetric | undefined => snapshot.performance?.metrics.find(metric => metric.id === id);
const sourceTable = (snapshot: OfficeAdvancedSnapshot, id: string): OfficeSpecialistTable | undefined => snapshot.performance?.tables.find(table => table.id === id);
const allSourceIds = (report: OfficeSpecialistReport) => report.sources.map(source => source.id);
const allowedMetric = (snapshot: OfficeAdvancedSnapshot, metric: OfficeSpecialistMetric): boolean => metric.sourceIds.every(id => snapshot.performance?.sources.some(source => source.id === id && ['available', 'partial'].includes(source.status)));
const deltaLabel = (metric: OfficeSpecialistMetric): string => metric.unit === 'percent' ? 'percentage points' : metric.unit === 'position' ? 'positions; lower is better' : metric.unit;

type DailyDefinition = { table: string; key: string; previous: string; label: string };
const dailyDefinitions: DailyDefinition[] = [
  { table: 'gsc-daily', key: 'clicks', previous: 'previousClicks', label: 'Search Console clicks' },
  { table: 'gsc-daily', key: 'impressions', previous: 'previousImpressions', label: 'Search Console impressions' },
  { table: 'ga4-daily', key: 'sessions', previous: 'previousSessions', label: 'Analytics sessions' },
  { table: 'ga4-daily', key: 'engaged', previous: 'previousEngaged', label: 'Analytics engaged sessions' },
  { table: 'ga4-daily', key: 'keyEvents', previous: 'previousKeyEvents', label: 'Analytics key-event occurrences' },
  { table: 'gbp-daily', key: 'calls', previous: 'previousCalls', label: 'Listing call interactions' },
  { table: 'gbp-daily', key: 'websiteClicks', previous: 'previousWebsiteClicks', label: 'Listing website interactions' },
];

export function buildOfficeDataScienceReport(snapshot: OfficeAdvancedSnapshot): OfficeSpecialistReport {
  const performance = snapshot.performance!;
  const report = advancedReportBase(snapshot, 'Measurement quality and performance analysis');
  const metrics = performance.metrics.filter(metric => allowedMetric(snapshot, metric));
  const comparable = metrics.filter(metric => metric.value !== null && metric.previous !== null);
  const usable = performance.sources.filter(source => officeReportingSourceHasReadings(performance, source));
  report.metrics = [
    advancedMetric('data.usableSources', 'Source sections with usable readings', usable.length, null, 'count', `${usable.length}/${performance.sources.length} source sections returned at least one non-null current measurement. Observed zeros count; empty partial sections do not. Partial sources retain their warnings.`, performance.sources.map(source => source.id)),
    advancedMetric('data.comparableMetrics', 'Metrics with a recorded prior value', comparable.length, null, 'count', 'Each metric is compared only with its own recorded prior value. Different sources are never pooled into leads or a single conversion total.', performance.sources.map(source => source.id)),
    ...metrics.filter(metric => ['gsc.clicks', 'gsc.impressions', 'gsc.ctr', 'ga4.sessions', 'ga4.engagedSessions', 'ga4.keyEvents', 'gbp.calls', 'gbp.websiteClicks'].includes(metric.id)).slice(0, 8),
  ];
  report.tables.push({ id: 'data-source-quality', title: 'Source coverage and comparability',
    columns: [{ key: 'source', label: 'Source' }, { key: 'status', label: 'Coverage' }, { key: 'scope', label: 'Selected population' }, { key: 'current', label: 'Observed metrics' }, { key: 'paired', label: 'With prior value' }, { key: 'caution', label: 'Interpretation' }],
    rows: performance.sources.map(source => ({ source: source.label, status: source.status.replace(/_/g, ' '), scope: source.scope ?? 'Scope described in source ledger',
      current: metrics.filter(metric => metric.sourceIds.includes(source.id) && metric.value !== null).length,
      paired: comparable.filter(metric => metric.sourceIds.includes(source.id)).length,
      caution: source.status === 'available' ? 'Usable source; population and measurement definitions still differ across systems.' : source.note })),
    sourceIds: performance.sources.map(source => source.id) });
  report.tables.push({ id: 'data-performance-changes', title: 'Independent changes by measurement',
    note: 'Absolute and relative changes are descriptive. A zero or missing baseline has no defined relative growth rate. Rate changes use percentage points; position changes retain their own units.',
    columns: [{ key: 'metric', label: 'Measurement' }, { key: 'current', label: 'Current' }, { key: 'previous', label: 'Prior' }, { key: 'change', label: 'Absolute change' }, { key: 'unit', label: 'Change unit' }, { key: 'relative', label: 'Relative change %' }, { key: 'coverage', label: 'Comparability' }],
    rows: metrics.slice(0, 40).map(metric => {
      const change = officeReportingChange(metric.value, metric.previous);
      return { metric: metric.label, current: metric.value, previous: metric.previous, change: change.absolute, unit: deltaLabel(metric),
        relative: metric.unit === 'count' || metric.unit === 'number' ? change.percent : null,
        coverage: change.absolute === null ? 'A current or prior observation is unavailable.' : metric.previous === 0 ? 'Observed zero baseline; relative growth withheld.' : 'Recorded values for equal-length periods; no causal attribution.' };
    }), sourceIds: unique(metrics.flatMap(metric => metric.sourceIds)).length ? unique(metrics.flatMap(metric => metric.sourceIds)) : allSourceIds(report) });

  const drivers: Record<string, string | number | null>[] = [];
  const driverSources: string[] = [];
  for (const [tableId, dimension, key, metricId] of [
    ['gsc-queries', 'Search query', 'query', 'gsc.clicks'], ['gsc-pages', 'Search landing page', 'page', 'gsc.clicks'],
    ['ga4-channels', 'Traffic channel', 'name', 'ga4.sessions'], ['ga4-pages', 'Analytics landing page', 'name', 'ga4.sessions'],
  ]) {
    const table = sourceTable(snapshot, tableId);
    if (!table) continue;
    const field = tableId.startsWith('gsc') ? 'clicks' : 'sessions';
    const total = sourceMetric(snapshot, metricId)?.value ?? null;
    const rows = table.rows.map(row => ({ row, now: nonnegative(row[field]), before: nonnegative(row.previous) }))
      .filter(row => row.now !== null)
      .sort((a, b) => Math.abs((b.now ?? 0) - (b.before ?? b.now ?? 0)) - Math.abs((a.now ?? 0) - (a.before ?? a.now ?? 0)) || (b.now! - a.now!)).slice(0, 8);
    for (const { row, now, before } of rows) drivers.push({ dimension, segment: cellText(row[key]), measurement: field, current: now, previous: before,
      change: officeReportingChange(now, before).absolute, share: total !== null && total > 0 && now! <= total ? proportion(now!, total) : null,
      interpretation: before === null ? 'Prior segment not returned; change unknown.' : 'Observed segment movement; bounded rows do not reconcile the total or identify its cause.' });
    driverSources.push(...table.sourceIds);
  }
  if (drivers.length) report.tables.push({ id: 'data-recorded-drivers', title: 'Segments associated with recorded movement',
    note: 'Queries, pages and channels are separate breakdowns. Their rows overlap across tables and must not be added together. Top returned rows cannot establish exhaustive attribution.',
    columns: [{ key: 'dimension', label: 'Breakdown' }, { key: 'segment', label: 'Recorded segment' }, { key: 'measurement', label: 'Measurement' }, { key: 'current', label: 'Current' }, { key: 'previous', label: 'Prior' }, { key: 'change', label: 'Change' }, { key: 'share', label: 'Share of source total %' }, { key: 'interpretation', label: 'Evidence limit' }], rows: drivers, sourceIds: unique(driverSources) });

  const dailyRows: Record<string, string | number | null>[] = [];
  const dailySources: string[] = [];
  for (const definition of dailyDefinitions) {
    const table = sourceTable(snapshot, definition.table);
    if (!table) continue;
    const values = table.rows.map(row => nonnegative(row[definition.key])).filter((value): value is number => value !== null);
    const paired = table.rows.filter(row => nonnegative(row[definition.key]) !== null && nonnegative(row[definition.previous]) !== null && typeof row.previousDate === 'string');
    const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    const pairedChange = paired.length ? paired.reduce((sum, row) => sum + (row[definition.key] as number) - (row[definition.previous] as number), 0) / paired.length : null;
    dailyRows.push({ metric: definition.label, expected: performance.period.days, observed: values.length, paired: paired.length,
      mean: mean === null ? null : rounded(mean), minimum: values.length ? Math.min(...values) : null, maximum: values.length ? Math.max(...values) : null,
      pairedChange: pairedChange === null ? null : rounded(pairedChange),
      interpretation: values.length < performance.period.days ? 'Incomplete daily series; descriptive statistics use observed days only.' : 'Complete recorded daily series; adjacent days are not independent experimental samples.' });
    dailySources.push(...table.sourceIds);
  }
  if (dailyRows.length) report.tables.push({ id: 'data-daily-variation', title: 'Observed daily variation and missingness',
    note: 'Daily means describe returned dates, not a model forecast. Paired mean change uses only calendar-offset days observed in both equal-length periods. Reporting timezones may differ across systems.',
    columns: [{ key: 'metric', label: 'Measurement' }, { key: 'expected', label: 'Expected days' }, { key: 'observed', label: 'Observed days' }, { key: 'paired', label: 'Paired days' }, { key: 'mean', label: 'Observed daily mean' }, { key: 'minimum', label: 'Minimum' }, { key: 'maximum', label: 'Maximum' }, { key: 'pairedChange', label: 'Mean paired change' }, { key: 'interpretation', label: 'Uncertainty' }], rows: dailyRows, sourceIds: unique(dailySources) });

  for (const source of usable) {
    const changed = comparable.filter(metric => metric.sourceIds.includes(source.id) && metric.value !== metric.previous)
      .sort((a, b) => Math.abs(officeReportingChange(b.value, b.previous).percent ?? 0) - Math.abs(officeReportingChange(a.value, a.previous).percent ?? 0))[0];
    if (!changed) continue;
    const change = officeReportingChange(changed.value, changed.previous);
    report.findings.push({ id: 'data-change-' + source.id, title: changed.label + ': inspect the recorded movement', priority: 'info',
      text: `${show(changed.value)} versus ${show(changed.previous)} in the equal-length prior window; observed change ${show(change.absolute)} ${deltaLabel(changed)}${change.percent !== null && changed.unit === 'count' ? ` (${show(change.percent)}%)` : ''}. These measurements describe this source's selected population.`,
      nextStep: 'Review the segment and coverage tables, then check timing, scope, seasonality and measurement changes before testing an explanation.', sourceIds: changed.sourceIds });
  }
  const missingPrevious = metrics.filter(metric => metric.value !== null && metric.previous === null).length;
  report.findings.push({ id: 'data-uncertainty', title: 'What the evidence can establish', priority: missingPrevious || usable.length < performance.sources.length ? 'medium' : 'info',
    text: `${comparable.length}/${metrics.length} usable metrics have a recorded prior value. ${missingPrevious} current readings have no comparable prior value. The collected aggregates and bounded segments do not establish statistical significance, a causal driver, a forecast, or a common cross-source funnel.`,
    nextStep: 'Preserve the same source scopes and definitions; investigate missing days and tracking changes. Use a preplanned experiment or a longer consistent series for stronger conclusions.', sourceIds: allSourceIds(report) });
  const analysis = advancedScanAnalysis(snapshot);
  if (analysis) {
    report.limitations.push(...analysis.limitations);
    const comparison = analysis.comparison;
    const local = comparison?.compatible ? comparison.metrics.find(metric => metric.key === 'local_top3') : undefined;
    if (local) {
      report.metrics.push(advancedMetric('data.localPairedTop3', 'Local top-3 on matching eligible points', local.afterPercent, local.beforePercent, 'percent', `${local.denominator} matching points. Observed difference ${local.changePercentagePoints} percentage points; this spatial sample is not a randomized experiment.`, ['scan-current', 'scan-baseline']));
      report.findings.push({ id: 'data-paired-local', title: 'Matched local capture comparison', priority: local.changePercentagePoints < 0 ? 'medium' : 'info',
        text: `Top-3 presence changed from ${local.before}/${local.denominator} to ${local.after}/${local.denominator} matching eligible points. Only matching points are used; independent completion totals are not compared.`, nextStep: 'Inspect the paired receipts before proposing an explanation for the movement.',
        sourceIds: ['scan-current', 'scan-baseline'], evidenceIds: report.evidence!.map(pin => pin.id) });
    }
    report.hasGaps ||= analysis.status === 'completed_with_gaps';
  }
  report.hasGaps ||= usable.length < performance.sources.length || missingPrevious > 0 || dailyRows.some(row => numeric(row.observed) && row.observed < performance.period.days);
  report.summary = `${snapshot.subject}: ${usable.length}/${performance.sources.length} source sections returned usable readings; ${comparable.length} measurements have their own prior-period value. ${drivers.length} bounded segment observations and ${dailyRows.length} daily series support the review. Changes remain separate by source and measurement definition.`;
  report.limitations.push('GBP interactions, Search Console clicks, Analytics sessions and key-event occurrences measure different populations and are not added together as leads.',
    'Aggregate before/after differences and top-row driver tables are descriptive associations. No significance test, causal attribution, predictive accuracy or confidence interval is claimed.',
    'A zero baseline is a real observation; relative growth from zero is undefined. Missing values and missing segment rows remain unavailable.',
    'Daily dates follow each source reporting convention; equal calendar windows do not prove identical timezones, users or attribution rules.');
  if (!dailyRows.length) report.limitations.push('No daily series was returned. Variability, seasonal structure and day-level consistency cannot be assessed from aggregate totals alone.');
  return finishAdvancedReport(report);
}

const engagementRate = (engaged: number | null, sessions: number | null): number | null => engaged !== null && sessions !== null && engaged <= sessions ? proportion(engaged, sessions) : null;
const nativeRate = (value: unknown): number | null => numeric(value) && value >= 0 && value <= 100 ? value : null;

export function buildOfficeConversionReport(snapshot: OfficeAdvancedSnapshot): OfficeSpecialistReport {
  const report = advancedReportBase(snapshot, 'Conversion measurement and experiment brief');
  const gaSource = report.sources.find(source => source.id === 'ga4');
  const sessions = sourceMetric(snapshot, 'ga4.sessions');
  const engaged = sourceMetric(snapshot, 'ga4.engagedSessions');
  const keyEvents = sourceMetric(snapshot, 'ga4.keyEvents');
  const sessionRate = sourceMetric(snapshot, 'ga4.sessionKeyEventRate');
  const scopeEngagement = engagementRate(engaged?.value ?? null, sessions?.value ?? null);
  const sourceIds = gaSource ? ['ga4'] : allSourceIds(report);
  report.metrics = [sessions, engaged, keyEvents, sessionRate].filter((metric): metric is OfficeSpecialistMetric => Boolean(metric));
  report.metrics.push(advancedMetric('conversion.engagementRate', 'Engaged sessions / sessions', scopeEngagement,
    engagementRate(engaged?.previous ?? null, sessions?.previous ?? null), 'percent',
    'Engaged-session share is a behavior signal. It is not a lead rate, completion rate, or proof of page quality.', sourceIds));
  const triageRows: Record<string, string | number | null>[] = [];
  for (const [id, dimension] of [['ga4-pages', 'Landing page'], ['ga4-channels', 'Channel']]) {
    const table = sourceTable(snapshot, id);
    if (!table) continue;
    const rows = table.rows.map(row => {
      const count = nonnegative(row.sessions), engagedCount = nonnegative(row.engaged), events = nonnegative(row.keyEvents);
      const rate = engagementRate(engagedCount, count);
      const unengaged = count !== null && engagedCount !== null && engagedCount <= count ? count - engagedCount : null;
      return { dimension, name: cellText(row.name), sessions: count, previousSessions: nonnegative(row.previous), engaged: engagedCount,
        engagement: rate, unengaged, keyEvents: events, eventIntensity: count !== null && count > 0 && events !== null ? rounded(events / count, 3) : null,
        sessionKeyEventRate: nativeRate(row.sessionKeyEventRate), previousSessionKeyEventRate: nativeRate(row.previousSessionKeyEventRate),
        signal: count === null || count === 0 ? 'No session denominator; no rate is inferred.'
          : rate === null ? 'Engagement reading unavailable or internally inconsistent.'
            : scopeEngagement !== null && rate < scopeEngagement ? 'Below the selected-scope engagement share; investigate the traffic and page together.'
              : 'Review alongside intent and event definitions; no external benchmark assumed.' };
    }).sort((a, b) => (b.unengaged ?? -1) - (a.unengaged ?? -1) || (b.sessions ?? -1) - (a.sessions ?? -1)).slice(0, 10);
    triageRows.push(...rows);
    report.tables.push({ id: 'conversion-' + (id === 'ga4-pages' ? 'pages' : 'channels'), title: dimension + ' bottleneck review',
      note: 'Ordered by observed unengaged sessions to guide inspection, not by estimated lost sales. Key-event occurrences can exceed sessions. Only Google’s native session key-event rate is a session-level outcome rate; it follows the property’s configured key events.',
      columns: [{ key: 'name', label: dimension }, { key: 'sessions', label: 'Sessions' }, { key: 'previousSessions', label: 'Prior sessions' }, { key: 'engagement', label: 'Engaged sessions %' }, { key: 'unengaged', label: 'Unengaged sessions' }, { key: 'keyEvents', label: 'Key-event occurrences' }, { key: 'eventIntensity', label: 'Occurrences / session' }, { key: 'sessionKeyEventRate', label: 'Native session key-event rate %' }, { key: 'previousSessionKeyEventRate', label: 'Prior native rate %' }, { key: 'signal', label: 'Inspection signal' }], rows, sourceIds: table.sourceIds });
  }
  const events = sourceTable(snapshot, 'ga4-events');
  if (events) report.tables.push({ id: 'conversion-event-audit', title: 'Key-event definition audit',
    note: 'These are configured event occurrences, not unique leads, people, answered calls or verified sales. Inspect the actual event trigger, deduplication and business outcome before using one as an experiment goal.',
    columns: [{ key: 'event', label: 'Recorded event' }, { key: 'occurrences', label: 'Occurrences' }, { key: 'keyEvents', label: 'Key-event occurrences' }, { key: 'review', label: 'Measurement review' }],
    rows: events.rows.slice(0, 20).map(row => ({ event: cellText(row.name, 200), occurrences: nonnegative(row.count), keyEvents: nonnegative(row.keyEvents),
      review: ['page_view', 'session_start', 'first_visit', 'user_engagement', 'scroll', 'click', 'file_download'].includes(cellText(row.name))
        ? 'Broad interaction event: confirm that this represents the intended business outcome before optimizing it.'
        : 'Verify the event trigger and deduplication; its name alone does not establish a qualified outcome.' })), sourceIds: events.sourceIds });

  const pages = triageRows.filter(row => row.dimension === 'Landing page' && numeric(row.sessions) && row.sessions > 0).slice(0, 3);
  const experiments = pages.map((page, index) => ({
    id: 'E' + (index + 1), scope: cellText(page.name), observation: `${show(page.sessions as number)} sessions; ${show(page.engagement as number | null)}% engaged-session share; ${show(page.sessionKeyEventRate as number | null)}% native session key-event rate.`,
    hypothesis: 'After reviewing the page and search intent, a clearer next-step prompt may improve completion of a verified chosen event. The snapshot does not establish a design defect.',
    treatment: 'Test one reviewed call-to-action or next-step clarification against the existing page; keep channel targeting and other page changes stable.',
    primary: 'Predeclare one verified goal and its session-level rate. Confirm event-specific instrumentation before launch; the all-key-events property rate is contextual only.',
    guardrail: 'Monitor sessions, engagement, page errors and the chosen event’s duplicate/missing recordings by variant and channel.',
    decision: 'Set an allocation, minimum detectable effect, sample requirement and full-week review schedule before starting. Do not declare a winner from these observational counts.',
  }));
  if (!experiments.length) experiments.push({ id: 'E1', scope: gaSource?.scope ?? snapshot.subject, observation: 'No usable landing-page session rows were returned.',
    hypothesis: 'Measurement must be verified before a page treatment can be evaluated.', treatment: 'Select a landing-page scope and validate the chosen event in Analytics before planning a page experiment.',
    primary: 'A verified event-specific session outcome rate with a documented denominator.', guardrail: 'Check missing and duplicate events, consent effects, hostname scope and traffic mix.',
    decision: 'Collect a consistent baseline, then choose the treatment and predeclare a sample-size and review plan.' });
  report.tables.push({ id: 'conversion-experiments', title: 'Measurable experiment backlog',
    note: 'Proposals for human review. No page, campaign, tracking configuration or external profile is changed by this brief.',
    columns: [{ key: 'id', label: 'Experiment' }, { key: 'scope', label: 'Scope' }, { key: 'observation', label: 'Recorded basis' }, { key: 'hypothesis', label: 'Hypothesis to test' }, { key: 'treatment', label: 'Proposed change' }, { key: 'primary', label: 'Primary measurement' }, { key: 'guardrail', label: 'Guardrails' }, { key: 'decision', label: 'Decision rule' }], rows: experiments, sourceIds });
  const focus = pages[0];
  if (focus) report.findings.push({ id: 'conversion-page-focus', title: 'Inspect the highest-volume engagement gap', priority: 'medium',
    text: `${cellText(focus.name)} recorded ${show(focus.sessions as number)} sessions and ${show(focus.unengaged as number | null)} unengaged sessions. This prioritizes a review of intent, page behavior and measurement; it does not measure abandoned leads or prove a design problem.`,
    nextStep: 'Open the page, verify the chosen event and examine its channel mix. Use the experiment backlog to test one reviewed change with a predeclared goal.', sourceIds });
  report.findings.push({ id: 'conversion-definition', title: 'Confirm the outcome before optimizing it', priority: sessionRate?.value === null || !sessionRate ? 'medium' : 'info',
    text: `${show(keyEvents?.value ?? null)} configured key-event occurrences were recorded. Occurrences are not unique converting sessions or verified leads. ${sessionRate?.value !== null && sessionRate ? `Google's native session key-event rate is ${show(sessionRate.value)}%; it describes sessions with any configured key event.` : 'A native session key-event rate was not returned; key events divided by sessions will not be substituted for it.'}`,
    nextStep: 'Agree on one business outcome, verify its trigger and deduplication, and define the event-specific session denominator before evaluating a treatment.', sourceIds });
  report.summary = `${snapshot.subject}: ${show(sessions?.value ?? null)} sessions and ${show(keyEvents?.value ?? null)} recorded key-event occurrences support ${triageRows.filter(row => row.dimension === 'Landing page').length} landing-page and ${triageRows.filter(row => row.dimension === 'Channel').length} channel reviews. ${experiments.length} measured experiment proposals are ready for review; all outcome definitions and test decisions remain explicit.`;
  report.hasGaps ||= !gaSource || gaSource.status !== 'available' || !pages.length || !events || !sessionRate || sessionRate.value === null;
  report.limitations.push('This snapshot contains analytics observations, not a visual or technical page audit. Copy, layout, speed and form defects must be inspected before a treatment is chosen.',
    'Key-event occurrences can repeat within a session. Occurrences per session is an intensity measure, not conversion probability, deduplicated leads, sales, or a funnel completion rate.',
    'Google’s native session key-event rate uses the property’s configured key events. It is not an event-specific rate or proof of a business-qualified outcome.',
    'Page and channel tables are separate bounded breakdowns. They are not linked user journeys and cannot establish where individual people dropped out.',
    'No statistical significance, expected revenue uplift or required experiment sample size is inferred from aggregate observational counts. Predeclare the outcome, minimum detectable effect, allocation and stopping rule before a test.');
  return finishAdvancedReport(report);
}
