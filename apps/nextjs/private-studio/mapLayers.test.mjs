import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rankMark,noPackBand,incomeStyle,incomeColors,tilePlan,gridCenter} from './mapLayers.mjs';

test('Classic map uses the AI trigger even when the business is absent from the AI answer',()=>{
  const p={kind:'ranked',local:1,shown:true,ai:false};
  assert.equal(rankMark(p).style['--ring'],'#e879f9');
  assert.equal(rankMark({...p,shown:false}).style['--ring'],'transparent');
  assert.deepEqual([1,2,3,4,10,11,20,21].map(local=>rankMark({...p,local}).band),['first','top3','top3','lower','lower','beyond','beyond','outside']);
  assert.deepEqual(['own_onebox','other_onebox','outside','none','unknown'].map(kind=>rankMark({kind}).label),['1-Box','1-Box','20+','N/A','—']);
});
test('A page without a local pack is never shown as 20+',()=>{
  const ai=rankMark({kind:'none',aiPack:true,shown:true}), none=rankMark({kind:'none',shown:true}), miss=rankMark({kind:'outside'});
  assert.deepEqual([ai.band,ai.label,none.band,none.label,miss.band,miss.label],['aipack','AI','nopack','N/A','outside','20+']);
  for(const mark of [ai,none])assert.notEqual(mark.style['--mark'],miss.style['--mark']);
  // A real list the business is missing from stays 20+, whatever the AI Overview showed.
  assert.equal(noPackBand({kind:'outside',aiPack:true}),null);
});
test('Income shading skips missing values and dims unreliable estimates',()=>{
  assert.equal(incomeStyle({}),null);
  assert.equal(incomeStyle({inc:null}),null);
  assert.notEqual(incomeStyle({inc:150000}).fill,incomeStyle({inc:149999}).fill);
  assert.ok(incomeStyle({inc:50000,rel:0}).opacity<incomeStyle({inc:50000}).opacity);
});
test('Projected grid center and wrapped tile addresses stay within bounds',()=>{
  const v={pixelWidth:1024,pixelHeight:768,zoom:9,worldPixelOrigin:{x:-512,y:65536-384},longitudeWrapCenter:-180};
  assert.deepEqual(gridCenter({centerLat:0,centerLng:180},{viewport:v},false),[.5,.5]);
  const plan=tilePlan(v,4,13);
  assert.ok(plan.tiles.length>0&&plan.tiles.length<=36);
  assert.ok(plan.tiles.every(t=>t.x>=0&&t.y>=0&&t.x<2**t.z&&t.y<2**t.z));
});

test('Income legend follows the six blue map bands from dark to light',()=>{
  const fills=[39999,40000,60000,80000,100000,150000].map(inc=>incomeStyle({inc}).fill);
  assert.deepEqual(fills,incomeColors);
  let last=0;
  for(const fill of fills){
    const [r,g,b]=fill.slice(1).match(/../g).map(v=>parseInt(v,16));
    assert.ok(b>g && g>r && r+g+b>last);
    last=r+g+b;
  }
});
