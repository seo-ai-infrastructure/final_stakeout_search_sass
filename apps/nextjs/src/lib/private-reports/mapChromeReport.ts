/**
 * Pure, server-side projection of an already authorized Chrome report.
 * No saved scan data, IDs, credentials, filesystem access, or network calls live here.
 * Keep this module out of client imports; inject its return value only after owner authorization.
 */
import { reportAiStyle, reportPackStyle } from '../reportMapStyle';
import { rankTextColor } from '../gridColumns';
import { fitChromeMapProjection, projectChromeCoordinate, validChromeMapCoordinate } from './mapProjection';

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
  /** The name Google showed when it was scanned, where the report goes by a newer one: how its own words are searched. */
  recordedBusiness?: string;
  targetDomain?: string | null;
  targetType: string;
  trackAiOverviews?: boolean;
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
  videoUrl?: string | null;
  metaJsonUrl?: string | null;
  dumpsTarUrl?: string | null;
  proxyMeta?: unknown;
  startedAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

export type ReceiptState = {
  state: 'available' | 'missing' | 'unknown' | 'not_applicable';
  label: string;
  source: string;
  href?: string;
};

export interface MapProjection {
  zoom: number;
  pixelWidth: number;
  pixelHeight: number;
  worldPixelOrigin: { x: number; y: number };
  longitudeWrapCenter?: number;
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
function sanitizedLocalResults(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap(v => {
    const r = obj(v);
    if (typeof r.name !== 'string' || !r.name.trim()) return [];
    return [{ name: r.name, ad: r.ad === true, pos: finite(r.pos), rating: finite(r.rating), reviews: finite(r.reviews), miles: finite(r.miles) }];
  });
}

const cleanEvidenceText = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim()) return null;
  // A truncated CSS/script fragment cannot be faithfully repaired into Google's prose.
  if (/(?:\btry\s*\{|\bdocument\.|\bwindow\.|google\.ml\(|var\(--|font-weight\s*:|text-decoration|<\/?(?:script|style)\b)/i.test(value)) return null;
  const text = value.replace(/\[Highlight (?:start|end)\]/gi, '')
    .split(/\r?\n/).filter(line => !/^(?:share|related results|call|directions|website|copy text|good response|bad response|try without personalization)$/i.test(line.trim()))
    .join(' ').replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
  return text || null;
};
const safeHttpUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password ? parsed.href : null;
  } catch { return null; }
};
const targetInText = (text: string, target: string) => {
  const haystack = ` ${norm(text)} `, needle = norm(target);
  return Boolean(needle) && haystack.includes(` ${needle} `);
};
function shortEvidenceText(text: string, limit = 280): string {
  if (text.length <= limit) return text;
  // A decimal rating is not a sentence boundary. Keep complete source wording where possible.
  const sentence = text.match(/^.*?[.!?](?=\s+(?:[A-Z·]|$)|$)/)?.[0];
  if (sentence && sentence.length <= limit) return sentence;
  return text.slice(0, limit).replace(/\s+\S*$/, '').replace(/[ ,;:—–-]+$/, '') + '…';
}
function referenceState(value: unknown, known: boolean, label: string, source: string, href?: string): ReceiptState {
  return typeof value === 'string' && Boolean(value.trim())
    ? { state: 'available', label, source, ...(href ? { href } : {}) }
    : { state: known ? 'missing' : 'unknown', label: known ? `${label} not saved` : `${label} not checked`, source };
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
  if (!['COMPLETED', 'PARTIAL', 'FAILED', 'CANCELED', 'CANCELLED'].includes(report.status) || !report.pins.length) {
    throw new Error('PRIVATE_REPORT_REQUIRES_FINISHED_SCAN');
  }
  if (report.pins.some(p => !validChromeMapCoordinate(p))) throw new Error('PRIVATE_REPORT_INVALID_COORDINATES');
  if (new Set(report.pins.map(p => p.id)).size !== report.pins.length) throw new Error('PRIVATE_REPORT_DUPLICATE_LOCATION');
  const details = new Map(rawDetails.map(p => [p.id, p]));
  const ordered = [...report.pins].sort((a, b) => a.rowIdx - b.rowIdx || a.colIdx - b.colIdx);
  const projection = options.projection ?? fitChromeMapProjection(ordered, { lat: report.centerLat, lng: report.centerLng });
  const sourceUrl = options.sourceUrl ?? `/scans/${encodeURIComponent(report.id)}`;
  const sourceEvidenceUrl = options.evidenceUrl ?? ((id: string) => `${sourceUrl}?tab=evidence&pin=${encodeURIComponent(id)}`);
  const timeZone = options.timeZone ?? 'America/New_York';
  const createdAt = iso(report.createdAt);
  if (!createdAt) throw new Error('PRIVATE_REPORT_INVALID_TIMESTAMP');
  const date = new Date(createdAt);
  const dateLabel = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' }).format(date);
  const timeLabel = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(date);

  const pins = ordered.map((p, index) => {
    const completed = p.status === 'COMPLETED';
    let state = stateFor(p);
    const candidateRank = state === 'own_onebox' ? 1 : state === 'ranked' ? (p.packRank?.rank ?? p.rankFound) : null;
    if (candidateRank !== null && (!Number.isInteger(candidateRank) || candidateRank < 1 || candidateRank > 20)) state = 'unknown';
    if (state === 'ranked' && candidateRank === null) state = 'unknown';
    const localMeasured = completed && ['ranked', 'outside', 'own_onebox', 'other_onebox', 'none'].includes(state);
    const rank = localMeasured && ['ranked', 'own_onebox'].includes(state) ? candidateRank : null;
    const top3 = typeof rank === 'number' && rank >= 1 && rank <= 3;
    const detailAvailable = details.has(p.id);
    const detail = details.get(p.id) ?? { id: p.id };
    const parsed = obj(obj(detail.insights).ai);
    const presence = obj(parsed.presence);
    // Appearance and business inclusion can have different observation coverage.
    // A failed capture, absent detail row or unparsed business outcome is never a negative result.
    const aiPresenceMeasured = report.trackAiOverviews !== false && completed && detailAvailable && typeof p.hasAiOverview === 'boolean';
    const aiAnswer = aiPresenceMeasured && p.hasAiOverview === true;
    // Preserve both positive and negative legacy readings symmetrically. A
    // missing role-aware parser predates richer evidence; it is not a positive-only sample.
    const legacyAiReading = aiAnswer && presence.status === undefined && typeof p.targetCitedInAi === 'boolean';
    const aiCitationMeasured = aiPresenceMeasured && (!aiAnswer || presence.status === 'parsed' || legacyAiReading);
    const aiCitationSource = !aiCitationMeasured ? 'unavailable' : !aiAnswer ? 'no_overview' : legacyAiReading ? 'legacy_reading' : 'parsed_presence';
    const citedInAi = aiCitationMeasured && aiAnswer && p.targetCitedInAi === true;
    const comparisonMeasured = localMeasured && aiCitationMeasured;
    const aiState = !aiPresenceMeasured ? 'unknown' : !aiAnswer ? 'no_aio' : !aiCitationMeasured ? 'unparsed' : citedInAi ? 'cited' : 'aio_uncited';
    const location = projectChromeCoordinate(p.lat, p.lng, projection);
    const rankBand = state === 'other_onebox' ? 'other_onebox' : state === 'none' ? 'not_applicable' : state === 'unknown' ? 'unknown' : rank === null ? 'not_found' : rank <= 3 ? 'top3' : rank <= 5 ? 'ranks4to5' : rank <= 9 ? 'ranks6to9' : 'ranks10to20';
    const localStyle = reportPackStyle(p.status, state === 'ranked' && rank !== null ? { kind: 'ranked', rank } : { kind: state === 'ranked' ? 'unknown' : state });
    const aiStyle = aiPresenceMeasured && (!aiAnswer || aiCitationMeasured)
      ? reportAiStyle({ hasAiOverview: aiAnswer, targetCitedInAi: citedInAi, insights: detail.insights })
      : { fill: '#3c4853', border: '#7b8a9d', text: '—', detail: aiAnswer ? 'AI answer present; business inclusion unverified' : 'AI observation unavailable', triggered: aiAnswer, quiet: true, standout: false };
    return {
      id: `R${p.rowIdx + 1}C${p.colIdx + 1}`, index, row: p.rowIdx, col: p.colIdx,
      rowDisplay: p.rowIdx + 1, colDisplay: p.colIdx + 1, lat: p.lat, lng: p.lng,
      city: p.city, status: p.status, completed, detailAvailable, rank, localState: state, localMeasured,
      aiPresenceMeasured, aiCitationMeasured, aiCitationSource, comparisonMeasured, aiAnswer, citedInAi, top3, rankBand,
      localStyle: { ...localStyle, textColor: rankTextColor(localStyle.fill) },
      aiStyle: { ...aiStyle, textColor: rankTextColor(aiStyle.fill) },
      overlap: !comparisonMeasured ? 'unknown' : top3 ? (citedInAi ? 'both' : 'local_only') : citedInAi ? 'ai_only' : 'neither',
      aiState, xNormalized: (location.x - projection.worldPixelOrigin.x) / projection.pixelWidth,
      yNormalized: (location.y - projection.worldPixelOrigin.y) / projection.pixelHeight,
    };
  });
  const spoken = report.recordedBusiness ?? report.targetBusiness;
  const evidencePins = ordered.map((p, index) => {
    const detail = details.get(p.id) ?? { id: p.id };
    const observed = pins[index];
    const rawInsights = obj(detail.insights);
    const ai = obj(rawInsights.ai);
    const presence = obj(ai.presence);
    const websiteCited = observed.aiCitationMeasured && observed.aiAnswer && (presence.websiteCited === 'verified' || presence.websiteCited === true);
    const featured = obj(presence.featured);
    const position = finite(featured.card_position), cardCount = finite(featured.card_count);
    const businessCard = observed.citedInAi && presence.status === 'parsed' && featured.kind === 'card'
      && position !== null && cardCount !== null && Number.isInteger(position) && Number.isInteger(cardCount)
      && position >= 1 && position <= cardCount && cardCount <= 100
      ? { position, total: cardCount } : null;
    const targetAiCard = businessCard ? { ...businessCard, afterExpansion: typeof featured.after_expansion === 'boolean' ? featured.after_expansion : null } : null;
    const localResults = observed.completed ? sanitizedLocalResults(rawInsights.finder) : [];
    const organic = localResults.filter(row => !row.ad && row.pos !== null && Number.isInteger(row.pos) && row.pos >= 1)
      .map(row => ({ ...row, isTarget: norm(row.name) === norm(report.targetBusiness) && row.pos === pins[index].rank, source: 'saved_local_list' as const }))
      .sort((a, b) => a.pos! - b.pos!);
    const localTop3 = observed.localMeasured && ['ranked', 'outside'].includes(observed.localState) ? organic.filter(row => row.pos! <= 3) : [];
    const targetLocal = organic.find(row => row.isTarget) ?? null;
    const aiBusinesses = observed.aiAnswer ? strings(ai.named).map((name, nameIndex) => ({
      name, isTarget: norm(name) === norm(report.targetBusiness), observedOrder: nameIndex + 1,
      source: 'saved_ai_name_list' as const,
      sourceLabel: 'Saved AI business names; list order is not a ranking',
    })).filter((row, i, list) => list.findIndex(other => norm(other.name) === norm(row.name)) === i) : [];
    const aiEvidence = observed.aiAnswer && observed.aiCitationMeasured && presence.status === 'parsed' && Array.isArray(presence.evidence) ? presence.evidence.flatMap(value => {
      const entry = obj(value), text = cleanEvidenceText(entry.text);
      if (!['featured', 'named', 'listing', 'listing_source', 'website', 'website_possible', 'ad'].includes(String(entry.flag))) return [];
      const url = safeHttpUrl(entry.url);
      if (!text && !url) return [];
      const card = finite(entry.card), sentence = finite(entry.sentence);
      return [{ role: String(entry.flag), text, url, cardPosition: card !== null && Number.isInteger(card) && card > 0 ? card : null,
        sentenceIndex: sentence !== null && Number.isInteger(sentence) && sentence >= 0 ? sentence : null, source: 'saved_target_presence' as const }];
    }) : [];
    const explicitQuote = aiEvidence.find(entry => entry.text && ['named', 'featured'].includes(entry.role)
      && targetInText(entry.text, spoken) && norm(entry.text).length > norm(spoken).length + 8);
    const cleanOverview = cleanEvidenceText(p.aiOverviewText);
    const overviewAt = cleanOverview?.toLocaleLowerCase('en-US').indexOf(spoken.toLocaleLowerCase('en-US')) ?? -1;
    const overviewQuote = cleanOverview && overviewAt >= 0 && pins[index].citedInAi
      ? shortEvidenceText(overviewAt < 85 ? cleanOverview : cleanOverview.slice(overviewAt)) : null;
    const targetQuote = explicitQuote?.text ? { text: shortEvidenceText(explicitQuote.text), source: 'saved_target_presence' as const,
      cardPosition: explicitQuote.cardPosition, sentenceIndex: explicitQuote.sentenceIndex }
      : overviewQuote ? { text: overviewQuote, source: 'captured_ai_overview' as const, cardPosition: targetAiCard?.position ?? null, sentenceIndex: null } : null;
    const originalEvidenceUrl = sourceEvidenceUrl(p.id);
    const videoReference = 'videoUrl' in detail ? detail.videoUrl : p.videoUrl;
    const authenticatedVideoUrl = videoReference ? (options.videoUrl?.(p.id) ?? `/api/proof/${encodeURIComponent(p.id)}?kind=video`) : null;
    const proxyMeta = obj('proxyMeta' in detail ? detail.proxyMeta : p.proxyMeta), aioSources = obj(proxyMeta.aioSources);
    const panelNames = strings(p.topCompetitors);
    const singleBusinessPanel = ['own_onebox', 'other_onebox'].includes(pins[index].localState)
      && proxyMeta.rankFrom === 'single_business' && proxyMeta.finderShown === false && panelNames.length === 1
      ? { name: panelNames[0], isTarget: pins[index].localState === 'own_onebox', source: 'saved_onebox' as const } : null;
    const receiptStates: Record<'video' | 'snapshot' | 'quote' | 'metadata' | 'html' | 'archive' | 'aiRead', ReceiptState> = {
      video: referenceState(videoReference, 'videoUrl' in detail || 'videoUrl' in p, 'Recording', 'saved_video_reference', authenticatedVideoUrl ?? undefined),
      // Only the server receipt loader can promote a snapshot after validating its scan, pin and video binding.
      snapshot: { state: 'unknown', label: 'No reviewed image attached', source: 'validated_image_receipt' },
      quote: targetQuote ? { state: 'available', label: 'Target excerpt', source: targetQuote.source, href: originalEvidenceUrl }
        : { state: !observed.aiCitationMeasured ? 'unknown' : observed.aiAnswer ? 'missing' : 'not_applicable', label: !observed.aiCitationMeasured ? 'AI inclusion not verified' : observed.aiAnswer ? 'No clean target excerpt saved' : 'No AI Overview observed', source: 'captured_ai_overview' },
      metadata: referenceState(detail.metaJsonUrl, 'metaJsonUrl' in detail, 'Capture metadata', 'saved_metadata_reference', `/api/proof/${encodeURIComponent(p.id)}?kind=meta&format=receipt`),
      html: { state: 'unknown', label: 'HTML receipt not verified', source: 'not_independently_verified' },
      archive: referenceState(detail.dumpsTarUrl, 'dumpsTarUrl' in detail, 'Capture archive', 'saved_archive_reference'),
      aiRead: referenceState(aioSources.key, 'proxyMeta' in detail || 'proxyMeta' in p, 'AI page read', 'saved_ai_read_reference'),
    };
    return {
      id: pins[index].id,
      aiOverviewText: observed.aiAnswer && typeof p.aiOverviewText === 'string' ? p.aiOverviewText : null,
      aiCitations: observed.aiAnswer ? [...new Set(strings(p.aiCitations))] : [],
      localResults, localTop3, targetLocal, singleBusinessPanel, aiBusinesses, targetAiCard, aiEvidence, targetQuote, receiptStates,
      recordingAvailable: Boolean(videoReference),
      originalEvidenceUrl, authenticatedVideoUrl,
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
  const completed = selected(p => p.completed), localKnown = selected(p => p.localMeasured);
  const aiPresenceKnown = selected(p => p.aiPresenceMeasured), aiCitationKnown = selected(p => p.aiCitationMeasured);
  const comparable = selected(p => p.comparisonMeasured), unavailable = selected(p => !p.comparisonMeasured);
  const local = selected(p => p.top3), aio = selected(p => p.aiAnswer), cited = selected(p => p.citedInAi);
  const aiOnly = selected(p => p.overlap === 'ai_only'), unranked = selected(p => p.localMeasured && p.rank === null);
  const notFound = selected(p => p.localState === 'outside'), otherOneBox = selected(p => p.localState === 'other_onebox');
  const both = selected(p => p.overlap === 'both'), localOnly = selected(p => p.overlap === 'local_only'), neither = selected(p => p.overlap === 'neither');
  const either = comparable.filter(p => p.top3 || p.citedInAi), website = selected(p => byEvidence.get(p.id)?.parsedAi.presence.websiteCited === true);
  const comparisonLocal = metric(comparable.filter(p => p.top3), comparable.length);
  const comparisonAi = metric(comparable.filter(p => p.citedInAi), comparable.length);
  const ranked = pins.filter((p): p is Pin & { rank: number } => p.rank !== null);
  const rankSum = ranked.reduce((sum, p) => sum + p.rank, 0), average = ranked.length ? rankSum / ranked.length : null;
  const metrics = {
    completed: completed.length, total: n, failed: pins.filter(p => p.status === 'FAILED').length,
    localTop3: metric(local, localKnown.length), aiOverviewPresence: metric(aio, aiPresenceKnown.length), businessAiCoverage: metric(cited, aiCitationKnown.length),
    businessCitationGivenAio: { ...metric(cited, aio.filter(p => p.aiCitationMeasured).length), displayPercent: pct(cited.length, aio.filter(p => p.aiCitationMeasured).length)?.toFixed(1) ?? '—' },
    averageObservedRank: { value: average, display: average === null ? '—' : (Math.round((average + Number.EPSILON) * 10) / 10).toFixed(1), rankSum, denominator: ranked.length, notFound: notFound.length, unranked: unranked.length, otherOneBox: otherOneBox.length, excludesNotFound: true },
    aiOutsideTop3: { ...metric(aiOnly, comparable.length), denominatorOutsideTop3: comparable.length - comparisonLocal.count, percentAmongOutsideTop3: pct(aiOnly.length, comparable.length - comparisonLocal.count) },
    eitherSurface: metric(either, comparable.length), ownWebsiteCited: { ...metric(website, aiCitationKnown.length), granularity: 'location' },
    localNotFound: metric(notFound, localKnown.length), otherOneBox: metric(otherOneBox, localKnown.length), localUnranked: metric(unranked, localKnown.length),
    localUnrankedCited: metric(selected(p => p.localMeasured && p.rank === null && p.citedInAi), unranked.filter(p => p.aiCitationMeasured).length),
    aioUncited: metric(selected(p => p.aiCitationMeasured && p.aiAnswer && !p.citedInAi), aiCitationKnown.length), noAio: metric(selected(p => p.aiPresenceMeasured && !p.aiAnswer), aiPresenceKnown.length),
    noMapPackAt: selected(p => p.localMeasured && ['own_onebox', 'other_onebox', 'none'].includes(p.localState)).length,
    unavailable: metric(unavailable),
    comparison: { denominator: comparable.length, localTop3: comparisonLocal, aiCitation: comparisonAi,
      coverageDifferencePp: comparisonLocal.percent === null || comparisonAi.percent === null ? null : Number((comparisonAi.percent - comparisonLocal.percent).toFixed(2)) },
  };
  const bandNames: Record<string, string> = { top3: 'Top 3', ranks4to5: 'Ranks 4–5', ranks6to9: 'Ranks 6–9', ranks10to20: 'Ranks 10–20', not_found: '20+ · outside captured list', other_onebox: 'Single Business', not_applicable: 'No local result', unknown: 'Unavailable' };
  const rankBands = Object.entries(bandNames).map(([id, label]) => ({ id, label, ...metric(selected(p => p.rankBand === id)) })).filter(b => b.count > 0);
  const overlap = [
    { id: 'both', label: 'Both surfaces', ...metric(both) },
    { id: 'local_only', label: 'Local only', ...metric(localOnly) },
    { id: 'ai_only', label: 'AI beyond top 3', ...metric(aiOnly) },
    { id: 'neither', label: 'Neither surface', ...metric(neither) },
    { id: 'unknown', label: 'Not fully measured', ...metric(unavailable) },
  ];

  const competitorMap = new Map<string, { name: string; pinIds: Set<string> }>();
  evidencePins.forEach((e, index) => {
    if (!pins[index].localMeasured) return;
    // A saved OneBox winner or AI-name list is not a local top-three observation.
    for (const { name } of e.localTop3) {
      const key = norm(name);
      if (!key || key === norm(report.targetBusiness)) continue;
      const record = competitorMap.get(key) ?? { name, pinIds: new Set<string>() };
      record.pinIds.add(pins[index].id); competitorMap.set(key, record);
    }
  });
  const competitorDenominator = evidencePins.filter((e, index) => pins[index].localMeasured
    && (e.localResults.length > 0 || ['own_onebox', 'other_onebox', 'none'].includes(pins[index].localState))).length;
  const rivals = [...competitorMap.values()].map(r => ({ name: r.name, localTop3Count: r.pinIds.size, localTop3Denominator: competitorDenominator, localTop3Percent: pct(r.pinIds.size, competitorDenominator), averageObservedRank: null, aiCitationCount: null, pinIds: [...r.pinIds] }))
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
  const evidenceAvailability = {
    aiTextLocations: evidencePins.filter(p => Boolean(p.aiOverviewText)).length,
    parsedLocalLocations: evidencePins.filter(p => p.localResults.length > 0).length,
    targetLocalDetailLocations: evidencePins.filter(p => p.targetLocal !== null).length,
    aiBusinessNameLocations: evidencePins.filter(p => p.aiBusinesses.length > 0).length,
    cleanTargetQuoteLocations: evidencePins.filter(p => p.targetQuote !== null).length,
    originalRecordingReferences: evidencePins.filter(p => p.recordingAvailable).length,
    metadataReferences: evidencePins.some(p => p.receiptStates.metadata.state !== 'unknown')
      ? evidencePins.filter(p => p.receiptStates.metadata.state === 'available').length : null,
    recordingsEmbedded: false, recordingsReplayed: false,
  };

  return {
    data: {
      schemaVersion: '2.1',
      scan: {
        business: report.targetBusiness, query: report.keyword, city: report.city, state: report.stateCode,
        market: [report.city, report.stateCode].filter(Boolean).join(', '), website: report.targetDomain ?? null,
        surface: 'Google search in Chrome', captureNetwork: report.network ?? null, aiTrackingEnabled: report.trackAiOverviews !== false, status: report.status, createdAt, dateLabel,
        createdAtLabel: `${dateLabel} · ${timeLabel}`, timestampMeaning: 'Scan creation time. Individual capture start times are provided with evidence where recorded.', sourceUrl,
        gridSize: report.gridSize, spacingKm: report.spacingKm, spacingMiles, spacingLabel: `${spacingDisplay} mi between adjacent locations`,
        center: { lat: report.centerLat, lng: report.centerLng }, totalPins: n, plannedPins: report.totalPins, completedPins: completed.length, failedPins: metrics.failed,
      },
      metrics, pins, rankBands, overlap, rivals, citationSites, evidenceAvailability,
      findings: [
        { id: 'ai-beyond-local', title: 'AI visibility beyond the local top three', text: `Cited at ${aiOnly.length} locations outside the local top three. Present on either surface at ${either.length} of ${comparable.length} locations with both outcomes measured.`, filterId: 'ai_only', count: aiOnly.length },
      ],
      provenance: {
        source: 'Authorized runtime scan records and saved extracted evidence',
        methods: ['Each rate uses locations where that outcome was measured; incomplete and unknown observations are excluded from its denominator.', 'AI results are unavailable when tracking was disabled. Earlier captures retain both positive and negative saved inclusion readings without inventing card positions or richer evidence.', 'The four visibility categories and coverage comparison use locations with both local and AI inclusion measured.', 'Single-business panels are distinguished from local-list misses; 20+ is a display category, not an invented numeric rank.', 'The original report remains the source for capture playback.'],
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
