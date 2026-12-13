import {execFile} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {GetObjectCommand} from '@aws-sdk/client-s3';
import {db} from '@stakeout/db';
import {r2,bucket,put} from '@stakeout/core/r2';
import {sourceFolder,recordingManifest,frameFile,RECORDING_VERSION} from '@stakeout/core/chromeRecording';

type Claim={pinId:string;source:string;attempt:number};
const enabled=()=>process.env.CHROME_RECORDING_ANALYSIS!=='false';
let closing=false;
let active:Promise<void>|undefined;
let again=false;
let timer:ReturnType<typeof setTimeout>|undefined;

// A durable, fenced job for each current recording. No scanning, billing, rank changes or
// additional phone sessions. Deploys recover expired leases, including interrupted runs.
export async function indexChromeVideo(pinId:string){
 if(!enabled())return;
 await db.$executeRaw`INSERT INTO "ChromeRecording" ("pinId","source")
  SELECT p.id,p."videoUrl" FROM "GridPin" p JOIN "GridScan" s ON p."scanId"=s.id
  WHERE p.id=${pinId} AND s."targetType"='mobile_chrome' AND p.status='COMPLETED' AND p."videoUrl" IS NOT NULL
  ON CONFLICT ("pinId") DO UPDATE SET source=EXCLUDED.source, manifest=NULL, phase='pending', attempt=0, "nextAt"=NOW(), "createdAt"=NOW(), version=${RECORDING_VERSION}
  WHERE "ChromeRecording".source<>EXCLUDED.source OR "ChromeRecording".version<${RECORDING_VERSION}`;
 kickIndex();
}
async function claim(){
 const jobs=await db.$queryRaw<Claim[]>`WITH picked AS (
   SELECT "pinId" FROM "ChromeRecording" WHERE version=${RECORDING_VERSION}
   AND phase IN ('pending','running') AND "nextAt"<=NOW()
   ORDER BY "nextAt","pinId" LIMIT 1 FOR UPDATE SKIP LOCKED
 ) UPDATE "ChromeRecording" j SET phase='running',attempt=j.attempt+1,"nextAt"=NOW()+interval '4 minutes'
 FROM picked WHERE j."pinId"=picked."pinId" RETURNING j."pinId",j.source,j.attempt`;
 return jobs[0];
}
async function analyze(job:Claim){
 const p=await db.gridPin.findFirst({where:{id:job.pinId,status:'COMPLETED',videoUrl:job.source,scan:{targetType:'mobile_chrome'}},
  select:{scanId:true,rowIdx:true,colIdx:true,hasAiOverview:true,scan:{select:{targetBusiness:true,keyword:true}}}});
 const folder=p&&sourceFolder(p.scanId,p.rowIdx,p.colIdx,job.source);
 if(!folder||!p||job.attempt>3)throw Error('stale');
 const tmp=await mkdtemp(join(tmpdir(),'chrome-index-'));
 try {
  const obj=await r2().send(new GetObjectCommand({Bucket:bucket,Key:job.source}),{abortSignal:AbortSignal.timeout(18000)});
  if(!obj.Body||!obj.ContentLength||obj.ContentLength>48*1024*1024){if(obj.Body&&"destroy" in obj.Body)obj.Body.destroy();throw Error('video-size')}
  await writeFile(join(tmp,'scan.mp4'),await obj.Body.transformToByteArray(),{mode:0o600});
  const out=await new Promise<string>((resolve,reject)=>{
   const child=execFile('nice',['-n','12','python3',join(process.cwd(),'src/chromeJourney.py'),tmp],{
     timeout:115000,killSignal:'SIGKILL',maxBuffer:512000,encoding:'utf8',
     env:{PATH:process.env.PATH,HOME:tmp,TMPDIR:tmp,OMP_THREAD_LIMIT:'1',OPENBLAS_NUM_THREADS:'1'}
   },(err,stdout)=>err?reject(Error('decoder')):resolve(stdout));
   child.stdin?.on('error',()=>reject(Error('input')));
   child.stdin?.end(JSON.stringify({business:p.scan.targetBusiness,keyword:p.scan.keyword,ai:p.hasAiOverview}));
  });
  const manifest=recordingManifest(JSON.parse(out),p.hasAiOverview);
  if(!manifest)throw Error('manifest');
  const live=await db.gridPin.count({where:{id:job.pinId,status:'COMPLETED',videoUrl:job.source}});
  if(!live)throw Error('superseded');
  for(const mark of manifest.chapters){
   const file=frameFile(mark.time);
   await put(folder+file,await readFile(join(tmp,file)),'image/webp');
  }
  const n=await db.chromeRecording.updateMany({where:{...job,phase:'running',version:RECORDING_VERSION},
    data:{phase:'ready',manifest:JSON.parse(JSON.stringify(manifest))}});
  if(n.count)console.info('[chrome-index] ready',manifest.chapters.length,'chapters');
 }finally{await rm(tmp,{recursive:true,force:true}).catch(()=>{})}
}
async function pump(){
 while(!closing&&enabled()){
  const job=await claim();
  if(!job)return;
  try{await analyze(job)}
  catch(err){
   const terminal=job.attempt>=3;
   const reason=err instanceof Error&&['manifest','input','decoder','video-size','stale','superseded'].includes(err.message)?err.message:'storage';
   console.warn('[chrome-index]',terminal?'unavailable':'retry',reason);
   await db.chromeRecording.updateMany({where:{...job,phase:'running',version:RECORDING_VERSION},
    data:{phase:terminal?'failed':'pending',nextAt:new Date(Date.now()+30000*job.attempt)}});
   if(!terminal&&!timer)timer=setTimeout(()=>{timer=undefined;kickIndex()},65000);
  }
 }
}
export function kickIndex(){
 if(!enabled()||closing)return;
 if(active){again=true;return}
 active=pump().catch(()=>console.warn('[chrome-index] queue unavailable')).finally(()=>{
  active=undefined;
  if(again){again=false;kickIndex()}
 });
}
export async function closeIndex(){
 closing=true;clearTimeout(timer);await active;
}
