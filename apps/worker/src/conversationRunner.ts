import { PutObjectCommand } from '@aws-sdk/client-s3';
import { createHash, randomBytes } from 'node:crypto';
import { db, type Prisma } from '@stakeout/db';
import { bucket, r2 } from '@stakeout/core/r2';
import { CONVERSATION_SURFACE, conversationRetryKey, exactPrompts, conversationVars, validateConversationTemplate, FINAL_XML_VERSION, isFinalXmlCaptureComplete, canCleanFinalXmlCapture } from '@stakeout/core/conversationCapture';
import { conversationRetryPaid, labConversationScanPaid } from '@stakeout/core/conversationRerunBilling';
import { mayRunConversationPin } from './conversationRetryJob';
import { createConversationCollector } from './conversationCollector';
import { runRpaSearch, rpaTemplate } from './rpa';
import { shell, pull, transportFor } from './deviceShell';
import { cleanupConversationAttempt, installConversationObserver, recoverConversationXml, stopConversationObserver } from './conversationObserver';
import type { LeasedDevice } from './duoplus';
import type { Pin, RunContext } from './mobile';

const pause=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
export async function runConversationCapture(p:Pin,d:LeasedDevice,run:RunContext,proof:object) {
  if(p.scan.targetType!==CONVERSATION_SURFACE)throw Error('CONVERSATION_WRONG_SURFACE');
  const retryKey=conversationRetryKey(p.insights);
  const owner=await db.user.findUnique({where:{id:p.scan.userId},select:{role:true}});
  if(!(await mayRunConversationPin(p,owner?.role,retryKey,conversationRetryPaid,labConversationScanPaid)))throw Error('CONVERSATION_CANARY_ONLY');
  if(transportFor(d)!=='adb')throw Error('CONVERSATION_NEEDS_ADB');
  const raw=p.insights as (Prisma.JsonObject & {conversation?:Prisma.JsonObject})|null;
  const prompts=exactPrompts(raw?.conversation?.prompts);
  if(prompts[0]!==p.scan.keyword)throw Error('CONVERSATION_KEYWORD_MISMATCH');
  // This is the only recorder in this execution path.
  const version=validateConversationTemplate((await rpaTemplate('conversation')).vars);
  const admittedVersion=raw?.conversation?.templateVersion;
  if((retryKey || admittedVersion!==undefined) && admittedVersion!==version)throw Error('CONVERSATION_TEMPLATE_CHANGED_SINCE_ADMISSION');
  const attemptId=randomBytes(12).toString('hex');
  const deadline=run.capAt??Date.now()+720000;
  const actionDeadline=deadline-120000;
  if(actionDeadline-Date.now()<60000)throw Error('CONVERSATION_INSUFFICIENT_TIME');
  let taskEnded=false, taskFailed:unknown=null, collectorError:unknown=null, taskReceipt:Awaited<ReturnType<typeof runRpaSearch>>|null=null;
  let canClean=false;
  const save=async(snapshot:ReturnType<ReturnType<typeof createConversationCollector>['snapshot']>)=>{
    await d.assertOwned();
    // Update only this attempt's progress. Prior receipts and the authorized generation live alongside it.
    const saved=await db.$executeRaw`UPDATE "GridPin"
      SET insights=jsonb_set(insights,'{conversation,progress}',${JSON.stringify(snapshot)}::jsonb), "updatedAt"=NOW()
      WHERE id=${p.id} AND status=${p.status} AND "assignedDeviceId"=${d.imageId}
        AND (insights#>>'{conversation,retryKey}') IS NOT DISTINCT FROM ${retryKey}::text`;
    if(saved!==1)throw Error('CONVERSATION_POINT_NO_LONGER_PENDING');
  };
  const collector=createConversationCollector({
    userId:p.scan.userId,scanId:p.scanId,pinId:p.id,attemptId,prompts,version,
    location:{lat:p.lat,lng:p.lng,city:p.city,stateCode:p.stateCode},
    assertOwned:()=>d.assertOwned(),
    shell:c=>shell(d,c,7000),
    pull:(remote,local)=>pull(d,remote,local,18000),
    put:async(key,Body,ContentType)=>{
      const finalXml=version===FINAL_XML_VERSION;
      const digest=finalXml?createHash('md5').update(Body).digest():null;
      const result=await r2().send(new PutObjectCommand({Bucket:bucket,Key:key,Body,ContentType,
        ...(digest?{ContentMD5:digest.toString('base64')}:{}),
      }),{abortSignal:AbortSignal.timeout(12000)});
      // Single-part R2 writes return an ETag for the exact bytes stored.
      if(digest && result.ETag?.replace(/^"|"$/g,'')!==digest.toString('hex'))throw Error('CONVERSATION_UPLOAD_CHECKSUM_MISMATCH');
    },
    progress:save,
  });
  await collector.prepare();
  await installConversationObserver(d,attemptId,prompts,actionDeadline,version);
  const task=runRpaSearch({
    imageId:d.imageId,surface:'conversation',keyword:prompts[0],pinId:attemptId,
    vars:conversationVars(attemptId,prompts,version),name:'stakeout-conversation-'+attemptId,
    timeoutMs:Math.max(1000,actionDeadline-Date.now()),
    onAdded:()=>void(run.marks.added=Date.now()),onStarted:()=>void(run.marks.started=Date.now()),
    stopCheck:async()=>{
      if(collectorError||Date.now()>=actionDeadline)return true;
      try {
        await d.assertOwned();
        const [point]=await db.$queryRaw<{active:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "GridPin"
          WHERE id=${p.id} AND status=${p.status} AND "assignedDeviceId"=${d.imageId}
            AND (insights#>>'{conversation,retryKey}') IS NOT DISTINCT FROM ${retryKey}::text) AS active`;
        return !point.active;
      } catch { return true; }
    },
    // Do not use the early .done shortcut: wait for the task to actually terminate.
  }).then(r=>{taskReceipt=r;},e=>{taskFailed=e;}).finally(()=>{taskEnded=true;});
  try {
    while(!taskEnded&&Date.now()<actionDeadline){
      try{await collector.poll(actionDeadline)}catch(e){collectorError=e;break}
      if(!taskEnded)await pause(2000);
    }
    await task;
    run.marks.templateDone=Date.now();
    // Do not touch a phone whose task may still be running after a timeout or cancellation.
    const providerFailed = taskFailed instanceof Error && taskFailed.message.startsWith('RPA_TASK_FAILED ') &&
      taskFailed.message !== 'RPA_TASK_FAILED cancelled';
    if(version===FINAL_XML_VERSION && !collectorError && (taskReceipt || providerFailed) && Date.now()+90000<deadline) {
      await recoverConversationXml(d,attemptId,deadline-70000).catch(()=>{
        console.warn('[conversation] Final XML recovery unavailable',attemptId);
      });
    }
    const result=await collector.finish(deadline-10000);
    const video=result.artifacts.find(a=>a.contentType==='video/mp4');
    const recording=result.recordingTerminal;
    const videoCount=result.artifacts.filter(a=>a.contentType==='video/mp4').length;
    const turnXml=(turn:string)=>result.artifacts.some(a=>a.name===turn+'_0001_turn_complete.xml');
    const taskSucceeded=!taskFailed&&!collectorError;
    // finish() has awaited both the terminal R2 write and the pin's database update.
    canClean=taskSucceeded && canCleanFinalXmlCapture(result);
    const complete=version===FINAL_XML_VERSION
      ? taskSucceeded && isFinalXmlCaptureComplete(result)
      : recording?.reason==='STOPPED'&&recording.failed===0&&recording.completed===videoCount&&result.turns.every(t=>turnXml(t.turn))&&!taskFailed&&!collectorError&&result.safeToRelease&&result.sessionTerminal?.state==='ALL_CANDIDATES_SAVED_UNVERIFIED'&&result.turns.every(t=>t.state==='CANDIDATE_UNVERIFIED'&&t.exactPromptMatch===true&&result.artifacts.some(a=>a.name===t.turn+'.copy_candidate.txt'))&&!!video&&!result.errors.length;
    // Candidate evidence is useful even when the canary fails. No rank or conversion is assigned.
    if(!complete||!video)throw Error('CONVERSATION_CAPTURE_PARTIAL '+(taskFailed instanceof Error?taskFailed.message.split(' ')[0]:collectorError instanceof Error?collectorError.message.split(' ')[0]:'EVIDENCE_INCOMPLETE'));
    run.marks.bundle=Date.now();run.marks.stored=Date.now();run.marks.saved=Date.now();
    return {
      assignedDeviceId:d.imageId,rankFound:null,matchedDumpIdx:null,topCompetitors:[],
      insights:{...raw,conversation:{...raw?.conversation,prompts,templateVersion:version,progress:result}} as unknown as Prisma.InputJsonObject,
      hasAiOverview:false,targetCitedInAi:false,aiOverviewText:null,aiCitations:[],
      proxyMeta:{...proof,conversation:{attemptId,templateVersion:version,taskId:(taskReceipt as Awaited<ReturnType<typeof runRpaSearch>>|null)?.taskId??null,locationVerified:null,rank:'NOT_MEASURED'}} as Prisma.InputJsonObject,
      videoUrl:video.key,dumpsTarUrl:null,metaJsonUrl:collector.prefix+'/progress.json',evidenceSha256:null,
    };
  }finally{
    // Fail closed if completion/cancellation cannot be confirmed. The existing worker
    // releases its lease at the point cap; prevent an uncertain task/recorder from
    // being immediately followed by another customer's scan on this device.
    await stopConversationObserver(d,attemptId).catch(()=>{});
    if(canClean) await cleanupConversationAttempt(d,attemptId).catch(()=>{
      console.warn('[conversation] Could not remove verified attempt files',attemptId);
    });
    if(taskFailed||collectorError||!collector.snapshot().safeToRelease){
      const until = new Date(Date.now()+30*60000);
      await d.assertOwned().then(()=>db.devicePool.updateMany({where:{imageId:d.imageId,cooldownUntil:{lt:until}},data:{cooldownUntil:until}})).catch(()=>{});
    }
  }
}
