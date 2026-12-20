import test from 'node:test';
import assert from 'node:assert/strict';
import {recordingManifest,sourceFolder,frameFile} from '../packages/core/chromeRecording';
const sample={duration:33,times:[0,1000000,1456789,4000000],chapters:[
 {time:1,type:'query',label:'Search query',opening:false},
 {time:1.456789,type:'local',label:'Business listing',opening:true}
],journey:{automatic:true,first:1.456789,at:1.456789,listing:1.456789,visible:true,sponsored:false,depth:0,hours:'Open'}};
test('derived frame keys are scoped to a single scan, pin and recording attempt',()=>{
 const path='scans/a/pin_1_2/abcdef123456/video.mp4';
 assert.equal(sourceFolder('a',1,2,path),'scans/a/pin_1_2/abcdef123456/journey-v1/');
 assert.equal(frameFile(1.456789),'1456789.webp');
 for(const value of [path.replace('/a/','/b/'),path.replace('_2','_1'),path.replace('abcdef','../'),path+'?file=other'])assert.equal(sourceFolder('a',1,2,value),null);
});
test('recording metadata cannot add arbitrary fields or claim unobserved actions',()=>{
 const output=recordingManifest({...sample,videoUrl:'private',journey:{...sample.journey,call:true,phone:true,ocr:'raw'}},false);
 assert.deepEqual(output,sample);
 assert.equal(recordingManifest({...sample,journey:{...sample.journey,at:1,listing:1}},false)?.journey.depth,undefined);
});
test('v1 recording indexes stay within the three-minute timeline even for longer sources',()=>{
 const full={...sample,duration:180,times:[...sample.times,179999999]};
 assert.deepEqual(recordingManifest(full,false),full);
 assert.equal(recordingManifest({...full,duration:184.2},false),null);
 assert.equal(recordingManifest({...full,times:[...full.times,180000001]},false),null);
 assert.equal(recordingManifest({...full,chapters:[{...sample.chapters[0],time:180}],times:[180000000]},false),null);
});
test('reject malformed times, duplicate chapters, unknown labels and false AI chapters',()=>{
 for(const data of [{times:[0,1,1]},{times:[0,1]},{duration:1},{chapters:[]},{chapters:[sample.chapters[0],sample.chapters[0]]},
 {chapters:[{...sample.chapters[0],type:'ai',label:'AI Overview'}]},{chapters:[{...sample.chapters[0],label:'private text'}]}])
 assert.equal(recordingManifest({...sample,...data},false),null);
});
