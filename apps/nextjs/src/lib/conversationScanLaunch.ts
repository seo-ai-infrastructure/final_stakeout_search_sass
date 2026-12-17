import { createHash } from 'node:crypto';
import { db } from '@stakeout/db';
import { CONVERSATION_SURFACE, FINAL_XML_VERSION, exactPrompts, isFinalXmlCaptureComplete } from '@stakeout/core/conversationCapture';
import { conversationPilotPlan } from '@stakeout/core/conversationPilot';
import { InputError, market, parseSpec } from '@stakeout/core/grid';
import { listsEnabled, prepareGridProxies } from '@stakeout/core/proxyLists';
import { createScan, findLabConversationReplay } from '@stakeout/core/scans';
import { wakeWorker } from '@stakeout/core/wake';
import { conversationWorkerReadiness, withConversationLaunchLock } from './conversationLaunch';

// Supplied only by the server after rebuilding from a saved site and verified snapshot.
export type StudioPlan = {
  siteId: string; domain: string | null; kgmid: string | null;
  shape: string; miles: number; coordinates: [number, number][];
};
type LaunchMode = 'admin' | 'lab';

export function memberWorkerState(worker: Awaited<ReturnType<typeof conversationWorkerReadiness>>) {
  const ready = worker.ready && worker.labMemberScans && worker.version === FINAL_XML_VERSION;
  return {
    ready,
    supportedPointCounts: ready ? worker.supportedPointCounts : [],
    reason: ready ? null : 'The Conversation Loop worker is unavailable. Please try again shortly.',
  };
}

async function checkAdminPilot(userId: string, version: string | null) {
  const recent = await db.gridScan.findMany({
    where: {userId, targetType: CONVERSATION_SURFACE, totalPins: 1, status: {in: ['COMPLETED', 'PARTIAL', 'FAILED']}},
    orderBy: {createdAt: 'desc'}, take: 20, select: {status: true, pins: {select: {insights: true}}},
  });
  const proven = recent.some(scan => scan.pins.some(pin => {
    const progress = (pin.insights as {conversation?: {progress?: {
      turns?: {turn: string; exactPromptMatch: boolean | null; state: string}[];
      artifacts?: {name: string; contentType: string}[];
      recordingTerminal?: {reason: string};
    }}} | null)?.conversation?.progress;
    if (version === FINAL_XML_VERSION) return scan.status === 'COMPLETED' && isFinalXmlCaptureComplete(progress);
    const files = progress?.artifacts ?? [];
    return progress?.recordingTerminal?.reason === 'STOPPED'
      && progress.turns?.some(t => t.turn === 't01' && t.exactPromptMatch && t.state === 'CANDIDATE_UNVERIFIED')
      && files.some(f => f.name === 't01.copy_candidate.txt') && files.some(f => f.contentType === 'video/mp4')
      && files.some(f => /^t01_.*\.xml$/.test(f.name));
  }));
  if (!proven) throw new InputError('A receipt-backed single-point test is required before starting a multi-point pilot.', 409);
}

