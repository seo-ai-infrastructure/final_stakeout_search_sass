import { errorResponse } from '@/lib/api';
import { evidenceWatchlist, readConversationObservations } from '@/lib/conversationEvidence';
import { loadOwnedConversationScan } from '@/lib/conversationScanAccess';
export const dynamic='force-dynamic';
export const maxDuration=90;

export async function POST(req:Request,c:{params:Promise<{scanId:string}>}){
  try {
    const scan=await loadOwnedConversationScan((await c.params).scanId);
    const result=await readConversationObservations(scan,evidenceWatchlist(await req.json()),req.signal);
    return Response.json(result,{headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
  } catch(e){return errorResponse(e);}
}
