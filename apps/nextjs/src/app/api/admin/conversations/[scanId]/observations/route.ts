import { errorResponse } from '@/lib/api';
import { evidenceWatchlist, readConversationObservations } from '@/lib/conversationEvidence';
import { loadOwnedConversationScan } from '@/lib/conversationScanAccess';
import { observationFingerprint, publicConversationInsights } from '@/lib/conversationReport';
export const dynamic='force-dynamic';
export const maxDuration=90;

export async function POST(req:Request,c:{params:Promise<{scanId:string}>}){
  try {
    const scan=await loadOwnedConversationScan((await c.params).scanId);
    const body=await req.json();
    const watchlist=evidenceWatchlist(body);
    const headers={'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'};
    // A reviewer must see the same target and recording used to issue the review key.
    if(typeof body.fingerprint === 'string') {
      const pins=scan.pins.map(pin=>({...pin,insights:publicConversationInsights(pin.insights)}));
      if (observationFingerprint({...scan,pins}) !== body.fingerprint)
        return Response.json({code:'REPORT_CHANGED',error:'The scan evidence changed.'},{status:409,headers});
    }
    const result=await readConversationObservations(scan,watchlist,req.signal);
    return Response.json(result,{headers});
  } catch(e){return errorResponse(e);}
}
