import 'server-only';
import {db} from '@stakeout/db';
import {GetObjectCommand} from '@aws-sdk/client-s3';
import {r2,bucket} from '@stakeout/core/r2';
import {recordingManifest,RECORDING_VERSION,sourceFolder,frameFile} from '@stakeout/core/chromeRecording';
import type {PrivateReportConfig} from '../privateReportAccess';

const owner=({scanId,ownerId}:PrivateReportConfig)=>({id:scanId,userId:ownerId,targetType:'mobile_chrome'});
export async function recordingIndex(scope:PrivateReportConfig) {
 const rows=await db.gridPin.findMany({where:{scan:owner(scope),status:'COMPLETED',videoUrl:{not:null}},
   select:{rowIdx:true,colIdx:true,hasAiOverview:true,videoUrl:true,recording:{select:{phase:true,version:true,source:true,manifest:true}}}});
 const videoChapters:Record<string,unknown>={},videoTimes:Record<string,number[]>={},videoDurations:Record<string,number>={},journey:Record<string,unknown>={};
 let pending=0,unavailable=0,frameBudget=140000;
 for(const p of rows){
   const key='R'+(p.rowIdx+1)+'C'+(p.colIdx+1);
   const r=p.recording;
   if(!r||r.version!==RECORDING_VERSION||r.source!==p.videoUrl){unavailable++;continue}
   if(['pending','running'].includes(r.phase)){pending++;continue}
   const data=r.phase==='ready'?recordingManifest(r.manifest,p.hasAiOverview):null;
   if(!data){unavailable++;continue}
   videoChapters[key]=data.chapters;
   videoDurations[key]=data.duration;
   if(data.times.length<=frameBudget){videoTimes[key]=data.times;frameBudget-=data.times.length}
   if(data.journey.first!=null||data.journey.listing!=null)journey[key]=data.journey;
 }
 return {videoChapters,videoTimes,videoDurations,journey,
   analysis:{ready:Object.keys(videoChapters).length,pending,unavailable,total:rows.length}};
}

// Only the current recording's indexed frame can be fetched. Never use the query string as an object key.
export async function recordingFrame(scope:PrivateReportConfig,path:string){
 const m=/^chapters\/R([1-9]\d{0,2})C([1-9]\d{0,2})-(\d{1,3}(?:\.\d{1,6})?)\.webp$/.exec(path);
 if(!m)return null;
 const rowIdx=Number(m[1])-1,colIdx=Number(m[2])-1;
 const pin=await db.gridPin.findFirst({where:{rowIdx,colIdx,status:'COMPLETED',scan:owner(scope)},
  select:{videoUrl:true,hasAiOverview:true,recording:{select:{source:true,phase:true,manifest:true,version:true}}}});
 const rec=pin?.recording;
 if(!pin?.videoUrl||!rec||rec.source!==pin.videoUrl||rec.phase!=='ready'||rec.version!==RECORDING_VERSION)return null;
 const dir=sourceFolder(scope.scanId,rowIdx,colIdx,rec.source);
 const mark=recordingManifest(rec.manifest,pin.hasAiOverview)?.chapters.find(t=>t.time===Number(m[3]));
 if(!dir||!mark)return null;
 const data=await r2().send(new GetObjectCommand({Bucket:bucket,Key:dir+frameFile(mark.time)}),{abortSignal:AbortSignal.timeout(8000)});
 if(!data.Body||!data.ContentLength||data.ContentLength>512000||data.ContentType!=='image/webp')return null;
 return {body:new Uint8Array(await data.Body.transformToByteArray()),type:'image/webp'};
}
