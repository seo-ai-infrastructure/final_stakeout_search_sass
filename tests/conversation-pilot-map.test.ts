import test from 'node:test';
import assert from 'node:assert/strict';
import {conversationPilotPoints} from '../apps/nextjs/src/lib/aiConversationDemo';
import {buildGrid,parseSpec} from '../packages/core/grid';
test('nine-point planner uses the identical real scan coordinates and row-major numbering',()=>{
  const center={lat:28.03915,lng:-81.946981};
  const spec=parseSpec({targetType:'mobile_google',keyword:'plumber near me',targetBusiness:'Example Plumbing',centerLat:center.lat,centerLng:center.lng,gridSize:3,spacingKm:1.60934,ispMode:'any',isps:[],trackAiOverviews:false,scheduleType:'once',network:'mobile'});
  const planned=conversationPilotPoints(center);
  assert.equal(planned.length,9);
  assert.equal(planned[4].role,'reference');
  assert.deepEqual(planned.map(p=>[p.lat,p.lng]),buildGrid(spec).map(p=>[p.lat,p.lng]));
  assert.deepEqual(planned.map(p=>p.number),[1,2,3,4,5,6,7,8,9]);
  assert.equal(new Set(planned.map(p=>p.lat+','+p.lng)).size,9);
});
