import 'server-only';
import {withoutFlags} from '@stakeout/core/aiFlags';
import {listingEvidence,rankedAnchor,reconcileListing} from './listingContinuity';
import {recordingIndex} from './recordingIndex';
import {db} from '@stakeout/db';
import {packRankReading} from '@stakeout/core/localRank';
import type {PrivateReportConfig} from '../privateReportAccess';
import {loadPrivateChromeReport} from './loadChromeReport';
import {mapPrivateChromeReport, privateReportJson} from './mapChromeReport';
import {chromeReportAsset,assetDataUrl} from './chromeReportAssets';
import {premiumModel,matchingGrid,historyIdentity,type PremiumScan} from './premiumModel';
import {reviewedEvidence} from './premiumBundle';

const owner=(scope:PrivateReportConfig)=>({id:scope.scanId,userId:scope.ownerId,targetType:'mobile_chrome'});
const localVideo=()=>Boolean(process.env.R2_ACCESS_KEY_ID&&process.env.R2_SECRET_ACCESS_KEY);
async function history(scope:PrivateReportConfig,model:ReturnType<typeof premiumModel>,report:Awaited<ReturnType<typeof loadPrivateChromeReport>>){
  const {flags}=report,current=model.scan;
  if(current.status!=='COMPLETED'||current.pins.length!==current.totalPins)return {results:[],match:undefined};
  const identity=await db.gridScan.findFirst({where:owner(scope),select:{
    campaignId:true,targetBusiness:true,keyword:true,targetDomain:true,targetKgmid:true,targetPlaceId:true,
    gridSize:true,spacingKm:true,centerLat:true,centerLng:true,network:true,trackAiOverviews:true,
    city:true,stateCode:true,totalPins:true,createdAt:true,userId:true,targetType:true,
  }});
  if(!identity)return {results:[],match:undefined};
  const {createdAt,targetKgmid,...criteria}=identity;
  const where={...criteria,status:'COMPLETED',createdAt:{lt:createdAt}};
  const known=criteria.campaignId&&criteria.targetDomain ? await db.gridScan.findMany({
    where:{...where,targetKgmid:{not:null}},select:{targetKgmid:true},distinct:['targetKgmid'],take:2,
  }):[];
  const business=historyIdentity(targetKgmid,known.map(r=>r.targetKgmid),criteria.campaignId,criteria.targetDomain);
  // Keep each query small even for dense grids. No storage keys or raw readings go to the browser.
  const candidates=[];
  // Strong identifiers take precedence. A name reordering is only relevant on name-only scans.
  const byName=!criteria.targetPlaceId&&!targetKgmid&&!known.length;
  let cursor:string|undefined;
  do {
    const batch=await db.gridScan.findMany({
      where:{...where,...business},orderBy:[{createdAt:'desc'},{id:'desc'}],
      ...(cursor?{cursor:{id:cursor},skip:1}:{}),take:5,
      select:{id:true,createdAt:true,targetKgmid:true,pins:{select:{id:true,rowIdx:true,colIdx:true,lat:true,lng:true,city:true,status:true,
        rankFound:true,proxyMeta:true,topCompetitors:true,hasAiOverview:true,targetCitedInAi:true,insights:true}}}
    });
    cursor=batch.length===5?batch[4].id:undefined;
    for(const row of batch){
      if(!row.pins.length||row.pins.length!==current.totalPins)continue;
      const pins=row.pins.map(p=>({...(flags?p:withoutFlags(p)),packRank:packRankReading(p,criteria.targetBusiness)}));
      const raw={...criteria,...row,pins,status:'COMPLETED',failedPins:0,completedPins:pins.length};
      const old=premiumModel(mapPrivateChromeReport(raw,pins),pins,'external').scan;
      if(!matchingGrid(current,old))continue;
      const evidence=byName?listingEvidence(criteria.targetBusiness,pins):null;
      candidates.push({old,evidence,identityFallback:row.targetKgmid!==targetKgmid});
    }
  } while(cursor);
  let anchor:ReturnType<typeof rankedAnchor>=null;
  const results=[];
  for(const {old,evidence,identityFallback} of candidates.reverse()){
    const adjusted=reconcileListing(old,evidence,anchor);
    anchor=rankedAnchor(old,evidence)??anchor;
    results.push({...old,identityFallback,listingMatch:adjusted?.info,
      pins:(adjusted?.pins??old.pins).map(({key,row,col,lat,lng,status,kind,local,shown,ai,above,competitors})=>
        ({key,row,col,lat,lng,status,kind,local,shown,ai,above,competitors}))});
  }
  const match=anchor&&reconcileListing(current,listingEvidence(current.targetBusiness,report.detailRows),anchor);
  if(match){
    current.pins=match.pins;
    const top=(p:PremiumScan['pins'][number])=>p.local!=null&&p.local<=3;
    for(const card of model.cards){
      if(card.id==='top')card.count=current.pins.filter(top).length;
      if(card.id==='first')card.count=current.pins.filter(p=>p.local===1).length;
      if(card.id==='reach')card.count=current.pins.filter(p=>p.ai!=null&&(p.ai||top(p))).length;
    }
  }
  return {results,match:match?.info};
}

