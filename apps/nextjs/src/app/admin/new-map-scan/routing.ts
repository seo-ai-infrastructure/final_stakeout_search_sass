type Params = Record<string, string | string[] | undefined>;
// Existing paid handoffs, retries, other scan surfaces and deep links keep
// the wizard that understands their prefilled values.
export function usesClassic(params: Params) {
  return (
    params.builder === 'classic' ||
    (!!params.surface && params.surface !== 'mobile_chrome') ||
    ['business', 'from', 'kw', 'near', 'name', 'lat', 'lng', 'grid', 'miles', 'placeId'].some(
      (key) => !!params[key],
    )
  );
}
export function pendingSetup(raw: string | null, now: number) {
  if (!raw) return false;
  try {
    const { at, q } = JSON.parse(raw);
    return typeof q === 'string' && q.length > 0 && Number(at) <= now && now - Number(at) < 3600000;
  } catch {
    return false;
  }
}
