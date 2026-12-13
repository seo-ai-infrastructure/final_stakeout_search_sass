import assert from 'node:assert/strict';
import test from 'node:test';
import { mapPrivateChromeReport, type ChromePinInput, type ChromePinDetail, type ChromeReportInput } from '../apps/nextjs/src/lib/private-reports/mapChromeReport';

// Synthetic contract fixtures only. Never embed an owner's scan or capture data here.
function fixture(size: number) {
  const pins: ChromePinInput[] = Array.from({ length: size * size }, (_, i) => ({
    id: 'preview-fixture-' + i, rowIdx: Math.floor(i / size), colIdx: i % size,
    lat: 51.5 - Math.floor(i / size) * 0.009, lng: -0.15 + (i % size) * 0.014,
    city: 'Synthetic validation city', status: 'COMPLETED', rankFound: i % 9 + 1,
    packRank: { kind: 'ranked', rank: i % 9 + 1 },
    hasAiOverview: true, targetCitedInAi: true,
  }));
  const report: ChromeReportInput = {
    id: 'preview-contract-fixture', keyword: 'synthetic validation query', targetBusiness: 'Fixture Business',
    targetType: 'mobile_chrome', city: 'Synthetic validation city', stateCode: 'TEST', status: 'COMPLETED',
    createdAt: '2020-01-02T18:00:00Z', gridSize: size, spacingKm: 1,
    centerLat: 51.5 - (size - 1) / 2 * 0.009, centerLng: -0.15 + (size - 1) / 2 * 0.014,
    totalPins: pins.length, completedPins: pins.length, failedPins: 0, pins,
  };
  const details: ChromePinDetail[] = pins.map(p => ({
    id: p.id, insights: { ai: { presence: { status: 'parsed' }, named: ['Fixture Business'] },
      finder: [{ name: 'Fixture Competitor', pos: 1, ad: false }] },
  }));
  return { report, details };
}
import {studioModel,matchedBaseline} from '../apps/nextjs/src/lib/private-reports/adaptiveStudio';

function model(size:number, answers:number) {
  const {report,details}=fixture(size);
  const rows=report.pins.map((p,i)=>{
    p.hasAiOverview=p.targetCitedInAi=i<answers;
    return {...p, ...details[i], census:i<3?{tract:{id:i<2?'first':'second',inc:10000,own:100}}:null};
  });
  return studioModel(mapPrivateChromeReport(report,rows),rows);
}
test('buying power divides repeated tracts and keeps missing shares unknown',()=>{
  const m=model(5,2);
  assert.deepEqual(m.pins.slice(0,4).map(p=>p.power),[.25,.25,.5,null]);
  assert.deepEqual(m.pins.map(p=>p.power),model(5,0).pins.map(p=>p.power));
  assert.ok(!JSON.stringify(m).includes('"census"'));
});
test('sparse AI separates appearance, inclusion and coverage',()=>{
  const m=model(5,2);
  assert.equal(m.aiMode,'sparse');
  assert.deepEqual(m.cards.filter(c=>['shown','included','coverage'].includes(c.id)).map(c=>[c.count,c.denominator]),[[2,25],[2,2],[2,25]]);
  assert.equal(model(5,0).aiMode,'none');
  assert.equal(model(1,1).single,true);
});
test('only compare a prior scan with identical coordinates',()=>{
  const m=model(5,2),old=model(5,0);
  assert.equal(matchedBaseline(m,old),null);
  old.scan.createdAt='2019-01-02T18:00:00Z';
  assert.ok(matchedBaseline(m,old));
  old.pins[0].lat+=.001;
  assert.equal(matchedBaseline(m,old),null);
});

import {premiumModel,matchingGrid} from '../apps/nextjs/src/lib/private-reports/premiumModel';
for (const [size,answers] of [[1,0],[3,1],[5,2],[7,49],[9,0]]) {
  test('Premium Chrome report '+size+' square with '+answers+' AI results',()=>{
    const {report,details}=fixture(size);
    const rows=report.pins.map((p,i)=>{
      p.hasAiOverview=p.targetCitedInAi=i<answers;
      return {...p,...details[i],videoUrl:'private-storage-key'};
    });
    const {scan}=premiumModel(mapPrivateChromeReport(report,rows),rows,'external');
    assert.equal(scan.pins.length,size*size);
    assert.equal(scan.pins.filter(p=>p.shown).length,answers);
    assert.ok(!JSON.stringify(scan).includes('private-storage-key'));
    const previous={...scan,createdAt:'2020-01-01T00:00:00Z',pins:[...scan.pins].reverse()};
    assert.ok(matchingGrid(scan,previous));
    assert.ok(!matchingGrid(scan,{...previous,keyword:'other'}));
    assert.ok(!matchingGrid(scan,{...previous,spacingKm:2}));
    assert.ok(!matchingGrid(scan,{...previous,pins:previous.pins.map((p,i)=>i?p:{...p,lat:p.lat+.00001})}));
    assert.ok(!matchingGrid(scan,scan));
  });
}
