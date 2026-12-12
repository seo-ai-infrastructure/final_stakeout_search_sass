import type { mapPrivateChromeReport } from './mapChromeReport';

type Report = ReturnType<typeof mapPrivateChromeReport>;
type Pin = Report['data']['pins'][number];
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

/** Spotlight choices are derived from the authorized observations, not a hard-coded case study. */
export function executiveSpotlightCandidates(report: Report) {
  const evidence = new Map(report.evidence.pins.map(row => [row.id, row]));
  const rows = report.data.pins.flatMap(pin => {
    const proof = evidence.get(pin.id);
    return pin.citedInAi && proof?.recordingAvailable && proof.businessCard?.position === 1
      ? [{ pin, proof }] : [];
  });
  const verified = (proof: Evidence) => proof.parsedAi.presence.websiteCited ? 1 : 0;
  const center = (report.data.scan.gridSize - 1) / 2;
  const distance = (pin: Pin) => (pin.row - center) ** 2 + (pin.col - center) ** 2;
  const offPack = rows.filter(({ pin }) => pin.rank !== null && pin.rank > 3)
    .sort((a, b) => verified(b.proof) - verified(a.proof) || b.pin.rank! - a.pin.rank! || a.pin.id.localeCompare(b.pin.id))[0];
  const topThree = rows.filter(({ pin }) => pin.top3)
    .sort((a, b) => verified(b.proof) - verified(a.proof) || distance(a.pin) - distance(b.pin) || a.pin.id.localeCompare(b.pin.id))[0];
  return [offPack, topThree].filter((value): value is NonNullable<typeof value> => !!value).map(({ pin, proof }) => ({
    locationId: pin.id,
    title: `${gridSector(pin, report.data.scan.gridSize)} · ${pin.top3 ? 'both surfaces' : 'AI beyond top three'}`,
    localLabel: `Local #${pin.rank}`,
    aiLabel: `AI card ${proof.businessCard!.position} of ${proof.businessCard!.total}`,
    excerpt: cleanExecutiveExcerpt(proof.aiOverviewText, report.data.scan.business),
    receiptUrl: proof.originalEvidenceUrl,
    recordingAvailable: proof.recordingAvailable,
  }));
}

/** Mobile capture is a device surface. Only verified telemetry can add a network claim. */
export function executiveCaptureBadge(network: string | null): string {
  if (network === 'mobile') return 'Chrome Search · mobile network';
  if (network === 'residential') return 'Chrome Search · residential network';
  if (network === 'mix') return 'Chrome Search · mixed network';
  return 'Chrome Search · mobile capture';
}
