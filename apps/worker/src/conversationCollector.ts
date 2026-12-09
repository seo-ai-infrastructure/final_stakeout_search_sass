/** The native conversation device-to-worker handoff. The task's exact device lease is required
 * for every remote read; the recorder belongs to this attempt, never the fleet.
 */
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {XMLValidator} from 'fast-xml-parser';
import { readFinalConversationXml } from '@stakeout/core/conversationFinalXml';
import { FINAL_XML_NAME, FINAL_XML_VERSION, CONVERSATION_VERSION, type ConversationVersion, type TurnId, ARTIFACT_NAME, SAFE_ID, TURN_IDS, advanceTurn, initialTurns, attemptDirectory, parseMarker, parseConversationReceipt, parseRecordingTerminal, type ConversationReceipt } from '@stakeout/core/conversationCapture';

const exec = promisify(execFile);
const pause = (ms:number) => new Promise<void>(resolve => setTimeout(resolve,ms));
const quote = (s:string) => "'" + s.replaceAll("'","'\\''") + "'";
const wholeLines = (s:string) => s.slice(0,s.lastIndexOf('\n')+1);
const LOGS = ['events.tsv','captures.tsv','video_segments.tsv','device.meta'] as const;
const MARKS = [...TURN_IDS.flatMap(t => [t+'.submitted',t+'.observed',t+'.candidate_ready',t+'.terminal',t+'.turn_ready']), 'session_terminal','conversation.done','recording_terminal'];
const sha = (b:Buffer) => createHash('sha256').update(b).digest('hex');

