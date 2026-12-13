import {test} from 'node:test';
import assert from 'node:assert/strict';
import {overview,aiKind} from './overview.mjs';

const rank=local=>({kind:'ranked',local});
const rival=name=>({kind:'other_onebox',competitors:[name]});
test('Winner counts only use confirmed panels, never the same name leading the pack',()=>{
  const pins=[{...rival('B'),ai:true,shown:true,featured:2},rival(' b '),rival('A'),
    {...rank(1),kind:'own_onebox'},{...rank(5),competitors:['B']},
    {...rival('B'),review:{}},{kind:'none'},{kind:'unknown'},{kind:'outside'}];
  const {n,entries,groups}=overview(pins);
  assert.deepEqual(['panels','own','rival','pack','overlap'].map(n),[4,1,3,2,1]);
  assert.deepEqual(entries.map(n),[2,1]);
  assert.deepEqual(pins.filter(groups.get(entries[0]).fn),pins.slice(0,2));
});
test('Unidentified panels stay separate from ranked listings and named rivals',()=>{
  const a={kind:'other_onebox',competitors:['A','B']};
  const {groups,entries}=overview([a]);
  assert.equal(groups.get(entries[0]).label,'Name unavailable');
});
test('AI card rank, text, other inclusion, absence and missing evidence stay distinct',()=>{
  const a={shown:true,ai:true};
  assert.deepEqual([{...a,featured:1,named:true},{...a,named:true},{...a,site:true},
    {shown:true,ai:false},{shown:false,ai:false},{shown:true},{}].map(aiKind),
    ['card','mention','included','missing','absent','unknown','unknown']);
});
test('A format switch never causes a numeric gain, drop or new pack entry',()=>{
  const pairs=[[rank(10),rank(3)],[rank(5),rank(5)],[rank(1),rank(3)],
    [{kind:'outside'},rank(2)],[rank(7),rival('A')],[rival('A'),rank(1)],
    [{kind:'own_onebox',local:1},rank(3)],[rank(6),{...rank(1),review:{}}]]
    .map(([was,p])=>({was,p}));
  const m=overview(pairs.map(a=>a.p),{pairs});
  assert.deepEqual(['up','down','same','entered'].map(m.n),[1,1,1,2]);
  assert.deepEqual([m.gained,m.paired,m.comparable,m.then,m.now],[7,4,3,1,3]);
  assert.equal(m.byPin.get(pairs[4].p).was.local,7);
  assert.equal(overview(pairs.map(a=>a.p)).comparable,0);
});
