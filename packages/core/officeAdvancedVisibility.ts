import type { OfficeEvidence } from './officeAnalysis';
import type { OfficeAdvancedSnapshot, OfficeMapObservation } from './officeAdvancedSpecialists';
import { advancedMetric, advancedReportBase, advancedScanAnalysis, finishAdvancedReport, knownBoolean, proportion, receiptIds, rounded } from './officeAdvancedReport';
import type { OfficeSpecialistReport } from './officeSpecialistTypes';

const yesNo = (value: boolean | null): string => value === null ? 'Unknown' : value ? 'Yes' : 'No';
const localKnown = (pin: OfficeEvidence): boolean => pin.status === 'COMPLETED' && ['observed', 'not_found'].includes(pin.localRankState);
const top3 = (pin: OfficeEvidence): boolean => pin.rank !== null && pin.rank <= 3;
const aiFields = [
  { field: 'aiOverview', id: 'trigger', label: 'AI Overview appeared', population: 'completed points with confirmed presence or absence' },
  { field: 'named', id: 'named', label: 'Business named in answer', population: 'parsed answers with a known naming result' },
  { field: 'featured', id: 'featured', label: 'Business featured in answer', population: 'parsed answers with a known featured-placement result' },
  { field: 'listingCited', id: 'listingCited', label: 'Google listing cited as a source', population: 'parsed answers with a known listing-source result' },
  { field: 'websiteCited', id: 'websiteCited', label: 'Verified business website cited', population: 'parsed answers with a known verified-website result' },
] as const;

/** Only syntactically recognizable hosts are grouped; a source label is not invented into a domain. */
function citedDomain(value: string): string | null {
  try {
    const candidate = value.trim();
    if (!candidate || /\s/.test(candidate)) return null;
    const url = new URL(candidate.includes('://') ? candidate : 'https://' + candidate);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && host.includes('.') && /^[a-z0-9.-]+$/.test(host) ? host : null;
  } catch { return null; }
}

