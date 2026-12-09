import test from 'node:test';import assert from 'node:assert/strict';
import {uniqueEvidencePoints,groupChallengers} from '../apps/nextjs/src/components/dynamicsPresentation';
const p=(id:string,rowIdx:number,colIdx:number,after=6)=>({id,rowIdx,colIdx,before:null,after});
test('coordinate deduplication retains first receipt and row-major order',()=>{assert.deepEqual(uniqueEvidencePoints([p('b',1,0),p('a',0,1),p('duplicate',0,1),p('c',0,0)]).map(p=>p.id),['c','a','b']);});
const c=(name:string,id:string,rowIdx:number,colIdx:number,rank:number,pressureScore=55.7)=>({name,id,rowIdx,colIdx,rank,pressureScore,previousRank:null,gridTop3Delta:null,adjacentTop3:true,aioNamed:null});
test('tied pressure retains exact scores, groups name-matched pins, ranks then counts',()=>{const result=groupChallengers([c('A','a',0,0,5),c('B','b',0,1,4),c(' C ','c',0,2,4),c('c','d',1,2,4),c('c','dup',1,2,4)]);assert.deepEqual(result.map(x=>[x.leader.name.trim(),x.pointCount,x.leader.pressureScore]),[['C',2,55.7],['B',1,55.7],['A',1,55.7]]);});
