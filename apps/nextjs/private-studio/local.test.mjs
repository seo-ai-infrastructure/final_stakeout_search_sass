import test from 'node:test';
import assert from 'node:assert/strict';
import {market,plan,movementSummary,percent,fmtShare} from './local.mjs';
import {reelChoices} from './signals.mjs';
import {comparisons,compareRanks} from './rankingWins.mjs';
import {frame,layout} from './winFrames.mjs';

function pin(i,local=1,extra={}){
 const row=Math.floor(i/3),col=i%3;
 return {key:'R'+(row+1)+'C'+(col+1),status:'COMPLETED',row,col,lat:30-row,lng:10+col,
  x:.1+.35*col,y:.1+.35*row,kind:'ranked',local,competitors:['A','B','C'],...extra};
}
function scan(pins,day=9){
 return {targetBusiness:'Firm',city:'Town',stateCode:'FL',keyword:'guard service',gridSize:3,
 network:'Mobile',targetType:'mobile_chrome',failedPins:0,completedPins:pins.length,
 totalPins:pins.length,pins,status:'COMPLETED',createdAt:'2026-12-0'+day+'T15:00:00Z'};
}
test('unknowns, missing power, failed pins and zero ad counts are distinct',()=>{
 const m=market(scan([pin(0,1,{above:0}),pin(1,1,{above:null}),pin(2,2,{journey:{visible:false}}),pin(3,1,{status:'FAILED',above:1})]));
 assert.deepEqual([m.top.length,m.ranked.length,m.paid.length,m.screen.length,m.visible.length],[3,1,0,1,0]);
 assert.equal(m.share,null);
 assert.equal(fmtShare(m.share),'—');
 assert.equal(percent(0,0),'—');
 assert.equal(percent(0,1),'0%');
});
test('a side-by-side requires two playable recordings, equal rank, measured ad contrast',()=>{
 const clips=[pin(0,1,{above:4,video:'a'}),pin(1,1,{above:0,video:'b'}),pin(2,1,{above:0,video:'c'})];
 const m=market(scan(clips));
 assert.equal(m.duo.b.key,'R1C2');
 for(const patch of [{above:null},{local:2},{video:null},{review:true}])
   assert.equal(market(scan([clips[0],{...clips[1],...patch}])).duo,undefined);
});
test('scorecard adapts to sparse, all AI, AI-only, single listing and one pin',()=>{
 const pins=Array.from({length:9},(_,i)=>pin(i,2,{shown:i===0}));
 assert.equal(market(scan(pins)).sparse,true);
 assert.equal(market(scan(pins.map(p=>({...p,shown:true})))).scenario,'Local + AI search');
 assert.equal(market(scan(pins.map(p=>({...p,kind:'none',local:null,shown:true})))).scenario,'AI visibility');
 assert.equal(market(scan([pin(0)])).scenario,'Single location');
 const single=market(scan([pin(0,null,{kind:'own_onebox'}),pin(1,null,{kind:'other_onebox',holder:'Rival'})]));
 assert.equal(single.scenario,'Single business');
 assert.equal(single.first.length,1);
 assert.equal(single.leader.name,'Rival');
});
test('plans follow observed gaps and rank rather than brand or category',()=>{
 const s=scan(Array.from({length:9},(_,i)=>pin(i,i<6?2:i-2,{above:0,power:i/36})));
 const m=market(s),items=plan(s,m);
 assert.equal(items.length,3);
 assert.match(items[0].name,/south/);
 assert.deepEqual(items[0].pins.map(p=>p.row),[2,2,2]);
 assert.equal(items[2].pins[0].local,4);
 assert.ok(Math.abs(m.share-15/36)<.0001);
 assert.equal(m.rival.keys.length,3);
 assert.equal(plan(scan([]),market(scan([]))).length,0);
});
test('fixed weights, qualified rankings, numerical stability and independent ad trend',()=>{
 const was=scan([pin(0,4,{power:.1,above:1}),pin(1,2,{power:.9,above:0}),pin(2,1),pin(3,1)],2);
 const now=scan([pin(0,3,{power:.8,above:0}),pin(1,2,{power:.2,above:null}),pin(2,7,{review:true}),pin(3,1)]);
 const m=movementSummary(now,[was]);
 assert.equal(m.powerFrom,.2);
 assert.equal(m.powerTo,1);
 assert.equal(m.stable.length,2);
 assert.equal(m.breakthrough.length,1);
 assert.equal(m.changes.lost.length,0);
 assert.equal(m.avgFrom,1);assert.equal(m.avgTo,0);
 const [c]=comparisons(now,[was]);
 assert.deepEqual([c.n,c.start,c.end],[3,2,3]);
 const choice=reelChoices(c).find(x=>x.mode==='power');
 assert.equal(choice.stat,'20% → 100%');
 assert.match(choice.caption,/2 locations/);
 for(const t of [1,6,11,17])assert.doesNotMatch(frame(choice,t,layout(choice,1),{name:'Studio'},''),/NaN|Infinity|undefined/);
 assert.equal(reelChoices(c).some(x=>x.mode==='market'),false);
});
test('no history, mismatched grid, changed keyword and non-gains do not make wins',()=>{
 const s=scan([pin(0,1,{power:1})]),old=scan([pin(0,1,{power:1})],2);
 assert.equal(movementSummary(s,[]),null);
 for(const change of [{keyword:'other'},{gridSize:4},{pins:[{...old.pins[0],lat:11}]},{network:'WiFi'}])
   assert.equal(movementSummary(s,[{...old,...change}]),null);
 assert.deepEqual(reelChoices(compareRanks(s,old)),[]);
});
