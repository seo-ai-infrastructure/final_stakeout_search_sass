import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareRanks, comparisons, preferred} from './rankingWins.mjs';
import {frame, layout} from './winFrames.mjs';

function scan(day,values){
  return {keyword:'roof repair',targetBusiness:'Roofing & Co.',city:'Test',stateCode:'FL',targetType:'mobile_chrome',
    gridSize:values.length,spacingKm:1,totalPins:values.length,completedPins:values.length,failedPins:0,status:'COMPLETED',
    createdAt:day+'T15:00:00Z',pins:values.map((local,i)=>({key:'R1C'+(i+1),row:0,col:i,lat:22,lng:51+i/100,
      x:(i+1)/(values.length+1),y:.5,status:'COMPLETED',kind:'ranked',local}))};
}
const compare=(a,b)=>compareRanks(scan('2026-12-09',b),scan('2026-11-25',a));
test('lead with a top-three entry and disclose flat grid coverage',()=>{
 const c=compare([8,4,2,5],[5,3,7,6]);
 assert.equal(c.wins.length,2);assert.equal(c.hero.p.key,'R1C2');
 assert.equal(c.start,c.end);assert.match(c.caption,/roof repair/);assert.match(c.caption,/#4 → #3/);assert.match(c.caption,/held at 1 of 4/);
});
test('standstill or loss produces no win or caption',()=>{
 const c=compare([1,4],[2,4]);assert.equal(c.hero,undefined);assert.equal(c.caption,'');
 assert.equal(preferred(comparisons(c.now,[])),undefined);
});
test('reject mismatched grids, queries, incomplete data and future frames',()=>{
 const c=compare([4,3],[3,3]);
 for(const overrides of [{keyword:'unrelated'},{targetBusiness:'Other'},{spacingKm:2},{status:'FAILED'},{createdAt:c.now.createdAt},
 {pins:[c.old.pins[0],c.old.pins[0]]},{pins:[{...c.old.pins[0],lng:4},c.old.pins[1]]}]){
  assert.equal(compareRanks(c.now,{...c.old,...overrides}),null);
 }
 assert.ok(compareRanks(c.now,{...c.old,pins:c.old.pins.slice().reverse()}).hero);
});
test('do not invent a numeric rank for unmeasured pins, single panels or 20+',()=>{
 const c=compare([8],[1]),before=kind=>({...c.old,pins:[{...c.old.pins[0],local:null,kind}]});
 for(const k of ['unknown','none','own_onebox','other_onebox'])assert.equal(compareRanks(c.now,before(k)).wins.length,0);
 const entered=compareRanks(c.now,before('outside'));
 assert.equal(entered.hero.change,null);assert.match(entered.caption,/20\+ → #1/);
 c.now.pins[0].review=true;assert.equal(compareRanks(c.now,c.old).wins.length,0);
});
test('use the first winning baseline in the last 30 days, no AI required',()=>{
 const c=compare([7],[2]);
 const options=comparisons(c.now,[scan('2026-09-01',[20]),c.old,scan('2026-12-01',[3])]);
 assert.equal(preferred(options).old.createdAt,c.old.createdAt);
});
test('render escaped keywords across the entire reel',()=>{
 const c=compare([7],[1]);c.now.keyword='<script> & "a"';
 for(const t of [0,4.3,7,10,14.1,17.9]){
   const svg=frame(c,t,layout(c,2),{name:'A&B'},'');
   assert.ok(!/NaN|Infinity|<script>/.test(svg));assert.ok(svg.includes('&lt;script&gt;'));
 }
});
