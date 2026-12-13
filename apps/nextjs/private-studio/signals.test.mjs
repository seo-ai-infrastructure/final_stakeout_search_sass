import {test} from 'node:test';
import assert from 'node:assert/strict';
import {signals,reelChoices,recommendation,opportunities} from './signals.mjs';
import {frame,layout} from './winFrames.mjs';
import {compareRanks} from './rankingWins.mjs';
const pin=(key,local,extra={})=>({key,kind:'ranked',local,status:'COMPLETED',row:0,col:Number(key.slice(3))-1,lat:32,lng:44,x:.5,y:.5,...extra});
const scan=(day,pins)=>({keyword:'roof repair',targetBusiness:'Roofing & Co.',city:'Test',stateCode:'FL',targetType:'mobile_chrome',
gridSize:pins.length,totalPins:pins.length,completedPins:pins.length,failedPins:0,status:'COMPLETED',createdAt:day+'T15:00:00Z',pins});
const compare=(was,p)=>compareRanks(scan('2026-12-11',p),scan('2026-12-09',was));
const old=pin('R1C1',6,{shown:true,ai:false,competitors:['A','B','C']});
const now=pin('R1C1',3,{shown:true,ai:true,competitors:['A','B','Roofing & Co.']});
test('ranking, AI and verified competitor gains can be shared separately',()=>{
 const c=compare([old],[now]),modes=reelChoices(c);
 assert.deepEqual(modes.map(m=>m.mode),['rank','ai','market','rival:c']);
 for(const m of modes)for(const t of [0,2,6,9,12.5,17.8]){
   const svg=frame(m,t,layout(m,2),{name:'A&B'},'');
   assert.ok(!/NaN|Infinity|undefined|<script>/.test(svg));assert.ok(svg.includes('roof repair'));
   assert.ok(m.caption.includes('roof repair'));
 }
});
test('when there was no AI answer or it was unreadable, there is no measurable inclusion win',()=>{
 for(const missing of [{shown:false,ai:false},{shown:true,ai:null}]){
   const c=compare([{...old,...missing}],[now]);
   assert.equal(signals(c).aiGains.length,0);
   assert.equal(reelChoices(c).some(x=>x.mode==='ai'),false);
 }
});
test('do not claim a takeover when an equal number of locations were lost or gained',()=>{
 const c=compare([old,pin('R1C2',1)],[now,pin('R1C2',4)]);
 assert.equal(signals(c).lost.length,1);
 assert.equal(signals(c).down[0].delta,-3);
 assert.equal(reelChoices(c).some(x=>x.mode==='market'),false);
});
test('a partial or duplicate rival list cannot establish displacement',()=>{
 for(const competitors of [['A','B'],['A','B',' B '],[]]){
  assert.equal(signals(compare([{...old,competitors}],[now])).rivals.length,0);
 }
});
test('no-opportunity and sparse grids stay honest about missing data',()=>{
 assert.equal(recommendation({pins:[pin('R1C1',2)]}),'local');
 assert.equal(recommendation({pins:[old,now]}),'dual');
 assert.equal(recommendation({pins:[{...now,kind:'none'}]}),'ai');
 assert.deepEqual(opportunities([now,pin('R1C2',11),{...old,review:true}]).map(o=>o.tier),[0,0,0]);
 const pins=[pin('R1C1',4),{...old,key:'R1C2',power:.6},pin('R1C3',8,{power:.4})];
 assert.deepEqual(opportunities(pins).map(o=>o.tier),[3,1,1]);
 assert.equal(opportunities([pins[0]])[0].valuable,false);
});
test('flagged, unmeasured and single-business results do not imply a numerical move',()=>{
 for(const p of [{...now,review:{}},{...now,kind:'own_onebox'},{...now,kind:'unknown'}]){
   assert.equal(signals(compare([old],[p])).moves.size,0);
 }
});

test('a flagged exit cannot create a takeover by changing the denominator',()=>{
 const c=compare([old,pin('R1C2',1)],[now,pin('R1C2',null,{kind:'outside',review:{time:30}})]);
 assert.equal(c.start,c.end);
 assert.equal(reelChoices(c).some(x=>x.mode==='market'),false);
});
