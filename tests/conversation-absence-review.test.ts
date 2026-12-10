import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { FINAL_XML_NAME, FINAL_XML_VERSION, initialTurns, type ConversationReceipt } from '../packages/core/conversationCapture';
import { parseAbsenceReview } from '../apps/nextjs/src/lib/conversationAbsenceReview';
import { readConversationObservations } from '../apps/nextjs/src/lib/conversationEvidence';
import type { InvestigatorScan } from '../apps/nextjs/src/lib/conversationScanAccess';

const questions=['Who fixes boilers?','Who is open?','Who does it cost less with?','Who can I call?'];
const at='2026-12-10T10:00:00Z';
const digest=(text:string)=>createHash('sha256').update(text).digest('hex');
const target='Harbor Heating LLC';
function scanWith(body='Local boiler repairs are available.') {
  const node=(text:string,cls='android.widget.TextView')=>'<node package="com.google.android.googlequicksearchbox" class="'+cls+'" text="'+text+'"/>';
  const xml='<hierarchy>'+questions.map(q=>node('AI Mode reply for '+q)+node(body)+node('More options for response: '+q,'android.widget.Button')).join('')+'</hierarchy>';
  const receipt=(name:string, contentType:string, bytes:string):ConversationReceipt=>({
    name, contentType, key:'scans/scan/conversation/point/attempt/artifacts/'+name, at,sha256:digest(bytes),bytes:Buffer.byteLength(bytes),
  });
  const archive=receipt(FINAL_XML_NAME,'application/xml',xml);
  const videos=[1,2].map(num=>receipt('video_00'+num+'.mp4','video/mp4','video'+num));
  const turns=initialTurns(questions).map(t=>({...t,submittedAt:at,exactPromptMatch:true}));
  const artifacts=[archive,...videos,...turns.map(t=>receipt(t.turn+'.prompt.txt','text/plain; charset=utf-8',t.prompt))];
  const progress={templateVersion:FINAL_XML_VERSION,attemptId:'attempt',session:'TERMINAL',safeToRelease:true,
    recordingTerminal:{reason:'STOPPED',completed:2,failed:0},sessionTerminal:{at,state:'FINAL_XML_SAVED'},errors:[],turns,artifacts};
  const scan:InvestigatorScan={id:'scan',userId:'owner',status:'COMPLETED',targetBusiness:target,keyword:questions[0],createdAt:at,
    pins:[{id:'point',lat:1,lng:2,status:'COMPLETED',city:'Example',stateCode:'FL',insights:{conversation:{progress}}}]};
  const read=async (watchlist:string[]=[]) => (await readConversationObservations(scan,watchlist,undefined,async()=>xml)).observations;
  return {scan, progress, archive, videos, read};
}

test('only the reviewed complete recording and exact submitted turn can establish absence; raw XML stays unknown',async()=>{
  const {scan,progress,read}=scanWith();
  const [first,second]=await read();
  assert.match(first.absenceReviewKey!,/^[a-f0-9]{64}$/);
  assert.notEqual(first.absenceReviewKey,second.absenceReviewKey);
  assert.deepEqual(first.mentions,[null]);
  assert.equal(first.targetAbsenceVerified,undefined);
  const insights=scan.pins[0].insights!;
  insights.conversationAbsenceReviews={t01:{evidenceKey:first.absenceReviewKey!,reviewedAt:at,reviewedBy:'owner'}};
  let result=await read(['North Repairs']);
  assert.equal(result[0].targetAbsenceVerified,true);
  assert.equal(result[0].mentions?.[0],null);
  assert.equal(result[1].targetAbsenceVerified,undefined);
  insights.conversationAbsenceReviews.t01.reviewedBy='userB';
  assert.equal((await read())[0].targetAbsenceVerified,undefined);
  insights.conversationAbsenceReviews.t01.reviewedBy='owner';
  scan.targetBusiness='Different Business';
  assert.equal((await read())[0].targetAbsenceVerified,undefined);
  scan.targetBusiness=target;
  progress.turns[0].submittedAt='2026-12-10T10:01:00Z';
  assert.equal((await read())[0].targetAbsenceVerified,undefined);
  progress.turns[0].submittedAt=at;
  assert.equal((await read())[0].targetAbsenceVerified,true);
  delete insights.conversationAbsenceReviews.t01;
  assert.equal((await read())[0].targetAbsenceVerified,undefined);
});

test('missing recording, stale receipt, mismatched attempt, active capture or positive target prevent verification',async()=>{
  const changed:((fixture:ReturnType<typeof scanWith>)=>void)[]=[
    f=>{f.scan.status='RUNNING';}, f=>{f.scan.pins[0].status='PENDING';}, f=>{f.progress.attemptId='other';},
    f=>{f.progress.recordingTerminal.failed=1;}, f=>{f.progress.recordingTerminal.reason='LIMIT';}, f=>{f.progress.safeToRelease=false;},
    f=>{f.videos[1].key=f.videos[0].key;}, f=>{f.videos[1].name='video_004.mp4';},
    f=>{f.progress.artifacts.splice(f.progress.artifacts.indexOf(f.videos[1]),1);},
    f=>{f.progress.turns[0].exactPromptMatch=false;}, f=>{f.progress.artifacts=f.progress.artifacts.filter(a=>a.name!=='t01.prompt.txt');},
  ];
  for (const change of changed) {
    const f=scanWith();
    change(f);
    assert.equal((await f.read())[0].absenceReviewKey,undefined,change.toString());
  }
  for (const answer of ['Harbor Heating LLC is open now.','Try Harbor Heating for same-day visits.']) {
    const [row]=await scanWith(answer).read();
    assert.equal(row.absenceReviewKey,undefined,answer);
  }
  const f=scanWith();
  const [old]=await f.read();
  f.scan.pins[0].insights!.conversationAbsenceReviews={t01:{evidenceKey:old.absenceReviewKey!,reviewedBy:'owner',reviewedAt:at}};
  f.videos[1].sha256=digest('new video bytes');
  const [replacement]=await f.read();
  assert.notEqual(replacement.absenceReviewKey,old.absenceReviewKey);
  assert.equal(replacement.targetAbsenceVerified,undefined);
});

test('review requests require an exact point, turn, action, and evidence key',()=>{
  const valid={pinId:'point',turn:4,action:'confirm',evidenceKey:digest('source')};
  assert.deepEqual(parseAbsenceReview(valid),valid);
  for(const input of [null,{}, {...valid,turn:'4'},{...valid,turn:0},{...valid,turn:5},{...valid,action:'true'},{...valid,pinId:'../p'}, {...valid,evidenceKey:'draft'}]) {
    assert.throws(()=>parseAbsenceReview(input),/Invalid turn/);
  }
});
