import { InputError } from './grid';
import { assertAppleTestReady } from './adminTest';
import { packageEnds } from './networkChoice';
import { requestKeyValid } from './requestKey';

export const ADMIN_RESIDENTIAL_ALLOWANCE_BYTES = 60_000_000;
export const ADMIN_RESIDENTIAL_RESERVE_BYTES = 300_000_000;

export function adminTestNetwork(targetType: string, points: number, network: unknown): 'mobile' | 'residential' {
  if (network === undefined || network === 'mobile') return 'mobile';
  if (network !== 'residential') throw new InputError('Choose mobile or residential for this test.');
  if (targetType !== 'mobile_apple' || points !== 1)
    throw new InputError('Residential comparison is available for one Apple Maps test point only.');
  return 'residential';
}

type ComparisonScan = {
  userId: string; requestKey: string | null; network: string; targetType: string;
  totalPins: number; creditsCharged: number; scheduleType: string;
  scheduleCron: string | null; laneOnly: boolean; gridSize: number; spacingKm: number;
};

/** Persisted identity only; the worker separately checks the owner's current ADMIN role. */
export function isAdminResidentialTest(scan: ComparisonScan) {
  const prefix = scan.userId + ':test:';
  return scan.network === 'residential' && scan.targetType === 'mobile_apple' &&
    scan.totalPins === 1 && scan.creditsCharged === 0 && scan.scheduleType === 'once' &&
    scan.scheduleCron === null && !scan.laneOnly && scan.gridSize === 3 && scan.spacingKm === 1.60934 &&
    Boolean(scan.requestKey?.startsWith(prefix) && requestKeyValid(scan.requestKey.slice(prefix.length)));
}

export const adminTestAttempts = (scan: ComparisonScan, normalAttempts = 3) => scan.targetType === 'mobile_conversation' || isAdminResidentialTest(scan) ? 1 : normalAttempts;

export type ResidentialComparisonHealth = {
  at?: string;
  appleMaps?: { ready?: boolean; reason?: string | null; captureMode?: string; adminResidentialComparison?: boolean };
  proxySellerKey?: boolean;
  proxyProviders?: string[];
  traffic?: { at?: string; leftBytes: number | null; expires?: string | null } | null;
};
export type ResidentialComparisonReceipt = {
  kind: 'admin_apple_residential_comparison'; network: 'residential'; attempts: 1;
  allowanceBytes: number; reserveBytes: number; balanceBytes: number; balanceAt: string;
  packageEndsAt: number; budgetBefore?: number; budgetAfter?: number;
};

/** This separate admission allowance never changes the normal half-GB overflow threshold. */
export function residentialComparisonReceipt(health: ResidentialComparisonHealth | null, now = Date.now()): ResidentialComparisonReceipt {
  assertAppleTestReady(health, now);
  if (health?.appleMaps?.captureMode !== 'adb_chrome')
    throw new InputError('The controlled Apple Chrome capture mode must be ready for this comparison.', 503);
  if (health.appleMaps.adminResidentialComparison !== true)
    throw new InputError('The worker update for residential comparisons is not ready yet. Wait for its next status update.', 503);
  if (!health.proxySellerKey || !health.proxyProviders?.includes('proxyseller'))
    throw new InputError('The existing residential provider is not ready for this comparison.', 503);
  const at = Date.parse(health.traffic?.at ?? '');
  const left = health.traffic?.leftBytes;
  const ends = packageEnds(health.traffic?.expires);
  if (!Number.isFinite(at) || now - at > 15 * 60_000 || at > now + 30_000 ||
    typeof left !== 'number' || !Number.isSafeInteger(left) || ends === null || ends <= now)
    throw new InputError('A fresh residential package balance and valid expiry are required for this comparison.', 503);
  if (left - ADMIN_RESIDENTIAL_ALLOWANCE_BYTES < ADMIN_RESIDENTIAL_RESERVE_BYTES)
    throw new InputError('This comparison needs a 60 MB allowance while preserving the 300 MB residential reserve.', 503);
  return {
    kind: 'admin_apple_residential_comparison', network: 'residential', attempts: 1,
    allowanceBytes: ADMIN_RESIDENTIAL_ALLOWANCE_BYTES, reserveBytes: ADMIN_RESIDENTIAL_RESERVE_BYTES,
    balanceBytes: left, balanceAt: health.traffic!.at!, packageEndsAt: ends,
  };
}

export const residentialReservationKey = (requestKey: string) => 'stakeout:apple-residential-test:' + requestKey;

export function readResidentialReservation(value: string | null, current: ResidentialComparisonReceipt): ResidentialComparisonReceipt {
  let receipt: ResidentialComparisonReceipt | null = null;
  try { receipt = value ? JSON.parse(value) : null; } catch { /* fail closed below */ }
  if (!receipt || receipt.kind !== current.kind || receipt.network !== 'residential' || receipt.attempts !== 1 ||
    receipt.allowanceBytes !== ADMIN_RESIDENTIAL_ALLOWANCE_BYTES || receipt.reserveBytes !== ADMIN_RESIDENTIAL_RESERVE_BYTES ||
    receipt.packageEndsAt !== current.packageEndsAt || !Number.isSafeInteger(receipt.budgetAfter) ||
    (receipt.budgetAfter ?? 0) < ADMIN_RESIDENTIAL_RESERVE_BYTES)
    throw new Error('ADMIN_RESIDENTIAL_RESERVATION_MISSING Start a new comparison with a current data allowance.');
  return receipt;
}

// Hold allowances conservatively for the prepaid package; never refund an estimate after a
// failed capture. A lower fresh balance tightens this ledger, and concurrent launches are atomic.
export const RESERVE_RESIDENTIAL_TEST_LUA = `
local prior = redis.call('GET', KEYS[2])
if prior then return prior end
local available = math.min(tonumber(ARGV[1]), tonumber(redis.call('GET', KEYS[1])) or tonumber(ARGV[1]))
local after = available - tonumber(ARGV[2])
if after < tonumber(ARGV[3]) then return nil end
local receipt = cjson.decode(ARGV[4])
receipt.budgetBefore = available
receipt.budgetAfter = after
local encoded = cjson.encode(receipt)
redis.call('SET', KEYS[1], tostring(after), 'EX', ARGV[5])
redis.call('SET', KEYS[2], encoded, 'EX', ARGV[5])
return encoded
`;

type BudgetStore = { eval(script: string, numberOfKeys: number, ...args: (string | number)[]): Promise<unknown> };
export async function reserveResidentialComparison(store: BudgetStore, requestKey: string, receipt: ResidentialComparisonReceipt, now = Date.now()) {
  const ttl = Math.max(60, Math.ceil((receipt.packageEndsAt - now) / 1000) + 86400);
  const value = await store.eval(RESERVE_RESIDENTIAL_TEST_LUA, 2,
    'stakeout:apple-residential-budget:' + receipt.packageEndsAt, residentialReservationKey(requestKey),
    receipt.balanceBytes, receipt.allowanceBytes, receipt.reserveBytes, JSON.stringify(receipt), ttl);
  if (typeof value !== 'string') throw new InputError('The residential comparison allowance is already reserved. The 300 MB reserve is protected.', 503);
  return JSON.parse(value) as ResidentialComparisonReceipt;
}