export async function verifyConversationArtifact(local:string, receipt:ReturnType<typeof parseConversationReceipt>, probeVideo=true) {
  if ((await stat(local)).size !== receipt.bytes) throw Error('ARTIFACT_LENGTH_MISMATCH');
  const b=await readFile(local);
  if (sha(b)!==receipt.sha256) throw Error('ARTIFACT_HASH_MISMATCH');
  if(receipt.name.endsWith('.png')) {
    if(!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || b.subarray(-8,-4).toString()!=='IEND') throw Error('INVALID_PNG');
  } else if(receipt.name.endsWith('.xml')) {
    const s=new TextDecoder('utf-8',{fatal:true}).decode(b);
    if(/<!DOCTYPE|<!ENTITY/i.test(s)||!/<hierarchy(?:\s|>)/.test(s)||!/<\/hierarchy>\s*$/.test(s)||XMLValidator.validate(s)!==true) throw Error('INVALID_XML');
  } else if(receipt.name.endsWith('.mp4')) {
    if(b.length<12||b.subarray(4,8).toString()!=='ftyp') throw Error('INVALID_MP4');
    if(probeVideo) {
      const {stdout}=await exec('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_type,duration:format=duration','-of','json',local],{timeout:10000,maxBuffer:65536});
      const info=JSON.parse(stdout);
      if(!info.streams?.some((s:{codec_type:string})=>s.codec_type==='video')||!(Number(info.format?.duration)>0)) throw Error('INVALID_VIDEO_STREAM');
      // Decode the complete segment; a header alone does not prove that it is playable.
      await exec('ffmpeg',['-nostdin','-v','error','-xerror','-threads','1','-i',local,'-map','0:v:0','-f','null','-'],{timeout:30000,maxBuffer:65536});
    }
  } else {
    const s=new TextDecoder('utf-8',{fatal:true}).decode(b);
    if(!s.trim()||s.includes('\0')) throw Error('INVALID_TEXT');
  }
  return b;
}
type Adapter = {
  userId:string; scanId:string; pinId:string; attemptId:string;
  location:{lat:number;lng:number;city:string;stateCode:string};
  prompts:unknown; version?: ConversationVersion; assertOwned():Promise<void>;
  shell(command:string):Promise<string>;
  pull(remote:string,local:string):Promise<void>;
  put(key:string,data:Buffer|string,contentType:string):Promise<void>;
  progress(snapshot:ConversationProgress):Promise<void>;
  probeVideo?:boolean;
};
export type ConversationProgress = {
  schema:'stakeout.conversation.progress.v1'; attemptId:string; location:Adapter['location'];
  templateVersion?:ConversationVersion; finalReplyMatched?:boolean; finalXmlMatchedTurns?:TurnId[];
  session:'AWAITING_SUBMISSION'|'RUNNING'|'TERMINAL';
  turns:ReturnType<typeof initialTurns>; sessionTerminal:ReturnType<typeof parseMarker>;
  recordingTerminal:ReturnType<typeof parseRecordingTerminal>;
  artifacts:ConversationReceipt[]; errors:{file:string;reason:string}[];
  safeToRelease:boolean; deviceMetaStored:boolean;
};
export function createConversationCollector(a:Adapter) {
  for(const id of [a.userId,a.scanId,a.pinId,a.attemptId]) if(!SAFE_ID.test(id)) throw Error('CONVERSATION_INVALID_ID');
  const base='/sdcard/stakeout/'+a.attemptId+'_conversation';
  // Under the existing scan retention/deletion prefix, never a public asset path.
  const prefix='scans/'+a.scanId+'/conversation/'+a.pinId+'/'+a.attemptId;
  const turns=initialTurns(a.prompts);
  const version=a.version ?? CONVERSATION_VERSION;
  const finalXmlMode=version===FINAL_XML_VERSION;
  const expectedArtifact=(name:string)=>finalXmlMode
    ? /^(?:conversation_final\.xml|t0[1-4]\.prompt\.txt|video_\d{3}\.mp4)$/.test(name)
    : ARTIFACT_NAME.test(name) && name!==FINAL_XML_NAME;
  let finalReplyMatched=false;
  let finalXmlMatchedTurns:TurnId[]=[];
  const receipts=new Map<string,ConversationReceipt>(), errors=new Map<string,string>(), marks=new Map<string,string>(), logs=new Map<string,string>();
  let dir:string|null=null,prepared=false,busy=false,closed=false,lastProgress='';
  const cmd=async(c:string)=>{await a.assertOwned();const out=await a.shell(c);await a.assertOwned();return out};
  const cat=(path:string)=>cmd('cat '+quote(path)+' 2>/dev/null || true');
  const snapshot=():ConversationProgress=>({
    schema:'stakeout.conversation.progress.v1',attemptId:a.attemptId,location:a.location,templateVersion:version,
    ...(finalXmlMode?{finalReplyMatched,finalXmlMatchedTurns:[...finalXmlMatchedTurns]}:{}),
    session:closed?'TERMINAL':turns[0].submittedAt?'RUNNING':'AWAITING_SUBMISSION',
    turns:structuredClone(turns),sessionTerminal:parseMarker(marks.get('session_terminal')||''),
    recordingTerminal:parseRecordingTerminal(marks.get('recording_terminal')||''),
    artifacts:[...receipts.values()],errors:[...errors].map(([file,reason])=>({file,reason})),
    safeToRelease:closed&&((!finalXmlMode&&!turns[0].submittedAt)||!!parseRecordingTerminal(marks.get('recording_terminal')||'')),
    deviceMetaStored:logs.has('device.meta'),
  });
  async function publish() {
    const s=snapshot(), serialized=JSON.stringify(s);
    if(serialized===lastProgress)return;
    await a.assertOwned();
    await a.put(prefix+'/progress.json',serialized,'application/json');
    await a.assertOwned();
    await a.progress(s);
    lastProgress=serialized;
  }
  async function prepare() {
    if(prepared)throw Error('ALREADY_PREPARED');
    if((await cmd('[ -e '+quote(base+'/current.txt')+' ] && printf exists || true')).trim()==='exists')throw Error('ATTEMPT_ID_ALREADY_USED');
    prepared=true;
    await publish();
  }
  async function bind() {
    if(dir)return true;
    const p=(await cat(base+'/current.txt')).trim();
    if(!p)return false;
    // Validate the pointer before reading a file under it.
    if(!p.startsWith(base+'/')||!/^run_\d+_\d+$/.test(p.slice(base.length+1)))throw Error('CONVERSATION_INVALID_DIRECTORY');
    const meta=await cat(p+'/session.meta');
    const verified=attemptDirectory(a.attemptId,p,meta,version);
    await a.put(prefix+'/session.meta',meta,'text/plain');
    dir=verified;
    return true;
  }
  async function readMarkers() {
    // One bounded ADB round trip; marker files are immutable and written by rename.
    const raw=await cmd('D='+quote(dir!)+'; for f in '+MARKS.join(' ')+'; do if [ -f "$D/$f" ]; then printf "%s\\t" "$f"; cat "$D/$f"; fi; done');
    for(const line of raw.split(/\r?\n/)){
      const i=line.indexOf('\t'), k=line.slice(0,i);
      if(i>0&&MARKS.includes(k))marks.set(k,line.slice(i+1));
    }
    for(const turn of turns) {
      const submitted=marks.get(turn.turn+'.submitted')??'';
      const expected=turn.turn==='t01'?'initial_keyword_submitted':'followup_submitted';
      if(!finalXmlMode || parseMarker(submitted)?.state===expected) advanceTurn(turn,'submitted',submitted);
      if(finalXmlMode) advanceTurn(turn,'observed',marks.get(turn.turn+'.observed')??'');
      else for(const kind of ['candidate_ready','turn_ready'] as const) advanceTurn(turn,kind,marks.get(turn.turn+'.'+kind)??'');
    }
  }
  async function collect(name:string) {
    if(receipts.has(name))return;
    const localDir=await mkdtemp(join(tmpdir(),'stakeout-conversation-'));
    try {
      const receipt=parseConversationReceipt(name,await cat(dir!+'/'+name+'.ready'));
      const local=join(localDir,name);
      await a.assertOwned();await a.pull(dir!+'/'+name,local);await a.assertOwned();
      const b=await verifyConversationArtifact(local,receipt,a.probeVideo!==false);
      if(name.endsWith('.prompt.txt')){
        const t=turns.find(t=>t.turn===name.slice(0,3))!;
        t.exactPromptMatch=b.toString('utf8')===t.prompt||b.toString('utf8')===t.prompt+'\n';
      }
      const key=prefix+'/artifacts/'+name;
      await a.assertOwned();await a.put(key,b,receipt.contentType);
      await a.assertOwned();
      if(finalXmlMode && name===FINAL_XML_NAME) {
        // A valid hierarchy can still contain another screen or only some replies.
        // Preserve its receipt even when it cannot demonstrate this conversation.
        try {
          const replies=readFinalConversationXml(b.toString('utf8'),turns.map(t=>t.prompt));
          finalXmlMatchedTurns=TURN_IDS.filter((_,i)=>replies[i]?.bounded && replies[i].passages.length>0);
          const last=replies[3];
          finalReplyMatched=!!(last?.bounded && last.latest && last.passages.length);
        } catch { finalXmlMatchedTurns=[]; finalReplyMatched=false; }
      }
      receipts.set(name,{...receipt,key});errors.delete(name);
    }catch(e){
      if(e instanceof Error&&e.message.startsWith('DEVICE_LEASE'))throw e;
      errors.set(name,String(e instanceof Error?e.message:e).slice(0,160));
    }finally{await rm(localDir,{recursive:true,force:true})}
  }
  async function poll(deadline:number,batch=8) {
    if(!prepared||busy||closed)throw Error('CONVERSATION_POLL_STATE');
    busy=true;
    try{
      if(!await bind())return snapshot();
      await readMarkers();
      // Publish submission and turn status before any large screenshot or video transfer.
      await publish();
      const list=await cmd('ls -1 '+quote(dir!)+' 2>/dev/null || true');
      const names=list.split(/\r?\n/).filter(n=>n.endsWith('.ready')).map(n=>n.slice(0,-6)).filter(expectedArtifact).filter(n=>!receipts.has(n))
        .sort((x,y)=>Number(x.startsWith('video_'))-Number(y.startsWith('video_'))||Number(!x.endsWith('.txt'))-Number(!y.endsWith('.txt'))||Number(errors.has(x))-Number(errors.has(y))||x.localeCompare(y));
      if(names.length+receipts.size>600)throw Error('ARTIFACT_COUNT_LIMIT');
      for(const n of names.slice(0,batch)){
        if(Date.now()+45000>=deadline)break;
        await collect(n);
      }
      for(const name of LOGS){
        if(Date.now()+15000>=deadline)break;
        const raw=await cat(dir!+'/'+name);
        const contents=name==='device.meta'?raw:wholeLines(raw);
        if(!contents||contents===logs.get(name))continue;
        if(Buffer.byteLength(contents)>4*1024*1024){errors.set(name,'LOG_SIZE_LIMIT');continue}
        await a.put(prefix+'/logs/'+name,contents,name==='device.meta'?'text/plain':'text/tab-separated-values');
        logs.set(name,contents);
      }
      await publish();
      return snapshot();
    }finally{busy=false}
  }
  async function finish(deadline:number) {
    if(closed){await publish();return snapshot();}
    if(await bind()){
      await cmd('touch '+quote(dir!+'/stop_recording'));
      const until=Math.min(deadline-10000,Date.now()+22000);
      do {
        await readMarkers();
        if((!finalXmlMode && !turns[0].submittedAt)||parseRecordingTerminal(marks.get('recording_terminal')||''))break;
        await pause(500);
      }while(Date.now()<until);
      // Last retrieval pass after the recorder has stopped. Never certify missing files.
      const before=receipts.size;
      await poll(deadline,64);
      if(receipts.size>before&&Date.now()+60000<deadline)await poll(deadline,64);
      const done=parseMarker(marks.get('conversation.done')||'');
      const successState=finalXmlMode?'FINAL_XML_SAVED':'ALL_CANDIDATES_SAVED_UNVERIFIED';
      if(!done || ![successState,'PARTIAL'].includes(done.state) || (finalXmlMode && parseMarker(marks.get('session_terminal')??'')?.state!==done.state))
        errors.set('session_terminal','NO_VALID_TERMINAL_MARKER');
      if((finalXmlMode || turns[0].submittedAt)&&!parseRecordingTerminal(marks.get('recording_terminal')||''))errors.set('recording_terminal','RECORDING_NOT_CONFIRMED_STOPPED');
      const list=await cmd('ls -1 '+quote(dir!)+' 2>/dev/null || true');
      if(finalXmlMode) {
        for(const filename of list.trim().split(/\r?\n/)) {
          if((filename.endsWith('.tmp') || (/\.(?:mp4|xml|png|txt)$/.test(filename) && !receipts.has(filename)) ||
              (filename.endsWith('.ready') && !expectedArtifact(filename.slice(0,-6)))) && !errors.has(filename))
            errors.set(filename,'UNFINISHED_OR_UNSTORED_FILE');
        }
        // Logs may have grown after the last poll or been skipped near the deadline.
        // Confirm their last bytes were acknowledged before removing originals.
        for(const name of LOGS) {
          const raw=await cat(dir!+'/'+name);
          if(raw && raw!==logs.get(name)) errors.set(name,'FINAL_LOG_NOT_STORED');
        }
      }
      for(const filename of list.split(/\r?\n/).filter(s=>s.endsWith('.ready')).map(s=>s.slice(0,-6)).filter(expectedArtifact))if(!receipts.has(filename)&&!errors.has(filename))errors.set(filename,'ARTIFACT_NOT_RETRIEVED');
    }else errors.set('session.meta','NO_ATTEMPT_DIRECTORY');
    closed=true;
    const archiveTime=receipts.get(FINAL_XML_NAME)?.at;
    for(const t of turns) {
      if(t.state==='SUBMITTED' && finalXmlMatchedTurns.includes(t.turn) && t.exactPromptMatch===true &&
          t.submittedAt && archiveTime && t.submittedAt<=archiveTime) t.state='REPLY_ARCHIVED';
      else if(t.state==='NOT_OBSERVED'||t.state==='SUBMITTED')t.state='UNKNOWN';
    }
    await publish();
    return snapshot();
  }
  return {prepare,poll,finish,snapshot,prefix};
}
