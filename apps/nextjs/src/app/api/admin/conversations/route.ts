import { randomUUID, createHash } from 'node:crypto';
import { db } from '@stakeout/db';
import { wakeWorker } from '@stakeout/core/wake';
import { createScan } from '@stakeout/core/scans';
import { parseSpec, market, InputError } from '@stakeout/core/grid';
import { requestKeyValid } from '@stakeout/core/requestKey';
import { listsEnabled, prepareGridProxies } from '@stakeout/core/proxyLists';
import { CONVERSATION_SURFACE, FINAL_XML_VERSION, isFinalXmlCaptureComplete, exactPrompts } from '@stakeout/core/conversationCapture';
import { conversationPilotPlan } from '@stakeout/core/conversationPilot';
import { conversationWorkerReadiness, withConversationLaunchLock } from '@/lib/conversationLaunch';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

async function admin() {
  const u = await getAuthenticatedUser();
  if (u.role !== 'ADMIN') throw new InputError('Admins only.', 403);
  return u;
}
export async function GET() {
  try {
    const u = await admin();
    const scans = await db.gridScan.findMany({where:{userId:u.id,targetType:CONVERSATION_SURFACE},
      select:{id:true,keyword:true,status:true,createdAt:true,totalPins:true},orderBy:{createdAt:'desc'},take:30});
    return Response.json({scans,...await conversationWorkerReadiness()},{headers:{'Cache-Control':'no-store'}});
  } catch(e) { return errorResponse(e); }
}
export async function POST(req: Request) {
  try {
    const u = await admin();
    const b = await req.json();
    if(!b||typeof b!=='object'||Array.isArray(b))throw new InputError('Provide a conversation scan setup.');
    let prompts: ReturnType<typeof exactPrompts>;
    try { prompts = exactPrompts(b.prompts); } catch { throw new InputError('Enter four nonempty prompts of at most 200 characters.'); }
    if (prompts.some(p=>p!==p.trim())) throw new InputError('Remove leading or trailing whitespace from prompts.');
    const requestKey = req.headers.get('Idempotency-Key') || randomUUID();
    if (!requestKeyValid(requestKey)) throw new InputError('Invalid request key.');
    const s = parseSpec({targetType:'mobile_google', keyword:prompts[0],targetBusiness:b.targetBusiness,
      centerLat:b.centerLat,centerLng:b.centerLng,gridSize:3,spacingKm:1.60934,ispMode:'any',isps:[],
      trackAiOverviews:false,scheduleType:'once',network:'mobile'});
    const plan = conversationPilotPlan(s, b);
    const { pointCount } = plan;
    if(plan.pins.some(p=>Math.abs(p.lat)>=85||Math.abs(p.lng)>180))throw new InputError('Move the map center so all requested points are within supported map bounds.');
    const spec = {...s,gridSize:plan.gridSize,targetType:CONVERSATION_SURFACE,trackAiOverviews:false};
    const digest=createHash('sha256').update(JSON.stringify([prompts,s.targetBusiness,s.centerLat,s.centerLng,pointCount,
      ...(pointCount===16?[plan.shape,plan.radiusMiles]:[])])).digest('hex');
    const key=u.id+':conversation:'+requestKey+':'+digest;
    const prior=await db.gridScan.findUnique({where:{requestKey:key}});
    if(prior?.userId===u.id && prior.targetType===CONVERSATION_SURFACE) return Response.json({scanId:prior.id},{status:202});
    const worker = await conversationWorkerReadiness();
    if(!worker.ready) throw new InputError(worker.reason??'Conversation worker unavailable.',503);
    if(!worker.supportedPointCounts.includes(pointCount)) throw new InputError('The worker is still updating for this point count. Wait for its ready status, then retry.',503);
    return await withConversationLaunchLock(u.id, async () => {
      const open=await db.gridScan.count({where:{userId:u.id,targetType:CONVERSATION_SURFACE,status:{in:['QUEUED','RUNNING','SCHEDULED']}}});
      if(open)throw new InputError('A conversation scan is already running.',409);
      // A successful one-point capture must demonstrate the active recording protocol.
      if(pointCount>1){
        const recent=await db.gridScan.findMany({where:{userId:u.id,targetType:CONVERSATION_SURFACE,totalPins:1,status:{in:['COMPLETED','PARTIAL','FAILED']}},orderBy:{createdAt:'desc'},take:20,select:{status:true,pins:{select:{insights:true}}}});
        const proven=recent.some(r=>r.pins.some(p=>{
          const progress=(p.insights as {conversation?:{progress?:{turns?:{turn:string;exactPromptMatch:boolean|null;state:string}[];artifacts?:{name:string;contentType:string}[];recordingTerminal?:{reason:string}}}}|null)?.conversation?.progress;
          if(worker.version===FINAL_XML_VERSION)
            return r.status==='COMPLETED'&&isFinalXmlCaptureComplete(progress);
          const files=progress?.artifacts??[];
          return progress?.recordingTerminal?.reason==='STOPPED'&&progress.turns?.some(t=>t.turn==='t01'&&t.exactPromptMatch===true&&t.state==='CANDIDATE_UNVERIFIED')&&files.some(x=>x.name==='t01.copy_candidate.txt')&&files.some(x=>x.contentType==='video/mp4')&&files.some(x=>/^t01_.*\.xml$/.test(x.name));
        }));
        if(!proven)throw new InputError('A receipt-backed single-point test is required before starting a multi-point pilot.',409);
      }
      const pins=plan.pins.map((pin,index)=>({...pin,insights:{conversation:{prompts,templateVersion:worker.version,
        plan:{pointCount,shape:plan.shape,radiusMiles:plan.radiusMiles,number:index+1}}}}));
      if(listsEnabled()){
        const {market:m}=await prepareGridProxies(market(spec.centerLat,spec.centerLng),pins.map(({city,stateCode})=>({city,stateCode})),spec.isps);
        spec.proxyRegion=m.region;spec.proxyCity=m.city;
      }
      const result=await createScan(u.id,spec,key,undefined,pins,{free:true});
      await wakeWorker('conversation evidence pilot');
      return Response.json({scanId:result.id},{status:202});
    });
  } catch(e) {return errorResponse(e);}
}
