import { errorResponse } from '@/lib/api';
import { labConversationStatus } from '@/lib/labConversationReport';

export const dynamic = 'force-dynamic';

export async function GET(_: Request, { params }: { params: Promise<{ scanId: string }> }) {
  try {
    const { scanId } = await params;
    return Response.json(await labConversationStatus(scanId), {
      headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
