import type { Site, Snapshot } from './plan';

export const firstScanMessage = 'Complete at least one Chrome scan for this business to unlock Competitors.';
export const googleIdHelp =
  'It tells us which Google listing to follow. In Google Maps, open the business, click Share and copy the link.';
export type Place = { lat: number; lng: number; label: string; kind: string };

export function keywordsForSetup(input: string) {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of input.split(/[,\n]/)) {
    const term = raw.trim().replace(/\s+/g, ' ');
    if (!term || seen.has(term.toLowerCase())) continue;
    seen.add(term.toLowerCase());
    terms.push(term);
  }
  return terms;
}

export function coordinatePair(value: string): Place | null {
  const parts = value.trim().match(/^([+-]?\d{1,2}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)$/);
  if (!parts) return null;
  const lat = Number(parts[1]),
    lng = Number(parts[2]);
  if (Math.abs(lat) > 85 || Math.abs(lng) > 180) return null;
  return { lat, lng, label: lat + ', ' + lng, kind: 'Coordinates' };
}

export type Scope = { owner: string; siteId: string; snapshot: Pick<Snapshot, 'lat' | 'lng'> | null };
// A scan stores the business identity and origin rather than a SavedBusiness FK.
// Prefer the listing ID. Legacy scans without IDs must also match a known pin.
export function historyWhere(data: Scope, site: Site) {
  const at = (lat: number, lng: number) => ({
    centerLat: { gte: lat - 0.001, lte: lat + 0.001 },
    centerLng: { gte: lng - 0.001, lte: lng + 0.001 },
  });
  const locations = [at(site.centerLat, site.centerLng)];
  if (data.snapshot && data.siteId === site.id) locations.push(at(data.snapshot.lat, data.snapshot.lng));
  return {
    userId: data.owner,
    targetType: 'mobile_chrome',
    status: 'COMPLETED',
    targetBusiness: { equals: site.name, mode: 'insensitive' as const },
    ...(site.kgmid
      ? { OR: [{ targetKgmid: site.kgmid }, { targetKgmid: null, OR: locations }] }
      : { OR: locations }),
  };
}