export async function launchConversationScan(userId: string, requestKey: string, input: unknown, mode: LaunchMode, studio?: StudioPlan) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Provide a conversation scan setup.');
  const body = input as Record<string, unknown>;
  let prompts: ReturnType<typeof exactPrompts>;
  try { prompts = exactPrompts(body.prompts); } catch { throw new InputError('Enter four nonempty prompts of at most 200 characters.'); }
  if (prompts.some(p => p !== p.trim())) throw new InputError('Remove leading or trailing whitespace from prompts.');
  if (mode === 'lab' && new Set(prompts.map(p => p.normalize('NFC').replace(/\s+/gu, ' ').toLowerCase())).size !== 4)
    throw new InputError('Enter four distinct prompts so each conversation turn can be verified.');
  const specInput = parseSpec({
    targetDomain: studio?.domain, targetKgmid: studio?.kgmid,
    targetType: 'mobile_google', keyword: prompts[0], targetBusiness: body.targetBusiness,
    centerLat: body.centerLat, centerLng: body.centerLng, gridSize: 3, spacingKm: 1.60934,
    ispMode: 'any', isps: [], trackAiOverviews: false, scheduleType: 'once', network: 'mobile',
  });
  // The server generates every pin. Member requests must explicitly choose a supported count.
  if (mode === 'lab' && body.pointCount == null) throw new InputError('Choose one point, nine points, or sixteen points.');
  if (studio && (mode !== 'lab' || studio.coordinates.length < 1 || studio.coordinates.length > 16 ||
      body.pointCount !== studio.coordinates.length || body.credits !== body.pointCount))
    throw new InputError('Review the selected locations and phone sessions again.', 409);
  const plan = studio ? {
    pointCount: studio.coordinates.length, shape: studio.shape, radiusMiles: null,
    gridSize: studio.coordinates.length <= 9 ? 3 : 5,
    pins: studio.coordinates.map(([lat,lng],i) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) >= 85 || Math.abs(lng) > 180)
        throw new InputError('Choose a location within the supported area.');
      const side = studio.coordinates.length <= 9 ? 3 : 5;
      return {lat,lng,rowIdx:Math.floor(i/side),colIdx:i%side,...market(lat,lng)};
    }),
  } : conversationPilotPlan(specInput, body);
  if (plan.pins.length !== plan.pointCount || plan.pins.length > 16) throw new InputError('A Conversation Loop scan supports up to 16 points.');
  if (plan.pins.some(p => Math.abs(p.lat) >= 85 || Math.abs(p.lng) > 180))
    throw new InputError('Move the map center so all requested points are within supported map bounds.');
  const spec = {...specInput, ...(studio ? {spacingKm:studio.miles*1.609344} : {}), gridSize: plan.gridSize, targetType: CONVERSATION_SURFACE, trackAiOverviews: false};
  const labCredits = mode === 'lab' ? body.credits : undefined;
  if (mode === 'lab' && !(typeof labCredits === 'number' && Number.isSafeInteger(labCredits) && labCredits > 0))
    throw new InputError('Confirm the current credit total before starting a scan.');
  const digest = createHash('sha256').update(JSON.stringify([
    ...(studio ? [studio] : []),
    prompts, spec.targetBusiness, spec.centerLat, spec.centerLng, plan.pointCount,
    ...(plan.pointCount === 16 ? [plan.shape, plan.radiusMiles] : []),
    ...(mode === 'lab' ? [labCredits] : []),
  ])).digest('hex');
  // Hash the member's client key before using it as a prefix; keys may themselves contain colons.
  const prefix = mode === 'lab'
    ? userId + ':lab-conversation:' + createHash('sha256').update(requestKey).digest('hex') + ':'
    : userId + ':conversation:' + requestKey + ':';
  const key = prefix + digest;
  const replay = () => mode === 'lab'
    ? findLabConversationReplay(db, userId, prefix, key)
    : db.gridScan.findUnique({where: {requestKey: key}});
  const previous = await replay();
  if (previous?.userId === userId && previous.targetType === CONVERSATION_SURFACE) return previous.id;

  const worker = await conversationWorkerReadiness();
  const capacity = mode === 'lab' ? memberWorkerState(worker) : worker;
  if (!capacity.ready) throw new InputError(capacity.reason ?? 'Conversation worker unavailable.', 503);
  if (!capacity.supportedPointCounts.includes(plan.pointCount))
    throw new InputError('The worker is still updating for this point count. Wait for its ready status, then retry.', 503);

  return withConversationLaunchLock(userId, async () => {
    const committed = await replay();
    if (committed?.userId === userId && committed.targetType === CONVERSATION_SURFACE) return committed.id;
    const open = await db.gridScan.count({where: {userId, targetType: CONVERSATION_SURFACE, status: {in: ['QUEUED','RUNNING','SCHEDULED']}}});
    if (open) throw new InputError('A conversation scan is already running.', 409);
    if (mode === 'admin' && plan.pointCount > 1) await checkAdminPilot(userId, worker.version);
    const pins = plan.pins.map((pin, index) => ({...pin, insights: {conversation: {
      prompts, templateVersion: worker.version, plan: {pointCount: plan.pointCount, shape: plan.shape, radiusMiles: plan.radiusMiles, number: index + 1},
    }}}));
    if (listsEnabled()) {
      const {market: selected} = await prepareGridProxies(market(spec.centerLat, spec.centerLng), pins.map(({city,stateCode}) => ({city,stateCode})), spec.isps);
      spec.proxyRegion = selected.region; spec.proxyCity = selected.city;
    }
    const scan = await createScan(userId, spec, key, undefined, pins,
      typeof labCredits === 'number' ? {labConversation: {credits: labCredits, requestPrefix: prefix, ...(studio ? {studio:true as const} : {})}} : {free: true});
    // A committed scan is also picked up by the regular dispatcher if the wake signal fails.
    await wakeWorker(mode === 'lab' ? 'Lab Conversation Loop scan' : 'conversation evidence pilot').catch(() => undefined);
    return scan.id;
  });
}
