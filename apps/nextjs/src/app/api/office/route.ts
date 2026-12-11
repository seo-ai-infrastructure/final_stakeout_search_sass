import { db } from '@stakeout/db';
import { getAuthenticatedUser, getSignedInUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeAccess, officeRequest, officeResponse } from '@/lib/officeAccess';
import { getOfficeBillingStatus } from '@/lib/officeBilling';
import { clientMerges } from '@stakeout/core/clients';
import { clientName } from '@stakeout/core/clientNames';
import { bindPlatformScan, platformScanBindings } from '@stakeout/core/platformClients';
import { validOfficeRequestKey } from '@stakeout/core/platformIdentity';
import { InputError } from '@stakeout/core/grid';
import { createOfficeWorkOrder, getOfficeWorkerHealth, listOfficeWorkOrders } from '@stakeout/core/officeRuntime';
import { resolveOfficeModelSelection } from '@stakeout/core/officeModelStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    const [scans, orders, worker, access, merges, billing] = await Promise.all([
      db.gridScan.findMany({ where: { userId: user.id, status: { in: ['COMPLETED', 'PARTIAL'] }, completedPins: { gt: 0 } },
        orderBy: { createdAt: 'desc' }, take: 200,
        select: { id: true, campaignId: true, targetBusiness: true, keyword: true, status: true, targetType: true,
          createdAt: true, completedAt: true, completedPins: true, totalPins: true, city: true, stateCode: true,
          network: true, targetPlaceId: true, targetKgmid: true, targetDomain: true, centerLat: true, centerLng: true,
          gridSize: true, spacingKm: true, phoneModel: true, ispMode: true, isps: true, trackAiOverviews: true,
          _count: { select: { pins: { where: { status: 'COMPLETED', OR: [{ hasAiOverview: true }, { insights: { path: ['ai', 'presence', 'status'], equals: 'parsed' } }] } } } } } }),
      listOfficeWorkOrders(user.id, { limit: 50 }), getOfficeWorkerHealth(), officeAccess(user), clientMerges(user.id), getOfficeBillingStatus(user.id),
    ]);
    const bindings = await platformScanBindings(user.id, scans.map((scan) => scan.id));
    return officeResponse({
      scans: scans.map(({ _count, ...scan }) => ({ ...scan, hasSavedAiEvidence: (_count?.pins ?? 0) > 0, client: clientName(scan.targetBusiness, merges), ...bindings[scan.id] })),
      orders, worker, billing, capabilities: { ...access, analysisMode: 'verified-evidence', phoneSessionsPerReview: 0, supportsOptionalModelInterpretation: true },
    });
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    const actor = await getSignedInUser();
    const body = await officeRequest(req);
    const access = await officeAccess(user);
    if (!access.canAnalyze) throw new InputError(access.note, 403);
    if (typeof body.scanId !== 'string' || body.scanId.length > 100 || !body.scanId) throw new InputError('Choose a completed scan.');
    if (!validOfficeRequestKey(body.requestKey)) throw new InputError('Refresh the page and try assigning the scan again.');
    const baselineScanId = body.baselineScanId === undefined || body.baselineScanId === null || body.baselineScanId === '' ? null : body.baselineScanId;
    if (baselineScanId !== null && (typeof baselineScanId !== 'string' || baselineScanId.length > 100)) throw new InputError('Choose a valid baseline scan.');
    const analysisMode = body.analysisMode ?? 'verified';
    if (analysisMode !== 'verified' && analysisMode !== 'ai-assisted') throw new InputError('Choose a supported analysis mode.');
    const worker = analysisMode === 'ai-assisted' ? await getOfficeWorkerHealth() : undefined;
    if (analysisMode === 'ai-assisted' && !worker?.supportsModelInterpretation) {
      throw new InputError('AI interpretation is getting connected. You can still create a verified evidence brief.', 409);
    }
    // Funding, model and credential identity are resolved on the server. The browser cannot
    // supply a model, spend ceiling, foreign credential or a different account's connection.
    const modelSelection = analysisMode === 'ai-assisted' ? await resolveOfficeModelSelection(user.id) : undefined;
    if (modelSelection?.provider === 'google' && !worker?.supportsGoogleCloud) {
      throw new InputError('Google Cloud analysis will be available when the updated Office worker connects. You can still create a verified evidence brief.', 409);
    }
    if (modelSelection?.provider === 'anthropic' && modelSelection.anthropic && !worker?.supportsClaudeWorkspace) {
      throw new InputError('Claude workspace analysis will be available when the updated Office worker connects. You can still create a verified evidence brief.', 409);
    }
    const binding = await bindPlatformScan(user.id, body.scanId);
    const order = await createOfficeWorkOrder({ userId: user.id, actorId: actor.id, scanId: body.scanId,
      baselineScanId, requestKey: body.requestKey, analysisMode, modelSelection, ...binding });
    return officeResponse({ order }, 202);
  } catch (error) { return errorResponse(error); }
}
