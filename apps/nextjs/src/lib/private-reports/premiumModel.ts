import {studioModel} from './adaptiveStudio';
import type {mapPrivateChromeReport} from './mapChromeReport';
import {storedOrganic} from '@stakeout/core/organicResults';

type Report=ReturnType<typeof mapPrivateChromeReport>;
type Row=Parameters<typeof studioModel>[1][number] & {zip?:string|null;topCompetitors?:unknown};
const record=(x:unknown)=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const strings=(x:unknown)=>Array.isArray(x)?x.filter((s):s is string=>typeof s==='string'&&!!s.trim()).map(s=>s.slice(0,250)):[];
export function premiumModel(report:Report,details:Row[],videoMode:'private'|'shared'|'external'){
  const model=studioModel(report,details),a=model.scan;
  const rows=new Map(details.map(r=>[`R${r.rowIdx+1}C${r.colIdx+1}`,r]));
  const evidence=new Map(report.evidence.pins.map(e=>[e.id,e]));
  const pins=model.pins.map(p=>{
    const d=rows.get(p.id),e=evidence.get(p.id)!;
    const raw=record(d?.insights),presence=record(record(raw.ai).presence);
    const web=storedOrganic(raw.organic);
    const competitors=p.panel?[p.panel]:p.rivals.length?p.rivals:strings(d?.topCompetitors).slice(0,3);
    const organic=web?.state==='captured'?web.results.map(r=>({rank:r.position,domain:r.domain,title:r.title})):[];
    return {key:p.id,row:p.row,col:p.col,lat:p.lat,lng:p.lng,x:p.x,y:p.y,zip:d?.zip||'',started:p.started,
      status:'COMPLETED',power:p.power,kind:p.local,local:p.rank,localMeasured:p.top!==null,competitors,
      // A partial Finder list may begin at #2 or skip a position. Keep its actual ranks.
      ...(p.rivals.length && !p.panel ? {packPositions:e.localTop3.map(entry=>entry.pos)} : {}),
      // No local pack on the page, but the AI Overview listed local businesses in its place.
      ...(p.local==='none'&&p.shown===true&&p.names.length ? {aiPack:true} : {}),
      ai:p.included,shown:p.shown,featured:p.card,cardCount:e.businessCard?.total??null,names:p.names,
      named:p.included!==null&&presence.named===true,cites:strings(presence.citedSites),site:p.site,
      text:(p.answer||'').replace(/\[Highlight (?:start|end)\]/g,'').replace(/\s+/g,' ').trim(),
      ads:p.ads??[],adsKnown:p.ads!==null,above:p.above,organic,organicKnown:web?.state==='captured',
      video:p.video?(videoMode==='private'?p.video:videoMode==='shared'?'?recording='+p.id:null):null,
      receipt:p.video?e.originalEvidenceUrl:null};
  });
  const scan={keyword:a.query,targetBusiness:a.business,targetDomain:a.website,city:a.city,stateCode:a.state,
    targetType:'mobile_chrome',network:a.captureNetwork,trackAiOverviews:a.aiTrackingEnabled,createdAt:a.createdAt,
    gridSize:a.gridSize,spacingKm:a.spacingKm,totalPins:a.plannedPins,completedPins:pins.length,failedPins:a.failedPins,
    centerLat:a.center.lat,centerLng:a.center.lng,status:a.status,share:a.sourceUrl,pins};
  const projection=report.projection;
  const degreesPerMileY=1/69.0468, degreesPerMileX=degreesPerMileY/Math.max(.01,Math.cos(a.center.lat*Math.PI/180));
  const widthMiles=360*projection.pixelWidth/(256*2**projection.zoom)/degreesPerMileX;
  return {scan,aiMode:model.aiMode,status:model.status,cards:model.cards,
    projection:{degreesPerMileY,degreesPerMileX,widthMiles,heightMiles:widthMiles*projection.pixelHeight/projection.pixelWidth}};
}
export type PremiumScan=ReturnType<typeof premiumModel>['scan'];
/** Only the current share can authorize video. Drop the authenticated dashboard and receipt URLs. */
export function clientScan(scan: PremiumScan, token: string): PremiumScan {
  return {...scan, share:'#overview', pins:scan.pins.map(pin=>{
    const video=pin.video && /^\/api\/proof\/[a-zA-Z0-9_-]+\?kind=video$/.test(pin.video)
      ? pin.video+'&share='+encodeURIComponent(token) : null;
    return {...pin,video,receipt:video};
  })};
}

export function matchingGrid(current:PremiumScan,old:PremiumScan){
  if(current.status!=='COMPLETED'||old.status!=='COMPLETED'||old.createdAt>=current.createdAt||
    current.totalPins!==old.totalPins||old.pins.length!==current.totalPins||current.pins.length!==current.totalPins||
    current.targetBusiness!==old.targetBusiness||current.keyword!==old.keyword||current.network!==old.network||
    current.trackAiOverviews!==old.trackAiOverviews||current.gridSize!==old.gridSize||current.spacingKm!==old.spacingKm||
    current.centerLat!==old.centerLat||current.centerLng!==old.centerLng)return false;
  const byKey=new Map(old.pins.map(p=>[p.key,p]));
  return byKey.size===current.totalPins&&current.pins.every(p=>{const q=byKey.get(p.key);return !!q&&p.lat===q.lat&&p.lng===q.lng});
}

// Missing business IDs can only bridge a unique identity on a fully scoped campaign.
// Never combine two different business IDs, even when a campaign has moved.
export function historyIdentity(id:string|null, prior:(string|null)[], campaign:string|null, site:string|null) {
  const known=new Set([...prior,id].filter((v):v is string=>!!v));
  if(!campaign?.trim()||!site?.trim()||known.size!==1)return {targetKgmid:id};
  return {OR:[{targetKgmid:null},{targetKgmid:[...known][0]}]};
}