export async function renderAdaptiveStudio(scope:PrivateReportConfig,nonce:string){
  const [report,css,js,logo,regular,bold,shared,review]=await Promise.all([
    loadPrivateChromeReport(scope,true),chromeReportAsset('premium.css'),chromeReportAsset('premium.js'),
    chromeReportAsset('brand.svg'),chromeReportAsset('regular.woff'),chromeReportAsset('bold.woff'),
    db.gridScan.findFirst({where:{...owner(scope),shareToken:{not:null}},select:{id:true}}),
    reviewedEvidence(scope)
  ]);
  const model=premiumModel(report,report.detailRows,localVideo()?'private':shared?'shared':'external');
  const reviewed=review?.createdAt===model.scan.createdAt?review:null;
  const [indexed,historyRows]=await Promise.all([
    localVideo()&&!reviewed?recordingIndex(scope).catch(()=>{console.warn('Recording chapters unavailable');return null}):null,
    history(scope,model,report).catch((err:unknown)=>{
    console.error('Private Chrome history failed',err instanceof Error?err.name:'unknown');return null;
    })
  ]);
  // The video analyzer used the original search name. Withhold name-dependent conclusions on a renamed listing.
  if(historyRows?.match&&indexed){
    for(const item of Object.values(indexed.journey)){
      const j=item as Record<string,unknown>;
      for(const key of ['visible','at','listing','depth','hours'])delete j[key];
    }
  }
  const {status,attribution,dataUrl}=report.basemap;
  const fonts=[assetDataUrl(regular,'font/woff'),assetDataUrl(bold,'font/woff')];
  const payload={...model,...indexed,classicId:scope.scanId,history:historyRows?.results??null,listingMatch:historyRows?.match,reviewed,logo:assetDataUrl(logo,'image/svg+xml'),fonts,
    map:{...model.projection,credit:status==='available'?attribution:'Coordinates only · map imagery unavailable',
      image:status==='available'?dataUrl:null}};
  const style=css.toString().replaceAll('__REGULAR__',()=>fonts[0]).replaceAll('__BOLD__',()=>fonts[1]);
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Reporting 2.0 · Stakeout Search</title><style>${style}</style></head><body><div id="root"><div role="status" class="studio-loading"><b>Stakeout</b> Search<small>Loading your Chrome report…</small><i></i><i></i></div></div>
  <script nonce="${nonce}" type="application/json" id="report-payload">${privateReportJson(payload)}</script>
  <script nonce="${nonce}">${js.toString().replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
  return {body:html,type:'text/html; charset=utf-8'};
}

// The isolated preview has no production storage secrets. A shared recording may use
// its existing access grant. Verify scan ownership and pin membership again on every request.
export async function recordingLocation(scope:PrivateReportConfig,key:string){
  const match=/^R([1-9]\d{0,3})C([1-9]\d{0,3})$/.exec(key);
  if(!match||process.env.VERCEL_ENV!=='preview')return null;
  const pin=await db.gridPin.findFirst({where:{scanId:scope.scanId,rowIdx:+match[1]-1,colIdx:+match[2]-1,
    status:'COMPLETED',videoUrl:{not:null},scan:owner(scope)},select:{id:true,scan:{select:{shareToken:true}}}});
  if(!pin?.scan.shareToken)return null;
  const url=new URL('https://www.stakeoutsearch.com/api/proof/'+encodeURIComponent(pin.id));
  url.searchParams.set('kind','video');url.searchParams.set('share',pin.scan.shareToken);
  const result=await fetch(url,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(8000)});
  const redirect=result.headers.get('location');
  if(result.status!==307||!redirect)return null;
  const dest=new URL(redirect);
  return dest.protocol==='https:'&&dest.hostname.endsWith('.r2.cloudflarestorage.com')?dest.href:null;
}
