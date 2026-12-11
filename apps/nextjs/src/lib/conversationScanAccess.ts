import { db } from '@stakeout/db';
import { CONVERSATION_SURFACE, SAFE_ID } from '@stakeout/core/conversationCapture';
import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser, getSignedInUser } from './auth';
import type { ConversationReceipt } from '@stakeout/core/conversationCapture';
import type { ConversationReport, ConversationReportProgress } from './conversationReport';
import { conversationReportPinStatus } from './conversationReport';

type Pin = ConversationReport['pins'][number];
type Conversation = NonNullable<NonNullable<Pin['insights']>['conversation']>;
export type InvestigatorScan = Omit<ConversationReport,'pins'> & {
  userId?: string;
  pins: (Omit<Pin,'insights'> & { insights?: {conversationAbsenceReviews?: Record<string,{evidenceKey:string;reviewedBy:string;reviewedAt:string}>; conversation?: Omit<Conversation,'progress'> & {
    progress?: Omit<ConversationReportProgress,'artifacts'> & {artifacts:ConversationReceipt[]}
  }}|null })[];
};

export async function loadOwnedConversationScan(scanId: string, options: {reviewAsIndividual?:boolean} = {}): Promise<InvestigatorScan & {userId:string}> {
  const user = options.reviewAsIndividual ? await getSignedInUser() : await getAuthenticatedUser();
  if (user.role !== 'ADMIN') throw new InputError('Admins only.', 403);
  return loadWorkspaceConversationScan(scanId, user.id);
}

/** Caller supplies the workspace resolved from the authorized session. Never use a requested user ID here. */
export async function loadWorkspaceConversationScan(scanId: string, workspaceId: string): Promise<InvestigatorScan & {userId:string}> {
  if (!SAFE_ID.test(scanId)) throw new InputError('Conversation unavailable.', 404);
  const scan = await db.gridScan.findFirst({
    where: { id: scanId, userId: workspaceId, targetType: CONVERSATION_SURFACE },
    select: {
      id: true, userId: true, keyword: true, targetBusiness: true, status: true, createdAt: true, totalPins: true, centerLat: true, centerLng: true,
      pins: { orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }], select: {
        id: true, rowIdx: true, colIdx: true, status: true, lat: true, lng: true, city: true, stateCode: true, insights: true
      } },
    },
  });
  if (!scan || scan.pins.length > 16) throw new InputError('Conversation unavailable.', 404);
  return {
    ...scan, createdAt: scan.createdAt.toISOString(),
    pins: scan.pins.map(pin => ({...pin, status:conversationReportPinStatus(pin.status), insights: pin.insights as InvestigatorScan['pins'][number]['insights']})),
  };
}
