/**
 * Pure, server-side projection of an already authorized Chrome report.
 * No saved scan data, IDs, credentials, filesystem access, or network calls live here.
 * Keep this module out of client imports; inject its return value only after owner authorization.
 */

export type LocalState = 'ranked' | 'outside' | 'own_onebox' | 'other_onebox' | 'none' | 'unknown';
type JsonObject = Record<string, unknown>;

export interface ChromePinInput {
  id: string;
  rowIdx: number;
  colIdx: number;
  lat: number;
  lng: number;
  city: string;
  status: string;
  rankFound: number | null;
  packRank?: { kind: LocalState; rank?: number };
  hasAiOverview: boolean;
  targetCitedInAi: boolean;
  aiOverviewText?: string | null;
  aiCitations?: unknown;
  topCompetitors?: unknown;
  videoUrl?: string | null;
  startedAt?: Date | string | null;
  insights?: unknown;
  proxyMeta?: unknown;
}

export interface ChromeReportInput {
  id: string;
  keyword: string;
  targetBusiness: string;
  targetDomain?: string | null;
  targetType: string;
  network?: string | null;
  city: string;
  stateCode: string;
  status: string;
  createdAt: Date | string;
  gridSize: number;
  spacingKm: number;
  centerLat: number;
  centerLng: number;
  totalPins: number;
  completedPins: number;
  failedPins: number;
  pins: ChromePinInput[];
}

