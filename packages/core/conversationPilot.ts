import { FINAL_XML_VERSION, supportedConversationVersion } from './conversationCapture';
import { conversationDemoPoints, CONVERSATION_SHAPES, type ConversationShape } from './conversationPlacement';
import { adminTestPins } from './adminTest';
import { buildGrid, InputError, market, type ScanSpec } from './grid';

export const CONVERSATION_PILOT_COUNTS = [1, 9, 16] as const;
// Paid grids can have exclusions. Keep the free canary and classic preset inputs strict.
export const PAID_CONVERSATION_COUNTS = Array.from({length:16}, (_,i) => i+1);
export function paidConversationCount(n: number) {
  if (!PAID_CONVERSATION_COUNTS.includes(n)) throw new InputError('Choose 1–16 locations.');
}
export type ConversationPilotCount = typeof CONVERSATION_PILOT_COUNTS[number];
export function conversationPilotCount(value: unknown): ConversationPilotCount {
  if (!(CONVERSATION_PILOT_COUNTS as readonly unknown[]).includes(value))
    throw new InputError('Choose one point, nine points, or sixteen points.');
  return value as ConversationPilotCount;
}

/** The selected plan is regenerated on the server; arbitrary client coordinates are not trusted. */
export function conversationPilotPlan(spec: ScanSpec, input: { pointCount?: unknown; shape?: unknown; radiusMiles?: unknown }) {
  const pointCount = conversationPilotCount(input.pointCount ?? 1);
  if (pointCount !== 16) return {
    pointCount, gridSize: 3, shape: null, radiusMiles: null,
    pins: pointCount === 9 ? buildGrid(spec) : adminTestPins(spec, 1),
  };
  const shape = input.shape ?? 'balance', radiusMiles = input.radiusMiles ?? 5;
  if (!CONVERSATION_SHAPES.some(option => option.id === shape))
    throw new InputError('Choose a supported conversation layout.');
  if (typeof radiusMiles !== 'number' || !Number.isFinite(radiusMiles) || radiusMiles < 0.1 || radiusMiles > 30)
    throw new InputError('Choose a radius between 0.1 and 30 miles.');
  const points = conversationDemoPoints(shape as ConversationShape, pointCount,
    { lat: spec.centerLat, lng: spec.centerLng }, radiusMiles);
  // Row/column values are stable storage/display slots for the selected placement.
  // The physical coordinates, not these slots, define the actual sampling layout.
  return {
    pointCount, gridSize: 5, shape: shape as ConversationShape, radiusMiles,
    pins: points.map((point, index) => ({ rowIdx: Math.floor(index / 5), colIdx: index % 5,
      lat: point.lat, lng: point.lng, ...market(point.lat, point.lng) })),
  };
}

type ConversationHealth = {
  at?: string;
  mobileLanes?: unknown;
  meteredForAll?: unknown;
  conversation?: { ready?: boolean; labMemberScans?: boolean; version?: string | null; supportedPointCounts?: unknown };
};

/** A matching template alone cannot advertise a count an older worker would reject. */
export function conversationPilotReadiness(health: ConversationHealth | null, now = Date.now()) {
  const age = now - Date.parse(health?.at ?? '');
  const reason = !(Number.isFinite(age) && age >= -30_000 && age < 120_000) ? 'Worker heartbeat unavailable or stale.' :
    !supportedConversationVersion(health?.conversation?.version) ? 'Conversation template version mismatch. Use a supported video-first or final-XML template.' :
    health?.conversation?.ready !== true ? 'No eligible ADB conversation device or template unavailable.' :
    !Boolean(health.mobileLanes || health.meteredForAll) ? 'No mobile data lane available.' : null;
  const ready = reason === null;
  const advertised = health?.conversation?.supportedPointCounts;
  // The previous single-point worker can still serve one point during a rolling deploy.
  const supportedPointCounts = ready ? PAID_CONVERSATION_COUNTS.filter(count =>
    Array.isArray(advertised) ? advertised.includes(count) : count === 1) : [];
  const version = health?.conversation?.version ?? null;
  const labMemberScans = ready && version === FINAL_XML_VERSION && health?.conversation?.labMemberScans === true;
  return { ready, reason, version, supportedPointCounts, labMemberScans };
}
