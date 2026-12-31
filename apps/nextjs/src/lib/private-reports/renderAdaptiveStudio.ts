import 'server-only';
import {withoutFlags} from '@stakeout/core/aiFlags';
import {nameChain,nameScope,historicalName} from './listingContinuity';
import {winningRadius, type InsightPin} from '../marketInsights';
import {CENSUS_VINTAGE} from '../censusLayer';
import {reelGrant} from './reelGrant';
import {recordingIndex} from './recordingIndex';
import {db} from '@stakeout/db';
import {packRankReading} from '@stakeout/core/localRank';
import type {PrivateReportConfig} from '../privateReportAccess';
import {loadPrivateChromeReport} from './loadChromeReport';
import {mapPrivateChromeReport, privateReportJson} from './mapChromeReport';
import {chromeReportAsset,assetDataUrl} from './chromeReportAssets';
import {clientScan,premiumModel,matchingGrid,historyIdentity,type PremiumScan} from './premiumModel';
import {reviewedEvidence} from './premiumBundle';
import {previewHead,escapeHtml} from '../sharePreview';
import {accountNames} from '@stakeout/core/clients';
import {brandForUser,brandLogo} from '@stakeout/core/brands';
import {brandInForce,hasWhiteLabel} from '@stakeout/core/brandInForce';

const owner=(scope:PrivateReportConfig)=>({id:scope.scanId,userId:scope.ownerId,targetType:'mobile_chrome'});
const localVideo=()=>Boolean(process.env.R2_ACCESS_KEY_ID&&process.env.R2_SECRET_ACCESS_KEY);
async function history(scope:PrivateReportConfig,model:ReturnType<typeof premiumModel>,report:Awaited<ReturnType<typeof loadPrivateChromeReport>>,shareToken?:string){
  const client=Boolean(shareToken);
  const {flags}=report,current=model.scan;
  if(current.status!=='COMPLETED'||current.pins.length!==current.totalPins)return {results:[],match:undefined};
  const identity=await db.gridScan.findFirst({where:owner(scope),select:{
    campaignId:true,targetBusiness:true,keyword:true,targetDomain:true,targetKgmid:true,targetPlaceId:true,
    gridSize:true,spacingKm:true,centerLat:true,centerLng:true,network:true,trackAiOverviews:true,
    city:true,stateCode:true,totalPins:true,createdAt:true,userId:true,targetType:true,
  }});
  if(!identity)return {results:[],match:undefined};
  const {createdAt,targetKgmid,...criteria}=identity;
  const {campaignId,targetBusiness,...grid}=criteria;
  const names=await accountNames(scope.ownerId);
  const self={targetBusiness,targetKgmid};
  const aliases=names.aliases(self);
  const links=await nameChain({targetBusiness,campaignId},async key=>
    (await db.kept.findUnique({where:{scope_key:{scope:nameScope(scope.ownerId),key}},select:{value:true}}))?.value);
  const change=links[0];
  const campaigns=[{campaignId,targetBusiness},...links.map(l=>({campaignId:l.priorCampaign,targetBusiness:l.former}))];
  const base={...grid,status:'COMPLETED',createdAt:{lt:createdAt}};
  const where={...base,AND:[{OR:campaigns}]};
  const known=criteria.campaignId&&criteria.targetDomain ? await db.gridScan.findMany({
    where:{...where,targetKgmid:{not:null}},select:{targetKgmid:true},distinct:['targetKgmid'],take:2,
  }):[];
  const business=historyIdentity(targetKgmid,known.map(r=>r.targetKgmid),criteria.campaignId,criteria.targetDomain);
  // Names the owner merged into one client also belong here, for the same Google listing only.
  const included={...base,OR:[{AND:[{OR:campaigns},business]},...(aliases.length>1?[{targetBusiness:{in:aliases}}]:[])]};
  // Keep each query small even for dense grids. No storage keys or raw readings go to the browser.
  const results=[];
  let cursor:string|undefined;
  do {
    const batch=await db.gridScan.findMany({
      where:{...included,...(client?{shareToken:{not:null}}:{})},orderBy:[{createdAt:'desc'},{id:'desc'}],
      ...(cursor?{cursor:{id:cursor},skip:1}:{}),take:5,
      select:{id:true,shareToken:true,createdAt:true,targetKgmid:true,targetBusiness:true,campaignId:true,pins:{select:{id:true,rowIdx:true,colIdx:true,lat:true,lng:true,city:true,status:true,
        rankFound:true,videoUrl:true,proxyMeta:true,topCompetitors:true,hasAiOverview:true,targetCitedInAi:true,insights:true}}}
    });
    cursor=batch.length===5?batch[4].id:undefined;
    for(const {shareToken:priorToken,...row} of batch){
      if(!row.pins.length||row.pins.length!==current.totalPins)continue;
      const linked=campaigns.some(c=>c.campaignId===row.campaignId&&c.targetBusiness===row.targetBusiness);
      // Another branch can go by one of the merged names: it stays out.
      if(aliases.length>1&&!names.same(row,self)&&!(linked&&row.targetKgmid===targetKgmid))continue;
      const pins=row.pins.map(p=>({...(flags?p:withoutFlags(p)),packRank:packRankReading(p,row.targetBusiness)}));
      const raw={...criteria,...row,pins,status:'COMPLETED',failedPins:0,completedPins:pins.length};
      const old={...historicalName(premiumModel(mapPrivateChromeReport(raw,pins),pins,!client&&localVideo()?'private':'external').scan,row.campaignId,
        row.targetBusiness!==current.targetBusiness?{name:current.targetBusiness,former:row.targetBusiness,priorCampaign:row.campaignId}:null),
        // The query matched the saved website; a report may show one borrowed from the account's other scans.
        targetDomain:current.targetDomain,...(names.same(row,self)?{oneName:true}:{})};
      if(!matchingGrid(current,old))continue;
      // Mint only after the same owner, business, keyword and full grid match.
      const clips=new Map<string,string>();
      if(shareToken&&localVideo()){
        for(const pin of row.pins){
          const grant=reelGrant(shareToken,priorToken,row.id,pin);
          if(grant)clips.set('R'+(pin.rowIdx+1)+'C'+(pin.colIdx+1),
            '/api/proof/'+encodeURIComponent(pin.id)+'/reel?share='+shareToken+'&clip='+grant);
        }
      }
      results.push({...old,...(client?{share:''}:{}),identityFallback:(names.id(row)??null)!==(names.id(self)??null),
        pins:old.pins.map(({key,row,col,lat,lng,status,kind,local,shown,ai,above,competitors,video,aiPack})=>
          ({key,row,col,lat,lng,status,kind,local,shown,ai,above,competitors,...(aiPack?{aiPack}:{}),...(video?{video}:{}),...(clips.has(key)?{reel:clips.get(key)}:{})}))});
    }
  } while(cursor);
  return {results:results.reverse(),match:change?.correctionScan===scope.scanId?{former:change.former}:undefined};
}

