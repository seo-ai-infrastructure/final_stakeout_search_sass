import { buildGrid, InputError, type ScanSpec } from './grid';

/** Admin tests stay bounded: one centre point, or an Apple-only nine-point demo. */
export function adminTestPins(spec: ScanSpec, testPoints: unknown) {
  const count = testPoints === undefined ? 1 : testPoints;
  if (count !== 1 && count !== 9) throw new InputError('Choose one test point or a 3 × 3 Apple Maps grid.');
  if (count === 9 && spec.targetType !== 'mobile_apple')
    throw new InputError('The nine-point test is available for Apple Maps only.');
  if (spec.gridSize !== 3 || spec.spacingKm !== 1.60934 || spec.scheduleType !== 'once')
    throw new InputError('Admin tests use a one-time 3 × 3 grid with one-mile spacing.');
  const pins = buildGrid(spec);
  return count === 9 ? pins : [pins[4]];
}

type AppleTestHealth = {
  at?: string;
  appleMaps?: { ready?: boolean; reason?: string | null };
};

/** Configuration readiness is a prerequisite; the first capture still proves the template. */
export function assertAppleTestReady(health: AppleTestHealth | null, now = Date.now()) {
  const at = Date.parse(health?.at ?? '');
  if (!Number.isFinite(at) || now - at > 120_000 || at > now + 30_000)
    throw new InputError('Apple Maps worker status is unavailable or out of date. Wait for the worker to reconnect, then retry.', 503);
  if (health?.appleMaps?.ready !== true)
    throw new InputError(health?.appleMaps?.reason || 'The Apple Maps capture template is not ready on the worker yet.', 503);
}

/** One idempotency key cannot silently change the searches, chosen phone, or network. */
export function assertAdminTestReplay(
  scan: { totalPins: number; phoneModel: string; network?: string },
  pins: number,
  phoneModel: string,
  network?: string,
) {
  if (scan.totalPins !== pins || scan.phoneModel !== phoneModel || (network !== undefined && scan.network !== network))
    throw new InputError('Request key already used for a different test. Start a new test to change its settings.', 409);
}
