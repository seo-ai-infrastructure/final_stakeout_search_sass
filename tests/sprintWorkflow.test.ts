import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, day, deadline, emptyWork, issue, mismatch, statusOf, setSilo, type Slot, type Evidence } from '../apps/nextjs/src/lib/sprintWorkflow';

const start=Date.parse('2026-12-01T15:00:00.000Z');
const stamp=(offset:number)=>new Date(start+offset).toISOString();
function sample():Slot {
  return {slot:1,revision:0,received:stamp(-day*4),history:[],
    intake:{business:'Example',query:'painting',services:'A\nB\nC',proof:'tools',areas:'City',access:true},
    work:{...emptyWork(),steps:['invite','access'],eligibility:'eligible',reviews:10,outside:'none',editedAt:stamp(0),
      before:{source:null,at:stamp(-day),top:9,ai:0},after:{source:null,at:stamp(day*14),top:9,ai:0},comparable:true}};
}
test('14-day clock follows each listing’s editedAt, unrelated to intake or HTML delivery',()=>{
  const a=sample(),b=sample();
  b.work.editedAt='';
  b.work.after.at='';
  assert.equal(deadline(b.work),0);
  b.work.steps.push('city','silo','files');
  assert.equal(deadline(b.work),0);
  assert.equal(deadline(a.work),start+14*day);
  assert.equal(statusOf(a,start+12*day).label,'Due soon');
  assert.equal(statusOf(a,start+14*day).label,'Refund due');
  assert.equal(statusOf(b,start+14*day).label,'GBP edits');
  a.work.outside='changed';
  assert.equal(statusOf(a,start+14*day).label,'Editor change');
  a.work.refund='refunded';
  assert.match(issue(a.work,start+15*day),/refund reference/);
  a.work.refundNote='Manually issued';
  assert.equal(statusOf(a,start+14*day).bucket,'closed');
});
test('either count can lift, with zero distinct from an unmeasured result and day 14 inclusive',()=>{
  const w=sample().work;
  w.after.ai=1; w.after.top=8;
  assert.deepEqual(compare(w,'painting'),{top:-1,ai:1,lift:true});
  w.after.ai=0; w.after.top=10;
  assert.ok(compare(w,'painting')?.lift);
  w.after.ai=null; assert.equal(compare(w,'painting'),null);
  w.after.ai=1;w.after.at=stamp(14*day+1);
  assert.equal(compare(w,'painting'),null);
  w.after.at=stamp(day);
  w.comparable=false;
  assert.equal(compare(w,'painting'),null);
});
test('incompatible imported scans never establish lift',()=>{
  const w=sample().work;
  const a:Evidence={id:'a',at:stamp(-day),identity:'abc',surface:'mobile_chrome',grid:'same',top:9,ai:0,warnings:[],business:'Example',keyword:'painting'};
  w.before.source=a;
  for(const patch of [{id:'a'},{keyword:'roofing'},{surface:'mobile_google'},{grid:'other'},{identity:'xyz'}]){
    w.after.source={...a,id:'b',...patch};
    assert.ok(mismatch(w,'painting'));assert.equal(compare(w,'painting'),null);
  }
});
test('all contracted pages are tracked separately, and an eligible profile needs 10 reviews',()=>{
  const w=sample().work;w.reviews=9;
  assert.match(issue(w,start+15*day),/10 reviews/);
  w.pages=[0,1,2];
  assert.ok(setSilo(w,3).steps.includes('silo'));
  assert.ok(!setSilo(w,5).steps.includes('silo'));
});
