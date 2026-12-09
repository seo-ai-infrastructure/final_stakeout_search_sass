import test from 'node:test';import assert from 'node:assert/strict';
import {computeCompetitorMomentum,largestGainCluster} from '../packages/core/competitorMomentum';
import type {DynamicsPin,DynamicsScan} from '../packages/core/searchDynamics';
const pin=(colIdx:number,rivalRank:number,depth=10):DynamicsPin=>{
 const names=Array.from({length:depth},(_,i)=>({name:i===rivalRank-1?'Rival':i===0?'Target':'Other '+i,pos:i+1,ad:false}));
 return {id:'p'+colIdx,rowIdx:0,colIdx,lat:27,lng:-82+colIdx/100,status:'COMPLETED',rankFound:1,hasAiOverview:false,targetCitedInAi:false,proxyMeta:{finderShown:true},insights:{v:1,finder:names,ai:{shown:false,named:[],sources:[]}}};
};
const scan=(pins:DynamicsPin[],d:number):DynamicsScan=>({id:'s'+d,targetBusiness:'Target',targetType:'mobile_maps',trackAiOverviews:false,totalPins:pins.length,pins,completedAt:new Date(d*86400000)});
test('whole grid gains across 3 scans, fixed denominator and clustered gains',()=>{
 const a=scan([pin(0,4),pin(1,5),pin(2,2)],0),b=scan([pin(0,3),pin(1,4),pin(2,2)],7),c=scan([pin(0,2),pin(1,3),pin(2,2)],14);
 const m=computeCompetitorMomentum(c,[b,a]),r=m.rows.find(r=>r.name==='Rival')!;
 assert.equal(m.top3Measured,3);assert.deepEqual(r.series.map(s=>s.top3),[33.3,66.7,100]);assert.equal(r.gained.length,2);assert.equal(r.largestGainCluster,2);assert.equal(r.positiveSteps,2);assert.equal(r.improvedPins,2);assert.equal(r.top10Delta,0);
});
test('unreadable depth does not become a loss and future or changed geometry is excluded',()=>{
 const a=scan([pin(0,2),pin(1,3,3)],0),b=scan([pin(0,2),pin(1,2)],7),future=scan([pin(0,2),pin(1,2)],8),different=scan([pin(0,2),{...pin(1,2),lat:28}],1);
 const m=computeCompetitorMomentum(b,[a,future,different]);assert.equal(m.dates.length,2);assert.equal(m.top10Measured,1);assert.equal(m.top3Measured,2);
 assert.equal(m.rows.find(r=>r.name==='Rival')!.top10Delta,0);
});
test('baseline includes all observed rivals, no fabricated historical lift',()=>{const a=scan([pin(0,5)],0),m=computeCompetitorMomentum(a,[]);assert.equal(m.rows.length,9);assert.equal(m.rows.find(r=>r.name==='Rival')!.top3Delta,null);assert.equal(m.aiMeasured,0);});
test('adjacent cluster does not count diagonal or separate points',()=>{assert.equal(largestGainCluster([{rowIdx:0,colIdx:0},{rowIdx:0,colIdx:1},{rowIdx:1,colIdx:2}]),2);});