/** The account's white label, only while its plan includes it. The logo travels inside the page, so slides and reels can draw it. */
async function whiteLabel(ownerId:string){
  const saved=await brandForUser(ownerId).catch(()=>null);
  const [brand,allowed]=await Promise.all([brandInForce(saved),hasWhiteLabel(ownerId,saved)]);
  const logo=brand?.hasLogo?await brandLogo(brand.domain).catch(()=>null):null;
  return {allowed,brand:brand?{name:brand.name,color:brand.accent,logo:logo?assetDataUrl(logo.data,logo.type):''}:null};
}

export async function renderAdaptiveStudio(scope:PrivateReportConfig,nonce:string,shareToken?:string){
  const client=Boolean(shareToken);
  const [report,css,js,logo,regular,bold,shared,review,label]=await Promise.all([
    loadPrivateChromeReport(scope,true,shareToken),chromeReportAsset('premium.css'),chromeReportAsset('premium.js'),
    chromeReportAsset('brand.svg'),chromeReportAsset('regular.woff'),chromeReportAsset('bold.woff'),
    client?null:db.gridScan.findFirst({where:{...owner(scope),shareToken:{not:null}},select:{id:true}}),
    client?null:reviewedEvidence(scope),
    whiteLabel(scope.ownerId)
  ]);
  const model=premiumModel(report,report.detailRows,client||localVideo()?'private':shared?'shared':'external');
  const reviewed=review?.createdAt===model.scan.createdAt?review:null;
  const [indexed,historyRows]=await Promise.all([
    localVideo()&&!reviewed?recordingIndex(scope).catch(()=>{console.warn('Recording chapters unavailable');return null}):null,
    history(scope,model,report,shareToken).catch((err:unknown)=>{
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
  const scanned=report.recordedBusiness?{recordedBusiness:report.recordedBusiness}:{};
  const {status,attribution,dataUrl}=report.basemap;
  const fonts=[assetDataUrl(regular,'font/woff'),assetDataUrl(bold,'font/woff')];
  const details=new Map(report.detailRows.map(p=>['R'+(p.rowIdx+1)+'C'+(p.colIdx+1),p]));
  const radius=winningRadius(model.scan.pins.map(p=>({
    id:p.key,lat:p.lat,lng:p.lng,status:p.status,rankFound:p.kind==='own_onebox'?1:p.local,
    insights:details.get(p.key)?.insights as InsightPin['insights']
  })),{lat:model.scan.centerLat,lng:model.scan.centerLng})?.radius;
  const audience=shareToken
    ? {shared:true,scan:{...clientScan(model.scan,shareToken),...scanned}}
    : {scan:{...model.scan,...scanned},classicId:scope.scanId,whiteLabel:label.allowed,linked:Boolean(shared),listingMatch:historyRows?.match,reviewed};
  const payload={...model,...indexed,...audience,history:historyRows?.results??null,brand:label.brand,logo:label.brand?'':assetDataUrl(logo,'image/svg+xml'),fonts,
    map:{...model.projection,viewport:report.projection,radius,
      vintage:/^acs\d{4}$/.test(CENSUS_VINTAGE)?CENSUS_VINTAGE:null,
      credit:status==='available'?attribution:'Coordinates only · map imagery unavailable',
      surround:report.basemap.surround,image:status==='available'?dataUrl:null}};
  const style=css.toString().replaceAll('__REGULAR__',()=>fonts[0]).replaceAll('__BOLD__',()=>fonts[1]);
  // A pasted client link previews with the business and the search, like the classic one.
  const head=shareToken?previewHead({...model.scan,network:/mobile/i.test(String(model.scan.network))?'mobile':'other'},label.brand?.name??null)
    :`<title>Reporting 2.0 · ${escapeHtml(label.brand?.name??'Stakeout Search')}</title>`;
  const loading=label.brand?escapeHtml(label.brand.name):'<b>Stakeout</b> Search';
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  ${head}<style>${style}</style></head><body><div id="root"><div role="status" class="studio-loading">${loading}<small>Loading your Chrome report…</small><i></i><i></i></div></div>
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