/** Raw detail rows must be selected with the same authorized scan/owner predicate. */
export interface ChromePinDetail {
  id: string;
  insights?: unknown;
  startedAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

export interface MapProjection {
  zoom: number;
  pixelWidth: number;
  pixelHeight: number;
  worldPixelOrigin: { x: number; y: number };
}

export interface MapperOptions {
  /** Match the actual basemap asset; otherwise calculate a fitting Mercator extent. */
  projection?: MapProjection;
  sourceUrl?: string;
  evidenceUrl?: (pinId: string) => string;
  videoUrl?: (pinId: string) => string;
  timeZone?: string;
}

const obj = (x: unknown): JsonObject => x !== null && typeof x === 'object' && !Array.isArray(x) ? x as JsonObject : {};
const strings = (x: unknown): string[] => Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && Boolean(v.trim())) : [];
const finite = (x: unknown): number | null => typeof x === 'number' && Number.isFinite(x) ? x : null;
const pct = (count: number, denominator: number): number | null => denominator > 0 ? Number((count / denominator * 100).toFixed(2)) : null;
const iso = (x: Date | string | null | undefined): string | null => {
  if (!x) return null;
  const d = x instanceof Date ? x : new Date(x);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
};
const norm = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/\b(llc|inc|co|corp|company|ltd)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const domain = (value: string) => {
  const host = value.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0].replace(/^(www|m|mobile)\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
};
const mercator = (lat: number, lng: number, zoom: number) => {
  const world = 256 * 2 ** zoom;
  return { x: (lng + 180) / 360 * world, y: (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * world };
};

function fittedProjection(pins: ChromePinInput[]): MapProjection {
  const zoom = 13;
  const points = pins.map(p => mercator(p.lat, p.lng, zoom));
  const minX = Math.min(...points.map(p => p.x)), maxX = Math.max(...points.map(p => p.x));
  const minY = Math.min(...points.map(p => p.y)), maxY = Math.max(...points.map(p => p.y));
  const pixelWidth = Math.max((maxX - minX) / 0.72, (maxY - minY) / 0.72 * 1.44, 1);
  const pixelHeight = pixelWidth / 1.44;
  return { zoom, pixelWidth, pixelHeight, worldPixelOrigin: { x: (minX + maxX - pixelWidth) / 2, y: (minY + maxY - pixelHeight) / 2 } };
}

function sanitizedLocalResults(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap(v => {
    const r = obj(v);
    if (typeof r.name !== 'string' || !r.name.trim()) return [];
    return [{ name: r.name, ad: r.ad === true, pos: finite(r.pos), rating: finite(r.rating), reviews: finite(r.reviews), miles: finite(r.miles) }];
  });
}

function stateFor(pin: ChromePinInput): LocalState {
  if (pin.status !== 'COMPLETED') return 'unknown';
  if (pin.packRank) return pin.packRank.kind;
  // scanPageReport supplies packRank for Chrome; this fallback retains safe legacy support.
  const meta = obj(pin.proxyMeta);
  if (meta.noLocal === true) return 'none';
  if (meta.finderShown === false && meta.rankFrom === 'single_business') return pin.rankFound === 1 ? 'own_onebox' : 'other_onebox';
  return pin.rankFound !== null ? 'ranked' : 'outside';
}

export function mapPrivateChromeReport(report: ChromeReportInput, rawDetails: ChromePinDetail[], options: MapperOptions = {}) {
  if (report.targetType !== 'mobile_chrome') throw new Error('PRIVATE_REPORT_REQUIRES_CHROME_SCAN');
  if (report.status !== 'COMPLETED' || !report.pins.length || report.pins.some(p => p.status !== 'COMPLETED')) {
    throw new Error('PRIVATE_REPORT_REQUIRES_COMPLETED_SCAN');
  }
  if (report.pins.some(p => !Number.isFinite(p.lat) || !Number.isFinite(p.lng))) throw new Error('PRIVATE_REPORT_INVALID_COORDINATES');
  if (new Set(report.pins.map(p => p.id)).size !== report.pins.length) throw new Error('PRIVATE_REPORT_DUPLICATE_LOCATION');
  const details = new Map(rawDetails.map(p => [p.id, p]));
  if (report.pins.some(p => !details.has(p.id))) throw new Error('PRIVATE_REPORT_MISSING_LOCATION_DETAILS');
  const ordered = [...report.pins].sort((a, b) => a.rowIdx - b.rowIdx || a.colIdx - b.colIdx);
  const projection = options.projection ?? fittedProjection(ordered);
  const sourceUrl = options.sourceUrl ?? `/scans/${encodeURIComponent(report.id)}`;
  const sourceEvidenceUrl = options.evidenceUrl ?? ((id: string) => `${sourceUrl}?tab=evidence&pin=${encodeURIComponent(id)}`);
  const timeZone = options.timeZone ?? 'America/New_York';
  const createdAt = iso(report.createdAt);
  if (!createdAt) throw new Error('PRIVATE_REPORT_INVALID_TIMESTAMP');
  const date = new Date(createdAt);
  const dateLabel = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' }).format(date);
  const timeLabel = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(date);

  const pins = ordered.map((p, index) => {
    const state = stateFor(p);
    const localMeasured = ['ranked', 'outside', 'own_onebox', 'other_onebox'].includes(state);
    const rank = state === 'own_onebox' ? 1 : state === 'ranked' ? (p.packRank?.rank ?? p.rankFound) : null;
    const top3 = typeof rank === 'number' && rank >= 1 && rank <= 3;
    const detail = details.get(p.id)!;
    const parsed = obj(obj(detail.insights).ai);
    const presence = obj(parsed.presence);
    // Unknown AI outcomes are never silently made into observed negatives.
    if (p.hasAiOverview && presence.status === 'unparsed') throw new Error('PRIVATE_REPORT_UNPARSED_AI_OUTCOME');
    const citedInAi = p.hasAiOverview && p.targetCitedInAi === true;
    const aiState = !p.hasAiOverview ? 'no_aio' : citedInAi ? 'cited' : 'aio_uncited';
    const location = mercator(p.lat, p.lng, projection.zoom);
    const rankBand = state === 'other_onebox' ? 'other_onebox' : state === 'none' ? 'not_applicable' : state === 'unknown' ? 'unknown' : rank === null ? 'not_found' : rank <= 3 ? 'top3' : rank <= 5 ? 'ranks4to5' : rank <= 9 ? 'ranks6to9' : 'ranks10to20';
    return {
      id: `R${p.rowIdx + 1}C${p.colIdx + 1}`, index, row: p.rowIdx, col: p.colIdx,
      rowDisplay: p.rowIdx + 1, colDisplay: p.colIdx + 1, lat: p.lat, lng: p.lng,
      city: p.city, status: p.status, rank, localState: state, localMeasured,
      aiAnswer: p.hasAiOverview, citedInAi, top3, rankBand,
      overlap: top3 ? (citedInAi ? 'both' : 'local_only') : citedInAi ? 'ai_only' : 'neither',
      aiState, xNormalized: (location.x - projection.worldPixelOrigin.x) / projection.pixelWidth,
      yNormalized: (location.y - projection.worldPixelOrigin.y) / projection.pixelHeight,
    };
  });
  if (pins.some(p => !p.localMeasured)) throw new Error('PRIVATE_REPORT_UNMEASURED_LOCAL_OUTCOME');
  if (pins.some(p => p.rank !== null && (!Number.isInteger(p.rank) || p.rank < 1 || p.rank > 20))) throw new Error('PRIVATE_REPORT_INVALID_LOCAL_RANK');

  const evidencePins = ordered.map((p, index) => {
    const detail = details.get(p.id)!;
    const rawInsights = obj(detail.insights);
    const presence = obj(obj(rawInsights.ai).presence);
    const websiteCited = presence.websiteCited === 'verified' || presence.websiteCited === true;
    const featured = obj(presence.featured);
    const position = finite(featured.card_position), cardCount = finite(featured.card_count);
    const businessCard = presence.status === 'parsed' && featured.kind === 'card'
      && position !== null && cardCount !== null && Number.isInteger(position) && Number.isInteger(cardCount)
      && position >= 1 && position <= cardCount && cardCount <= 100
      ? { position, total: cardCount } : null;
    return {
      id: pins[index].id,
      aiOverviewText: typeof p.aiOverviewText === 'string' ? p.aiOverviewText : null,
      aiCitations: [...new Set(strings(p.aiCitations))],
      localResults: sanitizedLocalResults(rawInsights.finder),
      recordingAvailable: Boolean(p.videoUrl),
      originalEvidenceUrl: sourceEvidenceUrl(p.id),
      authenticatedVideoUrl: p.videoUrl ? (options.videoUrl?.(p.id) ?? `/api/proof/${encodeURIComponent(p.id)}?kind=video`) : null,
      captureStartedAt: iso(detail.startedAt ?? p.startedAt),
      parsedAi: { presence: { websiteCited } },
      businessCard,
    };
  });
  const byEvidence = new Map(evidencePins.map(p => [p.id, p]));
  const n = pins.length;
  type Pin = typeof pins[number];
  const selected = (predicate: (p: Pin) => boolean) => pins.filter(predicate);
  const metric = (rows: Pin[], denominator = n) => ({ count: rows.length, denominator, percent: pct(rows.length, denominator), pinIds: rows.map(p => p.id) });
  const local = selected(p => p.top3), aio = selected(p => p.aiAnswer), cited = selected(p => p.citedInAi);
  const aiOnly = selected(p => p.citedInAi && !p.top3), unranked = selected(p => p.rank === null);
  const notFound = selected(p => p.localState === 'outside'), otherOneBox = selected(p => p.localState === 'other_onebox');
  const both = selected(p => p.top3 && p.citedInAi), localOnly = selected(p => p.top3 && !p.citedInAi), neither = selected(p => !p.top3 && !p.citedInAi);
  const either = selected(p => p.top3 || p.citedInAi), website = selected(p => byEvidence.get(p.id)?.parsedAi.presence.websiteCited === true);
  const ranked = pins.filter((p): p is Pin & { rank: number } => p.rank !== null);
  const rankSum = ranked.reduce((sum, p) => sum + p.rank, 0), average = ranked.length ? rankSum / ranked.length : null;
  const metrics = {
    completed: n, total: report.totalPins, failed: report.failedPins,
    localTop3: metric(local), aiOverviewPresence: metric(aio), businessAiCoverage: metric(cited),
    businessCitationGivenAio: { ...metric(cited, aio.length), displayPercent: pct(cited.length, aio.length)?.toFixed(1) ?? '—' },
    averageObservedRank: { value: average, display: average === null ? '—' : (Math.round((average + Number.EPSILON) * 10) / 10).toFixed(1), rankSum, denominator: ranked.length, notFound: notFound.length, unranked: unranked.length, otherOneBox: otherOneBox.length, excludesNotFound: true },
    aiOutsideTop3: { ...metric(aiOnly), denominatorOutsideTop3: n - local.length, percentAmongOutsideTop3: pct(aiOnly.length, n - local.length) },
    eitherSurface: metric(either), ownWebsiteCited: { ...metric(website), granularity: 'location' },
    localNotFound: metric(notFound), otherOneBox: metric(otherOneBox), localUnranked: metric(unranked),
    localUnrankedCited: metric(selected(p => p.rank === null && p.citedInAi), unranked.length),
    aioUncited: metric(selected(p => p.aiAnswer && !p.citedInAi)), noAio: metric(selected(p => !p.aiAnswer)),
    noMapPackAt: selected(p => ['own_onebox', 'other_onebox', 'none'].includes(p.localState)).length,
  };
  const bandNames: Record<string, string> = { top3: 'Top 3', ranks4to5: 'Ranks 4–5', ranks6to9: 'Ranks 6–9', ranks10to20: 'Ranks 10–20', not_found: 'Outside captured list', other_onebox: 'Other OneBox' };
  const rankBands = Object.entries(bandNames).map(([id, label]) => ({ id, label, ...metric(selected(p => p.rankBand === id)) })).filter(b => b.count > 0);
  const overlap = [
    { id: 'both', label: 'Both surfaces', ...metric(both) },
    { id: 'local_only', label: 'Local only', ...metric(localOnly) },
    { id: 'ai_only', label: 'AI beyond top 3', ...metric(aiOnly) },
    { id: 'neither', label: 'Neither surface', ...metric(neither) },
  ];

  const competitorMap = new Map<string, { name: string; pinIds: Set<string> }>();
  ordered.forEach((p, index) => {
    if (!pins[index].localMeasured) return;
    for (const name of strings(p.topCompetitors).slice(0, 3)) {
      const key = norm(name);
      if (!key || key === norm(report.targetBusiness)) continue;
      const record = competitorMap.get(key) ?? { name, pinIds: new Set<string>() };
      record.pinIds.add(pins[index].id); competitorMap.set(key, record);
    }
  });
  const rivals = [...competitorMap.values()].map(r => ({ name: r.name, localTop3Count: r.pinIds.size, localTop3Denominator: n, localTop3Percent: pct(r.pinIds.size, n), averageObservedRank: null, aiCitationCount: null, pinIds: [...r.pinIds] }))
    .sort((a, b) => b.localTop3Count - a.localTop3Count || a.name.localeCompare(b.name)).slice(0, 8);
  const sites = new Map<string, Set<string>>();
  const ownSite = domain(report.targetDomain ?? '');
  evidencePins.forEach((e, index) => {
    if (!pins[index].aiAnswer) return;
    for (const site of new Set(e.aiCitations.map(domain).filter((s): s is string => s !== null))) {
      if (/(^|\.)(google\.[a-z.]+|gstatic\.com|googleusercontent\.com|g\.co)$/.test(site)) continue;
      if (ownSite && (site === ownSite || site.endsWith('.' + ownSite) || ownSite.endsWith('.' + site))) continue;
      const ids = sites.get(site) ?? new Set<string>(); ids.add(e.id); sites.set(site, ids);
    }
  });
  const citationSites = [...sites].map(([site, ids]) => ({ domain: site, site, label: site, answerCount: ids.size, answers: ids.size, coveragePercent: pct(ids.size, aio.length), pinIds: [...ids] }))
    .sort((a, b) => b.answerCount - a.answerCount || a.domain.localeCompare(b.domain)).slice(0, 10);
  const spacingMiles = report.spacingKm / 1.609344;
  const spacingDisplay = Number(spacingMiles.toFixed(2)).toString();
  const evidenceAvailability = { aiTextLocations: evidencePins.filter(p => Boolean(p.aiOverviewText)).length, parsedLocalLocations: evidencePins.filter(p => p.localResults.length > 0).length, originalRecordingReferences: evidencePins.filter(p => p.recordingAvailable).length, recordingsEmbedded: false, recordingsReplayed: false };

  return {
    data: {
      schemaVersion: '2.0',
      scan: {
        business: report.targetBusiness, query: report.keyword, city: report.city, state: report.stateCode,
        market: [report.city, report.stateCode].filter(Boolean).join(', '), website: report.targetDomain ?? null,
        surface: 'Google search in Chrome', captureNetwork: report.network ?? null, status: report.status, createdAt, dateLabel,
        createdAtLabel: `${dateLabel} · ${timeLabel}`, timestampMeaning: 'Scan creation time. Individual capture start times are provided with evidence where recorded.', sourceUrl,
        gridSize: report.gridSize, spacingKm: report.spacingKm, spacingMiles, spacingLabel: `${spacingDisplay} mi between adjacent locations`,
        center: { lat: report.centerLat, lng: report.centerLng }, totalPins: report.totalPins, completedPins: n, failedPins: report.failedPins,
      },
      metrics, pins, rankBands, overlap, rivals, citationSites, evidenceAvailability,
      findings: [
        { id: 'ai-beyond-local', title: 'AI visibility beyond the local top three', text: `Cited at ${aiOnly.length} locations outside the local top three. Present on either surface at ${either.length} of ${n} locations.`, filterId: 'ai_only', count: aiOnly.length },
      ],
      provenance: {
        source: 'Authorized runtime scan records and saved extracted evidence',
        methods: ['All counts are calculated from this response’s completed locations.', 'Other-business OneBoxes are distinguished from local-list misses.', 'The original report remains the source for capture playback.'],
        unavailableValuesRemainNull: true,
      },
    },
    evidence: { source: 'Saved extracted location evidence', pins: evidencePins },
    projection,
  };
}

/** Safe JSON text inside a script[type=application/json] element. */
export function privateReportJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
