import { randomUUID, createHash } from 'node:crypto';
import { db } from '@stakeout/db';
import { redis } from '@stakeout/core/redis';
import { wakeWorker } from '@stakeout/core/wake';
import { createScan } from '@stakeout/core/scans';
import { parseSpec, market, InputError, buildGrid } from '@stakeout/core/grid';
import { adminTestPins } from '@stakeout/core/adminTest';
import { requestKeyValid } from '@stakeout/core/requestKey';
import { listsEnabled, prepareGridProxies } from '@stakeout/core/proxyLists';
import { CONVERSATION_SURFACE, CONVERSATION_VERSION, exactPrompts } from '@stakeout/core/conversationCapture';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

async function admin() {
  const u = await getAuthenticatedUser();
  if (u.role !== 'ADMIN') throw new InputError('Admins only.', 403);
  return u;
}
async function readiness() {
  const h = await redis().get('stakeout:health').then(x => x ? JSON.parse(x) : null).catch(() => null);
  const age = Date.now() - Date.parse(h?.at ?? '');
  const reason=!(Number.isFinite(age)&&age>=-30000&&age<120000)?'Worker heartbeat unavailable or stale.':
    h?.conversation?.version!==CONVERSATION_VERSION?'Conversation template version mismatch. Expected '+CONVERSATION_VERSION+'.':
    h?.conversation?.ready!==true?'No eligible ADB conversation device or template unavailable.':
    !Boolean(h.mobileLanes||h.meteredForAll)?'No mobile data lane available.':null;
  return {ready:reason===null,reason,version:h?.conversation?.version??null};
}
export async function GET() {
  try {
    const u = await admin();
    const scans = await db.gridScan.findMany({where:{userId:u.id,targetType:CONVERSATION_SURFACE},
      select:{id:true,keyword:true,status:true,createdAt:true},orderBy:{createdAt:'desc'},take:30});
    return Response.json({scans,...await readiness()},{headers:{'Cache-Control':'no-store'}});
  } catch(e) { return errorResponse(e); }
}
export async function POST(req: Request) {
  try {
    const u = await admin();
    const b = await req.json();
    let prompts: ReturnType<typeof exactPrompts>;
    try { prompts = exactPrompts(b.prompts); } catch { throw new InputError('Enter four nonempty prompts of at most 200 characters.'); }
    if (prompts.some(p=>p!==p.trim())) throw new InputError('Remove leading or trailing whitespace from prompts.');
    const pointCount=b.pointCount??1;
    if(pointCount!==1&&pointCount!==9)throw new InputError('Choose one point or the bounded 3 × 3 pilot.');
    const requestKey = req.headers.get('Idempotency-Key') || randomUUID();
    if (!requestKeyValid(requestKey)) throw new InputError('Invalid request key.');
    const s = parseSpec({targetType:'mobile_google', keyword:prompts[0],targetBusiness:b.targetBusiness,
      centerLat:b.centerLat,centerLng:b.centerLng,gridSize:3,spacingKm:1.60934,ispMode:'any',isps:[],
      trackAiOverviews:false,scheduleType:'once',network:'mobile'});
    const spec = {...s,targetType:CONVERSATION_SURFACE,trackAiOverviews:false};
    const digest=createHash('sha256').update(JSON.stringify([prompts,s.targetBusiness,s.centerLat,s.centerLng,pointCount])).digest('hex');
    const key=u.id+':conversation:'+requestKey+':'+digest;
    const prior=await db.gridScan.findUnique({where:{requestKey:key}});
    if(prior?.userId===u.id && prior.targetType===CONVERSATION_SURFACE) return Response.json({scanId:prior.id},{status:202});
    const health=await readiness();
    if(!health.ready)throw new InputError(health.reason??'Conversation worker unavailable.',503);
    // Throttle launches across concurrent requests. One free admin-owned pilot at a time.
    if(!(await redis().set('stakeout:conversation-launch:'+u.id,'1','EX',120,'NX'))) throw new InputError('A canary launch is already being prepared.',409);
    const open=await db.gridScan.count({where:{userId:u.id,targetType:CONVERSATION_SURFACE,status:{in:['QUEUED','RUNNING','SCHEDULED']}}});
    if(open)throw new InputError('A conversation canary is already running.',409);
    // A larger pilot is only available after this administrator has captured a real
    // T1 candidate, a matching prompt and at least one video segment on the new recorder.
    if(pointCount===9){
      const recent=await db.gridScan.findMany({where:{userId:u.id,targetType:CONVERSATION_SURFACE,totalPins:1,status:{in:['COMPLETED','PARTIAL','FAILED']}},orderBy:{createdAt:'desc'},take:20,select:{pins:{select:{insights:true}}}});
      const proven=recent.some(r=>r.pins.some(p=>{
        const progress=(p.insights as {conversation?:{progress?:{turns?:{turn:string;exactPromptMatch:boolean|null;state:string}[];artifacts?:{name:string;contentType:string}[];recordingTerminal?:{reason:string}}}}|null)?.conversation?.progress;
        const files=progress?.artifacts??[];
        return progress?.recordingTerminal?.reason==='STOPPED'&&progress.turns?.some(t=>t.turn==='t01'&&t.exactPromptMatch===true&&t.state==='CANDIDATE_UNVERIFIED')&&files.some(x=>x.name==='t01.copy_candidate.txt')&&files.some(x=>x.contentType==='video/mp4')&&files.some(x=>/^t01_.*\.xml$/.test(x.name));
      }));
      if(!proven)throw new InputError('A receipt-backed single-point test is required before starting a nine-point pilot.',409);
    }
    const pins=(pointCount===9?buildGrid(spec):adminTestPins(spec,1)).map(pin=>({...pin,insights:{conversation:{prompts}}}));
    if(pins.some(p=>Math.abs(p.lat)>=85||Math.abs(p.lng)>180))throw new InputError('Move the grid center so all nine points are within supported map bounds.');
    if(listsEnabled()){
      const {market:m}=await prepareGridProxies(market(spec.centerLat,spec.centerLng),pins.map(({city,stateCode})=>({city,stateCode})),spec.isps);
      spec.proxyRegion=m.region;spec.proxyCity=m.city;
    }
    const result=await createScan(u.id,spec,key,undefined,pins,{free:true});
    await wakeWorker('conversation evidence pilot');
    return Response.json({scanId:result.id},{status:202});
  } catch(e) {return errorResponse(e);}
}