export function buildOfficeAiVisibilityReport(snapshot: OfficeAdvancedSnapshot): OfficeSpecialistReport {
  const current = snapshot.current!;
  const analysis = advancedScanAnalysis(snapshot)!;
  const report = advancedReportBase(snapshot, 'AI visibility and source-citation strategy');
  const pins = current.pins;
  const parsed = pins.filter(pin => pin.status === 'COMPLETED' && pin.aiState === 'parsed');
  const sourceIds = ['scan-current'];
  const coverageRows: Record<string, string | number | null>[] = [];
  for (const definition of aiFields) {
    const measurement = knownBoolean(pins, definition.field);
    report.metrics.push(advancedMetric('ai.' + definition.id, definition.label, measurement.rate, null, 'percent',
      `${measurement.yes.length}/${measurement.known.length} ${definition.population}; ${measurement.excluded} frozen point records excluded. Unknown, unreadable and legacy detail flags are not negative outcomes.`, sourceIds));
    coverageRows.push({ signal: definition.label, observed: measurement.yes.length, eligible: measurement.known.length, percent: measurement.rate,
      excluded: measurement.excluded, denominator: definition.population });
  }
  report.tables.push({ id: 'ai-distinct-signals', title: 'Separate AI visibility signals and denominators',
    note: 'An overview appearing, naming a business, featuring it, citing its Google listing and citing its verified website are distinct observations. These percentages cannot be added or treated as one funnel.',
    columns: [{ key: 'signal', label: 'Signal' }, { key: 'observed', label: 'Observed yes' }, { key: 'eligible', label: 'Known outcomes' }, { key: 'percent', label: 'Observed %' }, { key: 'excluded', label: 'Unknown or ineligible' }, { key: 'denominator', label: 'Population' }], rows: coverageRows, sourceIds });

  const domains = new Map<string, OfficeEvidence[]>();
  let unrecognized = 0;
  for (const pin of parsed) {
    const found = new Set<string>();
    for (const value of pin.citedSites) {
      const domain = citedDomain(value);
      if (domain) found.add(domain); else unrecognized += 1;
    }
    for (const domain of found) domains.set(domain, [...(domains.get(domain) ?? []), pin]);
  }
  const orderedDomains = [...domains.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  report.metrics.push(advancedMetric('ai.recordedDomains', 'Distinct recorded citation domains', parsed.length ? domains.size : null, null, 'count',
    `${parsed.length} parsed AI answers supply bounded saved citation lists. Domains are counted once per pin; a cited domain is not automatically owned by this business.`, sourceIds));
  report.tables.push({ id: 'ai-citation-domains', title: 'Domains observed in saved AI citation lists',
    note: 'Up to 25 recorded domains, ranked by the number of parsed pin receipts that contain them. The frozen capture stores a bounded source list, so this is not an exhaustive share of all citations or a domain-ownership claim.',
    columns: [{ key: 'domain', label: 'Recorded domain' }, { key: 'pins', label: 'Pins recording this domain' }, { key: 'share', label: 'Share of parsed pin receipts %' }, { key: 'receipts', label: 'Example frozen receipt IDs' }, { key: 'review', label: 'Review priority' }],
    rows: orderedDomains.slice(0, 25).map(([domain, evidence]) => ({ domain, pins: evidence.length, share: proportion(evidence.length, parsed.length), receipts: receiptIds(evidence).slice(0, 3).join(', '),
      review: 'Inspect the cited page and answer context. Verify relevance and ownership before choosing a content or listing change.' })), sourceIds });

  const priorities = [
    { id: 'ownership', title: 'Resolve possible website citations', pins: parsed.filter(pin => pin.possibleWebsiteCitation), priority: 'high' as const,
      claim: 'contain a possible website match that is not verified as this business’s site', action: 'Inspect the receipt’s source URL and confirm website ownership. Keep these matches outside verified website-citation counts until confirmed.' },
    { id: 'not-named', title: 'Review answers that do not name the business', pins: parsed.filter(pin => pin.named === false), priority: 'medium' as const,
      claim: 'have a known negative naming result in a readable AI answer', action: 'Inspect the exact answer, entities and sources. Review factual business/service information against those observations, then select a matched follow-up capture after any reviewed change.' },
    { id: 'named-without-site', title: 'Separate naming from verified website sourcing', pins: parsed.filter(pin => pin.named === true && pin.websiteCited === false), priority: 'medium' as const,
      claim: 'name the business but explicitly do not cite its verified website', action: 'Compare the answer’s cited pages with the business’s relevant page. Check factual coverage and source accessibility before proposing a content change; a name mention alone is not a website citation.' },
    { id: 'not-featured', title: 'Review known featured-placement gaps', pins: parsed.filter(pin => pin.named === true && pin.featured === false), priority: 'low' as const,
      claim: 'name the business without a recorded featured placement', action: 'Inspect how the answer presents the business and competing entries. Treat featured placement as a separate observation; no placement or ranking gain is promised.' },
    { id: 'capture-quality', title: 'Improve unreadable and legacy evidence', pins: pins.filter(pin => pin.status === 'COMPLETED' && ['unparsed', 'legacy', 'unavailable'].includes(pin.aiState)), priority: 'medium' as const,
      claim: 'lack the parsed detail needed to distinguish naming, featuring and source citations', action: 'Inspect the saved receipt and capture settings before scheduling another matched scan. Do not treat missing detail flags as absence.' },
  ];
  for (const priority of priorities) if (priority.pins.length) report.findings.push({ id: 'ai-' + priority.id, title: priority.title, priority: priority.priority,
    text: `${priority.pins.length} frozen point receipt(s) ${priority.claim}.`, nextStep: priority.action, sourceIds, evidenceIds: receiptIds(priority.pins) });
  if (!report.findings.length) report.findings.push({ id: 'ai-baseline', title: 'Preserve this AI evidence baseline', priority: 'info',
    text: `${parsed.length} readable AI answers were captured. The separate naming, placement and citation measurements describe only these saved point results.`,
    nextStep: 'Inspect the cited domains and exact receipts, then use the same query, target, device and sampling layout for a future comparison.', sourceIds, evidenceIds: receiptIds(pins) });

  report.tables.push({ id: 'ai-pin-audit', title: 'Pin-level AI evidence audit',
    note: `Showing the first ${Math.min(pins.length, 100)} frozen point records in grid order. All ${pins.length} receipts remain available in this report’s evidence collection.`,
    columns: [{ key: 'pin', label: 'Point' }, { key: 'state', label: 'Capture state' }, { key: 'overview', label: 'Overview' }, { key: 'named', label: 'Named' }, { key: 'featured', label: 'Featured' }, { key: 'listing', label: 'Listing cited' }, { key: 'website', label: 'Verified website cited' }, { key: 'possible', label: 'Possible website match' }, { key: 'receipt', label: 'Frozen receipt ID' }],
    rows: pins.slice(0, 100).map(pin => ({ pin: `${pin.label}${pin.city ? ' · ' + pin.city : ''}`, state: pin.aiState, overview: yesNo(pin.aiOverview), named: yesNo(pin.named), featured: yesNo(pin.featured),
      listing: yesNo(pin.listingCited), website: yesNo(pin.websiteCited), possible: pin.possibleWebsiteCitation ? 'Unverified; excluded' : 'None recorded', receipt: pin.id })), sourceIds });
  if (snapshot.baseline && analysis.comparison?.compatible) {
    const before = new Map(snapshot.baseline.pins.map(pin => [`${pin.row}:${pin.column}`, pin]));
    const rows = aiFields.map(definition => {
      const pairs = pins.map(pin => ({ now: pin, before: before.get(`${pin.row}:${pin.column}`)! })).filter(pair => knownBoolean([pair.now], definition.field).known.length && knownBoolean([pair.before], definition.field).known.length);
      const currentYes = pairs.filter(pair => pair.now[definition.field] === true).length;
      const previousYes = pairs.filter(pair => pair.before[definition.field] === true).length;
      const nowRate = proportion(currentYes, pairs.length), wasRate = proportion(previousYes, pairs.length);
      return { signal: definition.label, pairs: pairs.length, current: pairs.length ? currentYes : null, previous: pairs.length ? previousYes : null,
        currentRate: nowRate, previousRate: wasRate, change: nowRate !== null && wasRate !== null ? rounded(nowRate - wasRate) : null };
    });
    report.tables.push({ id: 'ai-matched-comparison', title: 'AI changes on matching known-outcome points',
      note: 'Each signal uses only the same point anchors with known outcomes in both captures. Its cohort can differ from the headline current-scan denominator. These are observations, not a trend, causal effect or significance test.',
      columns: [{ key: 'signal', label: 'Signal' }, { key: 'pairs', label: 'Matched known pairs' }, { key: 'current', label: 'Current yes' }, { key: 'previous', label: 'Prior yes' }, { key: 'currentRate', label: 'Current %' }, { key: 'previousRate', label: 'Prior %' }, { key: 'change', label: 'Change (pp)' }], rows, sourceIds: ['scan-current', 'scan-baseline'] });
    if (rows.some(row => row.pairs === 0)) report.hasGaps = true;
  }
  const triggered = knownBoolean(pins, 'aiOverview');
  const website = knownBoolean(pins, 'websiteCited');
  report.summary = `${snapshot.subject}: ${triggered.known.length ? `AI Overviews appeared at ${triggered.yes.length}/${triggered.known.length} points with known presence.` : 'AI Overview presence is unavailable.'} ${parsed.length} parsed answers support separate naming, featuring, listing-citation and website-citation checks. ${website.known.length ? `Verified website citations appear at ${website.yes.length}/${website.known.length} known website-source outcomes.` : 'Verified website-citation coverage is unavailable.'} ${parsed.length ? `${domains.size} distinct domains were recorded in bounded parsed citation lists.` : 'No parsed citation-domain data is available.'}`;
  report.hasGaps ||= analysis.status === 'completed_with_gaps' || !parsed.length || aiFields.some(definition => knownBoolean(pins, definition.field).known.length === 0);
  report.limitations.push(...analysis.limitations,
    'AI Overview trigger rate and answer-level naming, featuring, listing citations and verified website citations have different eligible populations. A legacy target-cited flag cannot replace any of those specific outcomes.',
    'Citation-domain frequency describes the bounded source lists saved by the parser. It does not establish complete source coverage, website ownership, traffic, leads or algorithmic cause.',
    'A fixed geographic grid is not a random sample of all users or searches. No population confidence interval, statistical significance or guaranteed AI placement is claimed.');
  if (unrecognized) report.limitations.push(`${unrecognized} recorded citation label(s) were not recognizable domains and were excluded from domain grouping; the original labels remain in the frozen receipts.`);
  return finishAdvancedReport(report);
}

function distanceKm(lat: number, lng: number, centerLat: number, centerLng: number): number {
  const radians = Math.PI / 180;
  const a = Math.sin((lat - centerLat) * radians / 2) ** 2 + Math.cos(lat * radians) * Math.cos(centerLat * radians) * Math.sin((lng - centerLng) * radians / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a))));
}

