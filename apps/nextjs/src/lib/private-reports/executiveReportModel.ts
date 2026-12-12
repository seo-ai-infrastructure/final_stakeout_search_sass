import type { mapPrivateChromeReport } from './mapChromeReport';

type Report = ReturnType<typeof mapPrivateChromeReport>;
type Data = Report['data'];
type Pin = Data['pins'][number];
type Evidence = Report['evidence']['pins'][number];

/** Remove extraction markers and standalone browser controls, never invent missing source text. */
export function cleanExecutiveExcerpt(value: string | null, business: string, limit = 145): string {
  if (!value) return '';
  const text = value.replace(/\[Highlight (?:start|end)\]/gi, '')
    .split(/\r?\n/).filter(line => !/^(share|related results|call|directions|website)$/i.test(line.trim()))
    .join(' ').replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
  const at = text.toLocaleLowerCase('en-US').indexOf(business.toLocaleLowerCase('en-US'));
  if (at < 0) return '';
  const source = at < 80 ? text : text.slice(at);
  // Prefer the first complete sentence when it fits. Decimal ratings are not sentence boundaries.
  const sentence = source.match(/^.*?[.!?](?=\s+(?:[A-Z·]|$)|$)/)?.[0];
  if (sentence && sentence.length <= limit && sentence.toLowerCase().includes(business.toLowerCase())) return sentence;
  if (source.length <= limit) return source;
  const truncated = source.slice(0, limit).replace(/\s+\S*$/, '').replace(/[ ,;:—–-]+$/, '');
  return truncated + '…';
}

export function gridSector(pin: Pick<Pin, 'row' | 'col'>, size: number): string {
  const middle = (size - 1) / 2, vertical = pin.row - middle, horizontal = pin.col - middle;
  if (!vertical && !horizontal) return 'Center';
  if (Math.abs(horizontal) >= 1.8 * Math.abs(vertical)) return horizontal < 0 ? 'West' : 'East';
  if (Math.abs(vertical) >= 1.8 * Math.abs(horizontal)) return vertical < 0 ? 'North' : 'South';
  return (vertical < 0 ? 'North' : 'South') + (horizontal < 0 ? 'west' : 'east');
}

/** Labels describe the captured surface. Missing evidence is never a rank. */
export function executiveLocalLabel(pin: Pick<Pin, 'localState' | 'localMeasured' | 'rank'>): string {
  if (!pin.localMeasured || pin.localState === 'unknown') return 'Unavailable';
  if (pin.localState === 'other_onebox' || pin.localState === 'own_onebox') return 'Single Business';
  if (pin.localState === 'none') return 'No local result';
  if (pin.localState === 'outside') return '20+';
  return pin.rank === null ? 'Unavailable' : String(pin.rank);
}

/** Small headline model makes partial / zero-AI scans as explicit as strong AI coverage. */
export function executiveHeadline(data: Data) {
  const m = data.metrics, comparable = m.comparison.denominator;
  if (!comparable) return {
    value: m.unavailable.count, label: 'UNAVAILABLE', kicker: 'EVIDENCE COVERAGE',
    title: 'Complete the evidence before comparing coverage.',
    detail: `None of the ${data.pins.length} recorded locations has both a measured local result and AI citation outcome. Individual metrics below use their available observations.`,
  };
  if (m.aiOutsideTop3.count > 0) return {
    value: m.aiOutsideTop3.count, label: 'LOCATIONS', kicker: 'ADDITIONAL AI VISIBILITY',
    title: 'AI sees you beyond the top three.',
    detail: `Your business was cited in AI at ${m.aiOutsideTop3.count} locations outside the local top three, extending observed visibility to ${m.eitherSurface.count} of ${comparable} comparable locations across the two surfaces.`,
  };
  const both = data.overlap.find(row => row.id === 'both')?.count ?? 0;
  if (both) return {
    value: both, label: 'LOCATIONS', kicker: 'OVERLAPPING VISIBILITY',
    title: 'Local and AI visibility overlap.',
    detail: `Your business appeared in both the local top three and AI answers at ${both} locations. At least one surface showed the business at ${m.eitherSurface.count} of ${comparable} comparable locations.`,
  };
  if (m.eitherSurface.count) return {
    value: m.eitherSurface.count, label: 'LOCATIONS', kicker: 'LOCAL VISIBILITY BASELINE',
    title: 'Local visibility sets your starting point.',
    detail: `Your business reached the local top three at ${m.eitherSurface.count} of ${comparable} comparable locations. No AI business citation was observed in that same measured group.`,
  };
  return {
    value: comparable, label: 'MEASURED GAPS', kicker: 'VISIBILITY OPPORTUNITY',
    title: 'The visibility gaps are ready for review.',
    detail: `No local top-three result or AI business citation was observed at the ${comparable} comparable locations. Use the captured winners and service relevance to set the next priorities.`,
  };
}

