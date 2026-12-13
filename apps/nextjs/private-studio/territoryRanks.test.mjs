import assert from 'node:assert/strict';
import test from 'node:test';
import {localResult,localPair,standings} from './territoryRanks.mjs';

const pin = (local,competitors,extra={}) => ({kind:'ranked',local,competitors,...extra});
const pair = p => localPair(localResult(p,'Us'),'Rival');

test('Both businesses cover every top three, but only the eight firsts belong to the rival',()=>{
  const pins = Array.from({length:25},(_,i)=>i<17?pin(1,['Us','Rival','Other']):
    i<22?pin(2,['Rival','Us','Other']):pin(3,['Rival','Other','Us']));
  const {results,board,known} = standings(pins,'Us');
  assert.equal(known,25);
  assert.deepEqual(board.map(x=>x.pins.length),[17,8]);
  assert.deepEqual(board[1].pins,pins.slice(17));
  assert.equal([...results.values()].filter(r=>r.mine && r.positions.has('rival')).length,25);
  assert.deepEqual(pair(pins[0]),{left:'1',right:'2',winner:'mine'});
  assert.deepEqual(pair(pins[24]),{left:'3',right:'1',winner:'theirs'});
  assert.deepEqual(pair(pin(2,['Other','Us','Rival'])),{left:'2',right:'3',winner:''});
});
test('Missing, partial and disputed lists can never promote a lower rival to #1',()=>{
  const lower=pin(5,['Rival'],{packPositions:[2]});
  const review=pin(1,['Us','Rival','Other'],{review:true});
  const duplicate=pin(4,['Rival','RIVAL','Other']);
  const conflict=pin(1,['Rival','Another','Other']);
  assert.equal(pair(lower).right,'2');
  for(const p of [review,duplicate,conflict,pin(4,['Rival']),pin(null,[],{kind:'unknown'})])assert.equal(pair(p).right,'?');
  assert.equal(standings([lower,review,duplicate,pin(4,['Rival'])],'Us').known,0);
  assert.equal(pair(pin(8,['Other','A','B'])).right,'—');
  assert.equal(pair(pin(4,[' RIVAL  ','A','B'])).right,'1');
});
test('Single panels and out-of-range results keep their distinct markers',()=>{
  const own=pin(1,['Us'],{kind:'own_onebox'}), other=pin(null,['Rival'],{kind:'other_onebox'});
  assert.deepEqual(pair(own),{left:'1-Box',right:'—',winner:''});
  assert.deepEqual(pair(other),{left:'NF',right:'1-Box',winner:''});
  assert.equal(standings([own,other],'Us').known,0);
  assert.deepEqual(pair(pin(null,['Rival','B','C'],{kind:'outside'})),{left:'20+',right:'1',winner:'theirs'});
  assert.equal(pair(pin(null,[],{kind:'none'})).left,'20+');
});