function direction(pin: OfficeEvidence, snapshot: OfficeAdvancedSnapshot): string {
  const configuration = snapshot.current!.configuration;
  const distance = distanceKm(pin.lat, pin.lng, configuration.centerLat, configuration.centerLng);
  if (distance <= configuration.spacingKm * 0.35) return 'Centre';
  const radians = Math.PI / 180, delta = (pin.lng - configuration.centerLng) * radians;
  const y = Math.sin(delta) * Math.cos(pin.lat * radians);
  const x = Math.cos(configuration.centerLat * radians) * Math.sin(pin.lat * radians) - Math.sin(configuration.centerLat * radians) * Math.cos(pin.lat * radians) * Math.cos(delta);
  const bearing = (Math.atan2(y, x) / radians + 360) % 360;
  return ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'][Math.round(bearing / 45) % 8];
}

export function buildOfficeMapOneboxReport(snapshot: OfficeAdvancedSnapshot): OfficeSpecialistReport {
  const current = snapshot.current!;
  const analysis = advancedScanAnalysis(snapshot)!;
  const report = advancedReportBase(snapshot, 'Map coverage and observed OneBox analysis');
  const pins = current.pins;
  const sourceIds = ['scan-current'];
  const supplied = new Map((snapshot.mapObservations ?? []).map(observation => [observation.pinId, observation]));
  const observation = (pin: OfficeEvidence): OfficeMapObservation => supplied.get(pin.pinId) ?? { pinId: pin.pinId, evidenceId: pin.id, format: pin.resultFormat ?? 'unknown', oneBox: pin.oneBox ?? null };
  const knownFormats = pins.filter(pin => pin.status === 'COMPLETED' && observation(pin).format !== 'unknown');
  const single = pins.filter(pin => observation(pin).format === 'single_business');
  const wins = single.filter(pin => observation(pin).oneBox === 'won');
  const other = single.filter(pin => observation(pin).oneBox === 'other');
  const ranking = pins.filter(pin => localKnown(pin) && observation(pin).format !== 'single_business');
  const localWins = ranking.filter(top3);
  const packs = pins.filter(pin => observation(pin).format === 'map_pack' && localKnown(pin));
  const packVisible = packs.filter(pin => pin.rank !== null);
  report.metrics.push(
    advancedMetric('maps.localTop3', 'Local rank ≤3 outside observed OneBox panels', proportion(localWins.length, ranking.length), null, 'percent', `${localWins.length}/${ranking.length} eligible ranking receipts. Explicit single-business panels, no-local-result and unavailable records are excluded. Unknown result formats remain a stated limitation.`, sourceIds),
    advancedMetric('maps.packPresence', 'Target present in explicitly observed map packs', proportion(packVisible.length, packs.length), null, 'percent', `${packVisible.length}/${packs.length} known ranking outcomes from captures explicitly marked map_pack. Local Finder and single-business panels are separate.`, sourceIds),
    advancedMetric('maps.knownFormats', 'Points with explicit result-format metadata', knownFormats.length, null, 'count', `${knownFormats.length}/${pins.length} frozen point records have a known result-format observation. An ordinary rank of one supplies no format evidence.`, sourceIds),
    advancedMetric('maps.oneboxObserved', 'Explicit single-business panels observed', knownFormats.length ? single.length : null, null, 'count', 'Only finderShown=false and rankFrom=single_business establish an observed OneBox panel. Unknown formats are not confirmed absence.', sourceIds),
    advancedMetric('maps.oneboxTarget', 'Explicit OneBox panels held by the target', knownFormats.length && (single.length === 0 || wins.length + other.length > 0) ? wins.length : null, null, 'count', `${wins.length} target panels; ${other.length} other-business panels; ${single.length - wins.length - other.length} panels with unknown target ownership. A panel occupied by another business is not assigned an artificial low rank.`, sourceIds),
    advancedMetric('maps.oneboxShare', 'Target share of known OneBox ownership outcomes', proportion(wins.length, wins.length + other.length), null, 'percent', `${wins.length}/${wins.length + other.length} explicit single-business panels with known target ownership. This is not share of all searches or a pack-ranking metric.`, sourceIds),
  );
  const distribution = [
    { label: 'Rank 1', test: (pin: OfficeEvidence) => localKnown(pin) && observation(pin).format !== 'single_business' && pin.rank === 1 },
    { label: 'Ranks 2–3', test: (pin: OfficeEvidence) => localKnown(pin) && observation(pin).format !== 'single_business' && pin.rank !== null && pin.rank >= 2 && pin.rank <= 3 },
    { label: 'Ranks 4–10', test: (pin: OfficeEvidence) => localKnown(pin) && observation(pin).format !== 'single_business' && pin.rank !== null && pin.rank >= 4 && pin.rank <= 10 },
    { label: 'Rank 11+', test: (pin: OfficeEvidence) => localKnown(pin) && observation(pin).format !== 'single_business' && pin.rank !== null && pin.rank >= 11 },
    { label: 'Not found in captured ranking result', test: (pin: OfficeEvidence) => pin.localRankState === 'not_found' && observation(pin).format !== 'single_business' },
    { label: 'No local result list', test: (pin: OfficeEvidence) => pin.localRankState === 'no_local_results' },
    { label: 'OneBox: target business', test: (pin: OfficeEvidence) => observation(pin).oneBox === 'won' },
    { label: 'OneBox: another business', test: (pin: OfficeEvidence) => observation(pin).oneBox === 'other' },
    { label: 'OneBox: target ownership unknown', test: (pin: OfficeEvidence) => observation(pin).format === 'single_business' && observation(pin).oneBox === null },
    { label: 'Unavailable ranking record', test: (pin: OfficeEvidence) => pin.localRankState === 'unavailable' && observation(pin).format !== 'single_business' },
  ];
  report.tables.push({ id: 'maps-rank-distribution', title: 'Local rankings and separate single-business outcomes',
    note: 'The categories separate a captured ranking result from an explicitly observed single-business panel. Not-found and unavailable are not numerical ranks. Counts describe the selected grid, not market share.',
    columns: [{ key: 'outcome', label: 'Recorded outcome' }, { key: 'points', label: 'Point records' }, { key: 'share', label: 'Share of declared grid %' }],
    rows: [...distribution.map(bucket => { const count = pins.filter(bucket.test).length; return { outcome: bucket.label, points: count, share: proportion(count, current.configuration.totalPins) }; }),
      { outcome: 'Declared points without a frozen record', points: current.configuration.totalPins - pins.length, share: proportion(current.configuration.totalPins - pins.length, current.configuration.totalPins) }], sourceIds });
  const groups = new Map<string, OfficeEvidence[]>();
  for (const pin of pins) groups.set(direction(pin, snapshot), [...(groups.get(direction(pin, snapshot)) ?? []), pin]);
  const geography = [...groups.entries()].map(([sector, evidence]) => {
    const eligible = evidence.filter(pin => ranking.includes(pin));
    const visible = eligible.filter(top3);
    const distances = evidence.map(pin => distanceKm(pin.lat, pin.lng, current.configuration.centerLat, current.configuration.centerLng));
    return { sector, points: evidence.length, eligible: eligible.length, top3: visible.length, rate: proportion(visible.length, eligible.length), minimum: rounded(Math.min(...distances)), maximum: rounded(Math.max(...distances)),
      onebox: evidence.filter(pin => observation(pin).oneBox === 'won').length, unknownFormats: evidence.filter(pin => observation(pin).format === 'unknown').length };
  }).sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || b.eligible - a.eligible);
  report.tables.push({ id: 'maps-geographic-coverage', title: 'Geographic coverage by direction from the scan centre',
    note: 'Directions and approximate great-circle distances come from saved point coordinates. The centre group is within 0.35 grid-spacing units of the declared centre. These bins are descriptive and do not establish a service-area boundary or a causal proximity effect.',
    columns: [{ key: 'sector', label: 'Direction' }, { key: 'points', label: 'Point records' }, { key: 'eligible', label: 'Eligible ranking points' }, { key: 'top3', label: 'Rank ≤3 points' }, { key: 'rate', label: 'Rank ≤3 %' }, { key: 'minimum', label: 'Nearest km' }, { key: 'maximum', label: 'Farthest km' }, { key: 'onebox', label: 'Target OneBox panels' }, { key: 'unknownFormats', label: 'Unknown formats' }], rows: geography, sourceIds });
  report.tables.push({ id: 'maps-result-formats', title: 'Explicitly observed result formats',
    columns: [{ key: 'format', label: 'Capture format' }, { key: 'points', label: 'Point records' }, { key: 'meaning', label: 'Meaning' }],
    rows: [
      ['local_finder', 'An explicitly opened local result list; separate from the initial map pack.'],
      ['map_pack', 'An initial results-page map pack explicitly recorded by capture metadata.'],
      ['single_business', 'An explicitly identified single-business panel, with no finder shown.'],
      ['ai_overview_list', 'An AI list where no local result list was observed; no local rank is inferred.'],
      ['no_local_results', 'The capture explicitly recorded no local results.'],
      ['unknown', 'The capture does not establish a result format. Rank one does not fill this gap.'],
    ].map(([format, meaning]) => ({ format, points: pins.filter(pin => observation(pin).format === format).length, meaning })), sourceIds });
  const weak = ranking.filter(pin => !top3(pin));
  if (weak.length) report.findings.push({ id: 'maps-inspect-weak-points', title: 'Inspect geographic ranking gaps', priority: 'medium',
    text: `${weak.length}/${ranking.length} eligible ranking receipts are outside the local top 3. Explicit single-business panels are reviewed separately. Directional groupings identify where to inspect, not why the observed rank differs.`,
    nextStep: 'Compare the exact result format, nearby competitors and visible business details in these receipts. Review business facts and relevance before proposing a listing or website change.', sourceIds, evidenceIds: receiptIds(weak) });
  if (single.length) report.findings.push({ id: 'maps-explicit-onebox', title: 'Review explicitly observed OneBox panels', priority: other.length ? 'medium' : 'info',
    text: `${single.length} captured points explicitly showed a single-business panel: ${wins.length} target panels, ${other.length} other-business panels and ${single.length - wins.length - other.length} unknown ownership outcomes. This is supported by saved result-format metadata, independently of ordinary rank-one results.`,
    nextStep: 'Inspect the single-business panel receipts and target identity. Use the same query and sampling configuration for a follow-up; do not treat another business’s panel as a numerical low rank.', sourceIds, evidenceIds: receiptIds(single) });
  const unknownFormats = pins.filter(pin => pin.status === 'COMPLETED' && observation(pin).format === 'unknown');
  if (unknownFormats.length) report.findings.push({ id: 'maps-format-coverage', title: 'Keep unknown formats separate', priority: 'info',
    text: `${unknownFormats.length} completed point receipts lack explicit result-format metadata. Their stored rank can support a ranking review, but cannot establish whether the result was a map pack, finder or OneBox panel.`,
    nextStep: 'Inspect the original receipt if available. Preserve this limitation and use capture metadata in future matched observations.', sourceIds, evidenceIds: receiptIds(unknownFormats) });
  if (!report.findings.length) report.findings.push({ id: 'maps-baseline', title: 'Preserve the map coverage baseline', priority: 'info',
    text: `${ranking.length} eligible local-ranking records and ${knownFormats.length} explicit result-format observations describe this saved grid. No gain, cause or market-wide coverage is inferred.`,
    nextStep: 'Inspect the grid and receipts, then keep the same target, query and point anchors for future comparisons.', sourceIds, evidenceIds: receiptIds(pins) });
  report.tables.push({ id: 'maps-pin-receipts', title: 'Geographic ranking and format receipts',
    note: `The first ${Math.min(pins.length, 100)} points are shown in grid order. All ${pins.length} frozen receipts remain available in the evidence collection. Unknowns are retained.`,
    columns: [{ key: 'pin', label: 'Point' }, { key: 'lat', label: 'Latitude' }, { key: 'lng', label: 'Longitude' }, { key: 'distance', label: 'Distance km' }, { key: 'rank', label: 'Stored local rank' }, { key: 'rankState', label: 'Rank state' }, { key: 'format', label: 'Observed format' }, { key: 'onebox', label: 'OneBox ownership' }, { key: 'receipt', label: 'Frozen receipt ID' }],
    rows: pins.slice(0, 100).map(pin => ({ pin: pin.label, lat: pin.lat, lng: pin.lng, distance: rounded(distanceKm(pin.lat, pin.lng, current.configuration.centerLat, current.configuration.centerLng)), rank: pin.rank, rankState: pin.localRankState,
      format: observation(pin).format, onebox: observation(pin).oneBox ?? 'Unknown / not a known single-business panel', receipt: pin.id })), sourceIds });
  if (snapshot.baseline && analysis.comparison?.compatible) {
    const before = new Map(snapshot.baseline.pins.map(pin => [`${pin.row}:${pin.column}`, pin]));
    const pairs = ranking.map(pin => ({ now: pin, before: before.get(`${pin.row}:${pin.column}`)! }))
      .filter(pair => localKnown(pair.before) && pair.before.resultFormat !== 'single_business');
    const nowTop3 = pairs.filter(pair => top3(pair.now)).length, wasTop3 = pairs.filter(pair => top3(pair.before)).length;
    report.metrics.push(advancedMetric('maps.pairedTop3', 'Rank ≤3 on matching eligible points', proportion(nowTop3, pairs.length), proportion(wasTop3, pairs.length), 'percent',
      `${pairs.length} point pairs have known local outcomes on both sides and no explicitly observed OneBox panel. Legacy unknown formats remain unknown.`, ['scan-current', 'scan-baseline']));
    const changed = pairs.filter(pair => pair.now.rank !== pair.before.rank || pair.now.localRankState !== pair.before.localRankState);
    report.tables.push({ id: 'maps-paired-point-changes', title: 'Changed ranking receipts at matching coordinates',
      note: 'Only compatible earlier captures and matching point anchors are compared. Not-found is retained as a state, never assigned an artificial rank. Format changes or ordinary volatility can accompany a recorded difference.',
      columns: [{ key: 'pin', label: 'Point' }, { key: 'before', label: 'Prior rank' }, { key: 'now', label: 'Current rank' }, { key: 'beforeState', label: 'Prior state' }, { key: 'nowState', label: 'Current state' }, { key: 'priorReceipt', label: 'Prior receipt ID' }, { key: 'receipt', label: 'Current receipt ID' }],
      rows: changed.slice(0, 100).map(pair => ({ pin: pair.now.label, before: pair.before.rank, now: pair.now.rank, beforeState: pair.before.localRankState, nowState: pair.now.localRankState, priorReceipt: pair.before.id, receipt: pair.now.id })), sourceIds: ['scan-current', 'scan-baseline'] });
    if (changed.length) report.findings.push({ id: 'maps-paired-change', title: 'Review matched-point differences', priority: 'info',
      text: `${changed.length}/${pairs.length} matching eligible points changed rank or found/not-found state. Matched top-3 presence was ${wasTop3}/${pairs.length} previously and ${nowTop3}/${pairs.length} now; this is an observed snapshot difference.`,
      nextStep: 'Inspect both receipts at each changed point and their result formats before assigning a cause or claiming a sustained improvement.', sourceIds: ['scan-current', 'scan-baseline'], evidenceIds: receiptIds(changed.flatMap(pair => [pair.before, pair.now])) });
    if (!pairs.length) report.hasGaps = true;
  }
  report.summary = `${snapshot.subject}: ${ranking.length ? `${localWins.length}/${ranking.length} eligible ranking receipts are in the local top 3 outside explicitly observed OneBox panels.` : 'No eligible local-ranking receipts are available outside explicitly observed OneBox panels.'} ${knownFormats.length}/${pins.length} point records have explicit result-format metadata. ${knownFormats.length ? `${single.length} single-business panels were explicitly observed, including ${wins.length} held by the target.` : 'OneBox occurrence is unavailable because no explicit result-format observations were saved.'}`;
  report.hasGaps ||= analysis.status === 'completed_with_gaps' || unknownFormats.length > 0 || !ranking.length || single.some(pin => observation(pin).oneBox === null);
  report.limitations.push(...analysis.limitations,
    'OneBox requires explicit single-business capture metadata. A rank-one result, business name, or one-item competitor list does not establish a OneBox panel.',
    'Map-pack presence, Local Finder ranks and single-business ownership are separate result formats. Another business’s OneBox panel is not assigned an artificial rank such as 20+.',
    'Geographic groups describe the saved grid. They do not establish market share, service-area boundaries, causal distance effects, live rankings or a statistically representative sample of searchers.',
    'A missing result format is unknown, not proof that a pack or single-business panel was absent. No OneBox gain or loss is inferred without comparable explicit observations.');
  return finishAdvancedReport(report);
}