/** Spotlight choices are derived from authorized evidence, not a hard-coded case study. */
export function executiveSpotlightCandidates(report: Report) {
  const evidence = new Map(report.evidence.pins.map(row => [row.id, row]));
  const rows = report.data.pins.flatMap(pin => {
    const proof = evidence.get(pin.id);
    if (!pin.completed || !proof) return [];
    const excerpt = pin.citedInAi ? cleanExecutiveExcerpt(proof.targetQuote?.text ?? proof.aiOverviewText, report.data.scan.business) : '';
    return proof.recordingAvailable || excerpt || proof.localResults.length || proof.singleBusinessPanel
      ? [{ pin, proof, excerpt }] : [];
  });
  const verified = (proof: Evidence) => proof.parsedAi.presence.websiteCited ? 1 : 0;
  const center = (report.data.scan.gridSize - 1) / 2;
  const distance = (pin: Pin) => (pin.row - center) ** 2 + (pin.col - center) ** 2;
  // Preserve the strongest off-pack / central top-three pair when verified #1 cards exist.
  const firstCards = rows.filter(({ pin, proof }) => pin.citedInAi && proof.recordingAvailable && proof.businessCard?.position === 1);
  const offPack = firstCards.filter(({ pin }) => pin.rank !== null && pin.rank > 3)
    .sort((a, b) => verified(b.proof) - verified(a.proof) || b.pin.rank! - a.pin.rank! || a.pin.id.localeCompare(b.pin.id))[0];
  const topThree = firstCards.filter(({ pin }) => pin.top3)
    .sort((a, b) => verified(b.proof) - verified(a.proof) || distance(a.pin) - distance(b.pin) || a.pin.id.localeCompare(b.pin.id))[0];
  const selected = [offPack, topThree].filter((value): value is NonNullable<typeof value> => !!value);
  const evidenceScore = (row: typeof rows[number]) => Number(Boolean(row.excerpt)) * 4 + Number(row.proof.recordingAvailable) * 2 + Number(Boolean(row.proof.businessCard));
  const fallback = [...rows].sort((a, b) => evidenceScore(b) - evidenceScore(a)
    || Number(b.pin.overlap === 'ai_only') - Number(a.pin.overlap === 'ai_only')
    || distance(a.pin) - distance(b.pin) || a.pin.id.localeCompare(b.pin.id));
  for (const row of fallback) {
    if (selected.length >= 2) break;
    if (!selected.some(item => item.pin.id === row.pin.id)) selected.push(row);
  }
  return selected.map(({ pin, proof, excerpt }) => {
    const local = executiveLocalLabel(pin);
    const context = proof.recordingAvailable
      ? 'A recording is attached to this coordinate. Open the saved capture to inspect the observed local result and AI state.'
      : proof.localResults.length
        ? `The saved local list contains ${proof.localResults.length} entries at this coordinate. Open the source evidence to inspect the recorded businesses.`
        : proof.singleBusinessPanel ? `The saved Single Business panel shows ${proof.singleBusinessPanel.name}.` : 'This excerpt comes from the saved AI answer for this coordinate.';
    const observedSurface = pin.overlap === 'both' ? 'both surfaces' : pin.overlap === 'ai_only' ? 'AI beyond top three'
      : pin.overlap === 'local_only' ? 'local top three' : pin.overlap === 'neither' ? 'measured gap' : 'available evidence';
    const aiLabel = proof.businessCard ? `AI card ${proof.businessCard.position} of ${proof.businessCard.total}`
      : !pin.aiPresenceMeasured ? 'AI unavailable' : !pin.aiAnswer ? 'No AI Overview'
        : !pin.aiCitationMeasured ? 'AI inclusion unverified' : pin.citedInAi ? 'AI cited' : 'Not AI cited';
    return {
      locationId: pin.id,
      title: `${gridSector(pin, report.data.scan.gridSize)} · ${observedSurface}`,
      localLabel: /^\d+$/.test(local) ? `Local #${local}` : local === '20+' ? 'Local 20+' : local,
      aiLabel, excerpt, context,
      receiptUrl: proof.originalEvidenceUrl,
      recordingAvailable: proof.recordingAvailable,
      captureLabel: proof.recordingAvailable ? 'Recording attached · original capture link' : 'Saved search evidence · video not attached',
    };
  });
}

/** Mobile capture is a device surface. Only verified telemetry can add a network claim. */
export function executiveCaptureBadge(network: string | null): string {
  if (network === 'mobile') return 'Chrome Search · mobile network';
  if (network === 'residential') return 'Chrome Search · residential network';
  if (network === 'mix') return 'Chrome Search · mixed network';
  return 'Chrome Search · mobile capture';
}
