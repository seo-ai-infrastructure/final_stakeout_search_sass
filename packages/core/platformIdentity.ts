/** Stable source identities for the shared client directory. Names are presentation only. */
export type ScanIdentity = {
  id: string;
  campaignId: string;
  targetPlaceId?: string | null;
  targetKgmid?: string | null;
};

export function scanClientIdentity(scan: ScanIdentity): string {
  const place = scan.targetPlaceId?.trim();
  const kgmid = scan.targetKgmid?.trim();
  if (place) return 'google-place:' + place;
  if (kgmid) return 'google-entity:' + kgmid;
  // A campaign is an explicit scan relationship; a matching business name is not.
  return 'scan-campaign:' + (scan.campaignId || scan.id);
}

export function validOfficeRequestKey(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{16,100}$/.test(value);
}

export function sameOfficeOrigin(request: Request): boolean {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}
