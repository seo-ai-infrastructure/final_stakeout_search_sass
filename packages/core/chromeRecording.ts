// The browser sees timecodes and allowlisted observations only. Never forward OCR text,
// storage paths, signed URLs, phone IDs or metadata read from a recording.
export const RECORDING_VERSION = 1;
export const chapterKinds = ['query','local','ads','ai','organic','frame'];
export type RecordingMark = {time:number;type:string;label:string;opening:boolean};
type Journey = {automatic:true;first?:number;visible?:boolean;sponsored?:boolean;at?:number;depth?:number;listing?:number;hours?:string};
export type RecordingManifest = {duration:number;times:number[];chapters:RecordingMark[];journey:Journey};
export function sourceFolder(scan:string,row:number,col:number,key:string){
  const prefix='scans/'+scan+'/pin_'+row+'_'+col+'/';
  if(!/^[a-z0-9_-]+$/i.test(scan)||!key.startsWith(prefix)||!/^[a-z0-9_-]{6,80}\/video\.mp4$/i.test(key.slice(prefix.length)))return null;
  return key.slice(0,-9)+'journey-v'+RECORDING_VERSION+'/';
}
export function recordingManifest(data:unknown,ai:boolean):RecordingManifest|null {
  if(!data||typeof data!=='object')return null;
  const {duration,times,chapters,journey:j}=data as RecordingManifest;
  if(!Number.isFinite(duration)||duration<=0||duration>180||!Array.isArray(times)||!times.length||times.length>12500||
    times.some((x,i)=>!Number.isSafeInteger(x)||x<0||x>duration*1e6||i>0&&x<=times[i-1])||
    !Array.isArray(chapters)||!chapters.length||chapters.length>15||!j||j.automatic!==true)return null;
  const clean:RecordingMark[]=[];
  for(const m of chapters){
    if(!m||!chapterKinds.includes(m.type)||m.type==='ai'&&!ai||typeof m.label!=='string'||
      !/^(Search query|First results|Local results|Web results|Sponsored results|Business listing|Business name|AI Overview|Recorded screen · \d{1,2})$/.test(m.label)||
      !Number.isFinite(m.time)||m.time<0||m.time>=duration||!times.includes(Math.round(m.time*1e6))||
      (clean.length>0&&clean[clean.length-1].time>=m.time))return null;
    clean.push({time:m.time,type:m.type,label:m.label,opening:m.opening===true});
  }
  const journey:Journey={automatic:true};
  const first=clean.find(m=>m.opening),listing=clean.find(m=>m.label==='Business listing');
  if(first&&j.first===first.time&&typeof j.visible==='boolean'&&typeof j.sponsored==='boolean'){
    journey.first=j.first;journey.visible=j.visible;journey.sponsored=j.sponsored;
  }
  if(listing&&j.at===listing.time&&j.listing===listing.time){
    journey.at=journey.listing=j.at;
    if(j.hours==='Open'||j.hours==='Closed')journey.hours=j.hours;
    if(journey.first!=null&&j.at>=journey.first&&j.depth!=null&&Number.isInteger(j.depth)&&j.depth>=0&&j.depth<=99)journey.depth=j.depth;
  }
  return {duration,times,chapters:clean,journey};
}
export const frameFile=(time:number)=>Math.round(time*1e6)+'.webp';
