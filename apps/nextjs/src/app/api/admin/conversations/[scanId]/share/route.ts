import { InputError } from '@stakeout/core/grid';
import { sameOfficeOrigin } from '@stakeout/core/platformIdentity';
import { errorResponse } from '@/lib/api';
import { issueConversationShare } from '@/lib/conversationShareStore';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;

export async function POST(request: Request, context: { params: Promise<{ scanId: string }> }) {
  try {
    if (!sameOfficeOrigin(request)) throw new InputError('Share from your signed-in report.', 403);
    const { scanId } = await context.params;
    const token = await issueConversationShare(scanId, request.signal);
    return Response.json({ url: '/share/conversation/' + token }, {
      headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
